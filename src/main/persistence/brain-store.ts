import { createHash } from 'node:crypto';
import { watch as watchFolder } from 'node:fs';
import type { FSWatcher } from 'node:fs';
import { appendFile, mkdir, readFile, readdir, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { BrainEvent, BrainNoteFile } from '@shared/domain/model';
import { newestFirst, withoutWords } from '@shared/application/brain/brain-store';
import type { BrainLoaded, BrainOutside, BrainStore } from '@shared/application/brain/brain-store';
import { fileNameOf, noteFromFile, noteToFile } from '@shared/domain/brain/brain-file';
import { isMissing, patiently, replaceFile } from './files';

/**
 * O Cérebro (o segundo cérebro) neste computador, numa pasta que a pessoa pode abrir:
 *
 *   cerebro/LEIA-ME.md                 o que é a pasta e as notas em uso (o app escreve este arquivo)
 *   cerebro/notas/nt-…-limite-pix.md   uma nota por arquivo: um cabeçalho e depois a nota
 *   cerebro/diario/2026-11.jsonl       o que mudou, uma linha JSON por mudança, um arquivo por mês
 *   backups/cerebro-2026-11-25.jsonl   todas as notas como estavam no começo do dia (só os últimos dias)
 *
 * A pessoa pode mudar as notas em qualquer editor: o app percebe a mudança e a
 * incorpora, e não escreve o arquivo de novo só para arrumá-lo. Um arquivo que
 * o app não consegue ler fica como está e nunca é sobrescrito, até a pessoa
 * consertá-lo ou apagá-lo.
 */

const NOTES = 'notas';
const JOURNAL = 'diario';
const BACKUP_DAYS = 14;
/** Um arquivo sendo salvo num editor muda algumas vezes seguidas: o app olha quando ele sossega. */
const SETTLE_MS = 800;
/** De qualquer jeito, a pasta é olhada de novo neste intervalo: quem vigia a pasta pode perder uma mudança. */
const LOOK_AGAIN_MS = 30_000;

export interface BrainFolderOptions {
  /** A pasta do Cérebro. É criada se não existir. */
  dir: string;
  /** Onde fica a cópia de cada dia. */
  backups: string;
  now?: () => Date;
  settleMs?: number;
  lookAgainMs?: number;
}

interface Known {
  /** O nome do arquivo, dentro de "notas". */
  name: string;
  /** O que o arquivo diz, como o app o escreveu ou leu da última vez. */
  hash: string;
  /** O que o app escreveria para a nota que o arquivo guarda: se for igual, a nota não mudou. */
  same: string;
}

const hashOf = (text: string): string => createHash('sha256').update(text).digest('hex');
const two = (value: number): string => String(value).padStart(2, '0');
const dayOf = (date: Date): string => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
const isNoteFile = (name: string): boolean => name.toLowerCase().endsWith('.md');
const isEvent = (value: unknown): value is BrainEvent =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as BrainEvent).id === 'string' &&
  typeof (value as BrainEvent).at === 'string' &&
  typeof (value as BrainEvent).action === 'string';

export function createBrainFolder(options: BrainFolderOptions): BrainStore {
  const notesDir = join(options.dir, NOTES);
  const journalDir = join(options.dir, JOURNAL);
  const now = options.now ?? (() => new Date());

  /** O arquivo de cada nota, pelo id da nota. */
  const files = new Map<string, Known>();
  /** A nota em cada arquivo, pelo nome do arquivo. */
  const ids = new Map<string, string>();
  /** Todas as notas como estão agora: a cópia de cada dia sai daqui. */
  const current = new Map<string, BrainNoteFile>();
  /** Arquivos que o app não conseguiu ler, com o que diziam: uma mudança num deles é percebida. */
  const unreadable = new Map<string, string>();
  /** As páginas que o app escreveu, do jeito que as escreveu. */
  const pages = new Map<string, string>();
  let backedUp = '';

  /** Uma coisa por vez: salvar e olhar a pasta nunca se cruzam. */
  let line: Promise<unknown> = Promise.resolve();
  function inLine<T>(work: () => Promise<T>): Promise<T> {
    const next = line.then(work, work);
    line = next.catch(() => undefined);
    return next;
  }

  /** Um id que nenhuma outra nota tem, para um arquivo que copiou o de outra. */
  function freshId(id: string, taken: ReadonlySet<string>): string {
    for (let count = 2; ; count++) {
      const candidate = `${id}-${count}`;
      if (!files.has(candidate) && !taken.has(candidate)) return candidate;
    }
  }

  function know(note: BrainNoteFile, name: string, text: string): void {
    const old = files.get(note.id);
    if (old && old.name !== name) ids.delete(old.name);
    files.set(note.id, { name, hash: hashOf(text), same: hashOf(noteToFile(note)) });
    ids.set(name, note.id);
    current.set(note.id, note);
  }

  function forget(id: string): void {
    const known = files.get(id);
    if (known) ids.delete(known.name);
    files.delete(id);
    current.delete(id);
  }

  /**
   * Olha o arquivo de cada nota: o que é novo ou mudou desde a última vez que o
   * app o viu, o que sumiu e o que não dá para ler. Um arquivo movido ou
   * renomeado continua com a sua nota.
   */
  async function look(): Promise<BrainOutside> {
    const names = (await readdir(notesDir).catch(() => [] as string[])).filter(isNoteFile).sort();
    const present = new Set(names);
    const gone = new Set([...files.entries()].filter(([, known]) => !present.has(known.name)).map(([id]) => id));
    for (const name of [...unreadable.keys()]) if (!present.has(name)) unreadable.delete(name);

    const changed: BrainNoteFile[] = [];
    const seen = new Set<string>();
    for (const name of names) {
      const path = join(notesDir, name);
      let text: string;
      let time: string;
      try {
        text = await patiently(() => readFile(path, 'utf8'));
        time = (await stat(path)).mtime.toISOString();
      } catch (error) {
        if (isMissing(error)) continue;
        throw error;
      }
      const hash = hashOf(text);
      const id = ids.get(name);
      if (id && files.get(id)?.hash === hash) {
        seen.add(id);
        continue;
      }
      if (unreadable.get(name) === hash) continue;
      const read = noteFromFile(text, name, time);
      if ('problem' in read) {
        unreadable.set(name, hash);
        continue;
      }
      unreadable.delete(name);
      let note = read.note;
      if (gone.has(note.id)) {
        // A mesma nota com outro nome.
        gone.delete(note.id);
      } else {
        const owner = files.get(note.id)?.name;
        // Dois arquivos com o mesmo id: uma nota copiada à mão. A cópia vira uma nota à parte.
        if (seen.has(note.id) || (owner !== undefined && owner !== name && present.has(owner))) note = { ...note, id: freshId(note.id, seen) };
      }
      seen.add(note.id);
      know(note, name, text);
      changed.push(note);
    }
    for (const id of gone) forget(id);
    return { notes: changed, removed: [...gone], unreadable: [...unreadable.keys()].sort() };
  }

  /** As linhas do diário a partir de `since`, das mais novas para as mais antigas. Uma linha ilegível é pulada. */
  async function readJournal(since: string): Promise<BrainEvent[]> {
    const months = (await readdir(journalDir).catch(() => [] as string[]))
      .filter((name) => /^\d{4}-\d{2}\.jsonl$/.test(name) && name.slice(0, 7) >= since.slice(0, 7))
      .sort();
    const events: BrainEvent[] = [];
    for (const month of months) {
      const text = await patiently(() => readFile(join(journalDir, month), 'utf8')).catch(() => '');
      for (const line of text.split('\n')) {
        if (!line.trim()) continue;
        try {
          const event: unknown = JSON.parse(line);
          if (isEvent(event) && event.at >= since) events.push(event);
        } catch {
          // Uma linha cortada (o computador desligou enquanto ela era escrita): o resto continua bom.
        }
      }
    }
    return events.sort(newestFirst);
  }

  async function addToJournal(events: readonly BrainEvent[]): Promise<void> {
    await mkdir(journalDir, { recursive: true });
    const byMonth = new Map<string, string[]>();
    for (const event of events) byMonth.set(event.at.slice(0, 7), [...(byMonth.get(event.at.slice(0, 7)) ?? []), JSON.stringify(event)]);
    for (const [month, lines] of byMonth) await patiently(() => appendFile(join(journalDir, `${month}.jsonl`), `${lines.join('\n')}\n`, 'utf8'));
  }

  /** Tira as palavras das linhas do diário que `drop` aponta: o que aconteceu fica, o que as notas diziam sai. */
  async function withoutWordsWhere(drop: (event: BrainEvent) => boolean, months: string[]): Promise<void> {
    for (const month of months) {
      const path = join(journalDir, month);
      const text = await patiently(() => readFile(path, 'utf8'));
      let touched = false;
      const lines = text.split('\n').map((line) => {
        if (!line.trim()) return line;
        try {
          const event: unknown = JSON.parse(line);
          if (!isEvent(event) || !(event.before || event.after || event.text) || !drop(event)) return line;
          touched = true;
          return JSON.stringify(withoutWords(event));
        } catch {
          return line;
        }
      });
      if (touched) await replaceFile(path, lines.join('\n'));
    }
  }

  const journalMonths = async (): Promise<string[]> =>
    (await readdir(journalDir).catch(() => [] as string[])).filter((name) => /^\d{4}-\d{2}\.jsonl$/.test(name));

  /** Tira do diário as palavras destas notas. */
  async function forgetInJournal(gone: ReadonlySet<string>): Promise<void> {
    await withoutWordsWhere((event) => Boolean(event.noteId && gone.has(event.noteId)), await journalMonths());
  }

  /** Uma vez por dia, todas as notas como estavam no começo do dia; os dias além dos últimos são descartados. */
  async function keepToday(): Promise<void> {
    const today = dayOf(now());
    if (backedUp === today || current.size === 0) return;
    await mkdir(options.backups, { recursive: true });
    const name = `cerebro-${today}.jsonl`;
    const kept = await readdir(options.backups);
    if (!kept.includes(name)) await replaceFile(join(options.backups, name), `${[...current.values()].map((note) => JSON.stringify(note)).join('\n')}\n`);
    backedUp = today;
    const days = [...new Set([...kept, name])].filter((each) => /^cerebro-\d{4}-\d{2}-\d{2}\.jsonl$/.test(each)).sort().reverse();
    await Promise.all(days.slice(BACKUP_DAYS).map((each) => rm(join(options.backups, each), { force: true })));
  }

  return {
    load(since): Promise<BrainLoaded> {
      return inLine(async () => {
        await mkdir(notesDir, { recursive: true });
        const found = await look();
        const journal = await readJournal(since);
        await keepToday().catch(() => undefined);
        return { notes: found.notes, journal, unreadable: found.unreadable };
      });
    },

    save(change): Promise<void> {
      return inLine(async () => {
        await mkdir(notesDir, { recursive: true });
        for (const note of change.notes) {
          const text = noteToFile(note);
          const hash = hashOf(text);
          const known = files.get(note.id);
          if (known && (known.hash === hash || known.same === hash)) {
            current.set(note.id, note);
            continue;
          }
          let name = known?.name ?? fileNameOf(note);
          // Um arquivo com esse nome que guarda outra nota (feito à mão): esta vai para o lado dele.
          if (!known && ids.has(name)) name = fileNameOf({ id: `${note.id}-${hashOf(note.id).slice(0, 6)}`, text: note.text });
          // Um arquivo que o app não conseguiu ler nunca é sobrescrito.
          if (unreadable.has(name)) continue;
          await replaceFile(join(notesDir, name), text);
          know(note, name, text);
        }
        const gone = new Set(change.removed);
        for (const id of gone) {
          const known = files.get(id);
          if (!known) continue;
          await patiently(() => rm(join(notesDir, known.name), { force: true }));
          unreadable.delete(known.name);
          forget(id);
        }
        if (gone.size > 0) await forgetInJournal(gone);
        if (change.events.length > 0) {
          await addToJournal(change.events.map((event) => (event.noteId && gone.has(event.noteId) ? withoutWords(event) : event)));
        }
        for (const page of change.pages ?? []) {
          if (pages.get(page.path) === page.text) continue;
          const path = join(options.dir, page.path);
          await mkdir(dirname(path), { recursive: true });
          await replaceFile(path, page.text);
          pages.set(page.path, page.text);
        }
        await keepToday().catch(() => undefined);
      });
    },

    compact(before): Promise<void> {
      return inLine(async () => {
        const months = (await journalMonths()).filter((name) => name.slice(0, 7) <= before.slice(0, 7));
        await withoutWordsWhere((event) => event.at < before, months);
      });
    },

    watch(listener) {
      let closed = false;
      let timer: NodeJS.Timeout | undefined;
      let lastUnreadable = JSON.stringify([...unreadable.keys()].sort());
      const lookNow = (): void => {
        void inLine(look)
          .then((outside) => {
            const unreadableNow = JSON.stringify(outside.unreadable);
            const news = outside.notes.length > 0 || outside.removed.length > 0 || unreadableNow !== lastUnreadable;
            lastUnreadable = unreadableNow;
            if (!closed && news) listener(outside);
          })
          .catch(() => undefined);
      };
      const soon = (): void => {
        clearTimeout(timer);
        timer = setTimeout(lookNow, options.settleMs ?? SETTLE_MS);
      };
      let watcher: FSWatcher | undefined;
      try {
        watcher = watchFolder(notesDir, soon);
        watcher.on('error', () => undefined);
      } catch {
        // Não há como vigiar esta pasta: olhar de novo de tempos em tempos dá conta.
      }
      const again = setInterval(lookNow, options.lookAgainMs ?? LOOK_AGAIN_MS);
      return () => {
        closed = true;
        clearTimeout(timer);
        clearInterval(again);
        watcher?.close();
      };
    },
  };
}
