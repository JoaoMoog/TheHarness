import { createHash } from 'node:crypto';
import { watch as watchFolder } from 'node:fs';
import type { FSWatcher } from 'node:fs';
import { appendFile, mkdir, readFile, readdir, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { BrainEvent, BrainNoteFile } from '@shared/domain';
import { newestFirst, withoutWords } from '@shared/engine/brain-store';
import type { BrainLoaded, BrainOutside, BrainStore } from '@shared/engine/brain-store';
import { fileNameOf, noteFromFile, noteToFile } from '@shared/rules/brain-file';
import { isMissing, patiently, replaceFile } from './store/files';

/**
 * The second brain on this computer, in a folder a person can open:
 *
 *   cerebro/LEIA-ME.md                 what the folder is, and the notes in use (the app writes it)
 *   cerebro/notas/nt-…-limite-pix.md   one note per file: a header, then the note
 *   cerebro/diario/2026-11.jsonl       what changed, one JSON line per change, one file per month
 *   backups/cerebro-2026-11-25.jsonl   every note as the day started (the latest few days)
 *
 * The person may change the notes in any editor: the app hears it and takes
 * the change in, and does not write the file again just to tidy it. A file
 * the app cannot read is left alone and never written over, until the person
 * fixes it or removes it.
 */

const NOTES = 'notas';
const JOURNAL = 'diario';
const BACKUP_DAYS = 14;
/** A file being saved in an editor changes a few times in a row: the app looks once it is quiet. */
const SETTLE_MS = 800;
/** The folder is looked at again this often anyway: a watcher can miss a change. */
const LOOK_AGAIN_MS = 30_000;

export interface BrainFolderOptions {
  /** The brain's folder. Created when missing. */
  dir: string;
  /** Where the copy of each day goes. */
  backups: string;
  now?: () => Date;
  settleMs?: number;
  lookAgainMs?: number;
}

interface Known {
  /** The file's name, inside "notas". */
  name: string;
  /** What the file says, as the app last wrote or read it. */
  hash: string;
  /** What the app would write for the note the file holds: equal means the note did not change. */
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

  /** Each note's file, by the note's id. */
  const files = new Map<string, Known>();
  /** The note in each file, by the file's name. */
  const ids = new Map<string, string>();
  /** Every note as it is now: the copy of each day is made from it. */
  const current = new Map<string, BrainNoteFile>();
  /** Files the app could not read, with what they said: a change to one is noticed. */
  const unreadable = new Map<string, string>();
  /** The pages the app wrote, as it wrote them. */
  const pages = new Map<string, string>();
  let backedUp = '';

  /** One thing at a time: a save and a look at the folder never cross. */
  let line: Promise<unknown> = Promise.resolve();
  function inLine<T>(work: () => Promise<T>): Promise<T> {
    const next = line.then(work, work);
    line = next.catch(() => undefined);
    return next;
  }

  /** An id no other note has, for a file that copied another one's. */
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
   * Looks at every note's file: what is new or changed since the app last
   * knew it, what is gone, and what cannot be read. A file moved or renamed
   * keeps its note.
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
        // The same note under another name.
        gone.delete(note.id);
      } else {
        const owner = files.get(note.id)?.name;
        // Two files with one id: a note copied by hand. The copy becomes a note of its own.
        if (seen.has(note.id) || (owner !== undefined && owner !== name && present.has(owner))) note = { ...note, id: freshId(note.id, seen) };
      }
      seen.add(note.id);
      know(note, name, text);
      changed.push(note);
    }
    for (const id of gone) forget(id);
    return { notes: changed, removed: [...gone], unreadable: [...unreadable.keys()].sort() };
  }

  /** The journal's lines from `since` on, newest first. A line that cannot be read is skipped. */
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
          // A line cut short (the computer went off while writing it): the rest is still good.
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

  /** Takes the words out of the journal's lines that `drop` points at: what happened stays, what notes said does not. */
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

  /** Takes these notes' words out of the journal. */
  async function forgetInJournal(gone: ReadonlySet<string>): Promise<void> {
    await withoutWordsWhere((event) => Boolean(event.noteId && gone.has(event.noteId)), await journalMonths());
  }

  /** Once a day, every note as the day started; older days than the latest few are let go. */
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
          // A file with that name that holds another note (made by hand): this one goes beside it.
          if (!known && ids.has(name)) name = fileNameOf({ id: `${note.id}-${hashOf(note.id).slice(0, 6)}`, text: note.text });
          // A file the app could not read is never written over.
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
        // No watcher on this folder: looking again every so often covers it.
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
