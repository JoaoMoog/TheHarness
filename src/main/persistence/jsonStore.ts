import { appendFile, copyFile, mkdir, readFile, readdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { AppProblem } from '@shared/domain/model';
import type { Store } from '@shared/application/engine';
import { NewerVersionError, emptyState, migrate } from '@shared/application/persisted';
import type { PersistedState } from '@shared/application/persisted';
import { isMissing, patiently, writeToDisk } from './files';
import { dayOf as frameDay, keptDay, readFrame } from '@shared/domain/control/time-machine';
import type { RoomFrame } from '@shared/domain/control/time-machine';

/**
 * Guarda os dados da pessoa num arquivo neste computador.
 *
 *   state.json                      o que o app sabe agora
 *   state.json.bak                  o que ele sabia antes da última mudança
 *   backups/state-2026-11-25.json   como cada dia começou (só os últimos)
 *   state.unreadable-….json         um arquivo que o app não conseguiu ler, posto de lado intacto
 *
 * Duas promessas são cumpridas aqui. Um arquivo nunca fica escrito pela metade:
 * o conteúdo novo vai primeiro para um arquivo temporário e toma o lugar do
 * antigo num passo só. E um arquivo que o app não consegue ler nunca é
 * sobrescrito: ele é posto de lado, e o app segue a partir da cópia boa mais
 * recente.
 *
 *   archive/tarefas-2026.json       o que os agentes fizeram nas tarefas concluídas há muito tempo
 *   linha-do-tempo/2026-12-14.jsonl os retratos da Sala de cada dia (a máquina do tempo), 90 dias
 *
 * Gravar é barato (0.36): uma gravação que daria no mesmo texto não toca o disco (o progresso de um
 * agente rodando nunca vai para o arquivo: ao abrir de novo, ele é
 * "interrompido" de qualquer jeito), e a cópia `.bak` é o arquivo de antes só
 * trocado de nome, sem copiar. Cada gravação diz quanto pesou e levou (`onSaved`).
 */

const FILE = 'state.json';
const BACKUP_DAYS = 14;
/** O que uma gravação pesou: para medir no computador da pessoa antes de mudar mais. */
export interface SaveMeasure {
  bytes: number;
  ms: number;
  /** O texto deu no mesmo da última gravação: o disco nem foi tocado. */
  skipped: boolean;
}

export interface JsonStoreOptions {
  /** A pasta onde os arquivos ficam. É criada se não existir. */
  dir: string;
  now?: () => Date;
  /** Depois de cada gravação, quanto ela pesou e levou. */
  onSaved?: (measure: SaveMeasure) => void;
}

/**
 * O texto do arquivo. O que só vale enquanto o app está aberto fica de fora:
 * o progresso ("lendo o arquivo X…") de um agente que está rodando.
 */
export function stateText(state: PersistedState): string {
  const { extra, ...known } = state;
  return `${JSON.stringify({ ...extra, ...known }, function (this: Record<string, unknown>, key: string, value: unknown) {
    return key === 'progress' && this['status'] === 'running' ? undefined : value;
  }, 2)}\n`;
}

const two = (value: number): string => String(value).padStart(2, '0');
const dayOf = (date: Date): string => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
const stampOf = (date: Date): string =>
  `${dayOf(date)}_${two(date.getHours())}-${two(date.getMinutes())}-${two(date.getSeconds())}`;

/** O que um arquivo guarda, no formato de hoje. `null` quando ele não existe; lança erro quando não dá para entendê-lo. */
async function read(path: string, options: { allowNewer?: boolean } = {}): Promise<PersistedState | null> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
  return migrate(JSON.parse(text), options);
}

export function createJsonStore({ dir, now = () => new Date(), onSaved }: JsonStoreOptions): Store {
  const file = join(dir, FILE);
  const previous = `${file}.bak`;
  const backups = join(dir, 'backups');
  const archiveDir = join(dir, 'archive');
  const timelineDir = join(dir, 'linha-do-tempo');
  /** O dia em que os retratos velhos já saíram. */
  let prunedOn = '';
  /** O último texto gravado: igual, não grava de novo. */
  let lastText: string | null = null;

  /** As cópias boas, das mais novas para as mais antigas: a de antes da última mudança, depois uma por dia. */
  async function copies(): Promise<string[]> {
    const days = (await readdir(backups).catch(() => [] as string[]))
      .filter((name) => /^state-\d{4}-\d{2}-\d{2}\.json$/.test(name))
      .sort()
      .reverse();
    return [previous, ...days.map((name) => join(backups, name))];
  }

  async function restore(): Promise<PersistedState | null> {
    for (const copy of await copies()) {
      try {
        const state = await read(copy);
        if (state) return state;
      } catch {
        // Esta cópia também não serve; tenta uma mais antiga.
      }
    }
    return null;
  }

  /** Uma vez por dia, guarda como o dia começou; os dias além dos últimos são descartados. */
  async function keepToday(): Promise<void> {
    await mkdir(backups, { recursive: true });
    const today = join(backups, `state-${dayOf(now())}.json`);
    const kept = await readdir(backups);
    if (!kept.includes(`state-${dayOf(now())}.json`)) await copyFile(file, today);
    const days = [...kept, `state-${dayOf(now())}.json`].filter((name) => /^state-\d{4}-\d{2}-\d{2}\.json$/.test(name));
    const old = [...new Set(days)].sort().reverse().slice(BACKUP_DAYS);
    await Promise.all(old.map((name) => rm(join(backups, name), { force: true })));
  }

  return {
    async load() {
      await mkdir(dir, { recursive: true });
      const problems: AppProblem[] = [];

      let state: PersistedState | null;
      try {
        state = await read(file);
      } catch (error) {
        // O arquivo de um app mais novo só é aberto para leitura: não cabe a esta versão mudá-lo, nem pô-lo de lado.
        if (error instanceof NewerVersionError) {
          const newer = await read(file, { allowNewer: true }).catch(() => null);
          return { state: newer ?? emptyState(), problems: [{ kind: 'data-newer' }], readOnly: true };
        }
        // Ilegível: ele sai do caminho, exatamente como está, e nunca é sobrescrito.
        await patiently(() => rename(file, join(dir, `state.unreadable-${stampOf(now())}.json`))).catch(() => undefined);
        state = await restore();
        problems.push({ kind: state ? 'data-restored' : 'data-unreadable' });
        return { state: state ?? emptyState(), problems };
      }

      if (state) {
        await keepToday().catch(() => undefined);
        return { state, problems };
      }

      // Nenhum arquivo. Na primeira partida também não há cópias; fora isso, quer dizer que o arquivo sumiu.
      const copy = await restore();
      if (copy) problems.push({ kind: 'data-restored' });
      return { state: copy ?? emptyState(), problems };
    },

    async save(state) {
      const started = performance.now();
      // Chaves que só uma versão mais nova conhece voltam para o topo do arquivo, onde ela as deixou.
      const text = stateText(state);
      if (text === lastText) {
        onSaved?.({ bytes: Buffer.byteLength(text), ms: performance.now() - started, skipped: true });
        return;
      }
      await mkdir(dir, { recursive: true });
      const temporary = `${file}.tmp`;
      // No disco de verdade antes de tomar o lugar do arquivo antigo.
      await writeToDisk(temporary, text);
      // O arquivo de agora vira a cópia de antes só mudando de nome (sem ler e escrever tudo de novo).
      // Se o app cair entre os dois passos, ao abrir não há state.json e a cópia de antes é usada.
      await patiently(() => rename(file, previous)).catch((error: unknown) => {
        if (!isMissing(error)) throw error;
      });
      await patiently(() => rename(temporary, file));
      lastText = text;
      onSaved?.({ bytes: Buffer.byteLength(text), ms: performance.now() - started, skipped: false });
    },

    async archive(entries) {
      if (entries.length === 0) return;
      await mkdir(archiveDir, { recursive: true });
      const byYear = new Map<string, typeof entries>();
      for (const entry of entries) byYear.set(entry.at.slice(0, 4), [...(byYear.get(entry.at.slice(0, 4)) ?? []), entry]);
      for (const [year, list] of byYear) {
        const path = join(archiveDir, `tarefas-${year}.json`);
        const kept = await readArchiveFile(path);
        for (const entry of list) kept[entry.taskId] = { at: entry.at, fields: entry.fields };
        // Inteiro no disco antes de as tarefas emagrecerem no state.json.
        await writeToDisk(`${path}.tmp`, `${JSON.stringify(kept)}\n`);
        await patiently(() => rename(`${path}.tmp`, path));
      }
    },

    async appendTimeline(frame) {
      // Um arquivo por dia, uma linha por retrato: acrescentar não reescreve nada.
      await mkdir(timelineDir, { recursive: true });
      const day = frameDay(frame.at);
      await appendFile(join(timelineDir, `${day}.jsonl`), `${JSON.stringify(frame)}\n`, 'utf8');
      // Os dias de mais de 90 dias saem, uma vez por dia.
      if (prunedOn !== day) {
        prunedOn = day;
        const names = await readdir(timelineDir).catch(() => [] as string[]);
        for (const name of names) {
          const kept = /^(\d{4}-\d{2}-\d{2})\.jsonl$/.exec(name);
          if (kept && !keptDay(kept[1]!, now())) await rm(join(timelineDir, name), { force: true }).catch(() => undefined);
        }
      }
    },

    async readTimeline(day) {
      const days = (await readdir(timelineDir).catch(() => [] as string[]))
        .flatMap((name) => /^(\d{4}-\d{2}-\d{2})\.jsonl$/.exec(name)?.[1] ?? [])
        .filter((each) => keptDay(each, now()))
        .sort();
      const chosen = day && days.includes(day) ? day : days.at(-1);
      if (!chosen) return { days: [], frames: [] };
      const frames = await readFrames(join(timelineDir, `${chosen}.jsonl`));
      const earlier = days.filter((each) => each < chosen).at(-1);
      const before = earlier ? (await readFrames(join(timelineDir, `${earlier}.jsonl`))).at(-1) : undefined;
      return { days, day: chosen, frames, ...(before ? { before } : {}) };
    },

    async readArchive(taskId) {
      const years = (await readdir(archiveDir).catch(() => [] as string[])).filter((name) => /^tarefas-\d{4}\.json$/.test(name)).sort().reverse();
      for (const name of years) {
        const kept = await readArchiveFile(join(archiveDir, name));
        if (kept[taskId]) return kept[taskId]!.fields;
      }
      return null;
    },
  };
}

/** Um arquivo do arquivo morto: id da tarefa → quando foi guardado e os campos. Ilegível conta como vazio (nunca é sobrescrito: ver abaixo). */
async function readArchiveFile(path: string): Promise<Record<string, { at: string; fields: Record<string, unknown> }>> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if (isMissing(error)) return {};
    throw error;
  }
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error(`O arquivo ${path} não é um arquivo de tarefas guardadas.`);
  return parsed as Record<string, { at: string; fields: Record<string, unknown> }>;
}

/** Os retratos de um dia: uma linha por retrato. Uma linha estragada (o app caiu no meio) fica de fora. */
async function readFrames(path: string): Promise<RoomFrame[]> {
  const text = await readFile(path, 'utf8').catch(() => '');
  return text.split('\n').flatMap((line) => {
    if (!line.trim()) return [];
    try {
      const frame = readFrame(JSON.parse(line));
      return frame ? [frame] : [];
    } catch {
      return [];
    }
  });
}
