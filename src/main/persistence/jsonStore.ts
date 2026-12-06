import { copyFile, mkdir, readFile, readdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { AppProblem } from '@shared/domain/model';
import type { Store } from '@shared/application/engine';
import { NewerVersionError, emptyState, migrate } from '@shared/application/persisted';
import type { PersistedState } from '@shared/application/persisted';
import { isMissing, patiently, writeToDisk } from './files';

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
 */

const FILE = 'state.json';
const BACKUP_DAYS = 14;

export interface JsonStoreOptions {
  /** A pasta onde os arquivos ficam. É criada se não existir. */
  dir: string;
  now?: () => Date;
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

export function createJsonStore({ dir, now = () => new Date() }: JsonStoreOptions): Store {
  const file = join(dir, FILE);
  const previous = `${file}.bak`;
  const backups = join(dir, 'backups');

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
      await mkdir(dir, { recursive: true });
      const temporary = `${file}.tmp`;
      // Chaves que só uma versão mais nova conhece voltam para o topo do arquivo, onde ela as deixou.
      const { extra, ...known } = state;
      // No disco de verdade antes de tomar o lugar do arquivo antigo.
      await writeToDisk(temporary, `${JSON.stringify({ ...extra, ...known }, null, 2)}\n`);
      await patiently(() => copyFile(file, previous)).catch((error: unknown) => {
        if (!isMissing(error)) throw error;
      });
      await patiently(() => rename(temporary, file));
    },
  };
}
