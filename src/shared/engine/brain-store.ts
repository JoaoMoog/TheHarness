import type { BrainEvent, BrainNoteFile } from '../domain';

/**
 * Where the second brain is kept: each note on its own, and a journal of what
 * changed. The desktop app keeps them as files a person can open (one
 * Markdown file per note, the journal one JSON line per change); the browser
 * and the tests keep them in memory.
 *
 * The counts that change all the time (how many times a note was used, when
 * it was last checked) are not here: they go with the rest of the app's data.
 */
export interface BrainStore {
  /** The notes, and the journal from `since` on, newest first. */
  load(since: string): Promise<BrainLoaded>;
  /**
   * Writes what changed, in one go and in order: the notes that are new or
   * different, the notes that are gone, and the new lines of the journal. A
   * note that is gone also leaves the journal: its words are taken out.
   */
  save(change: BrainChange): Promise<void>;
  /** Hears the person change the notes outside the app, in an editor. Returns how to stop hearing. */
  watch?(listener: (outside: BrainOutside) => void): () => void;
  /** Takes the words out of the journal's lines older than `before`: what happened stays, what notes said does not. */
  compact?(before: string): Promise<void>;
}

export interface BrainLoaded {
  notes: BrainNoteFile[];
  journal: BrainEvent[];
  /** Files that could not be read, by name. They are left alone, and never written over. */
  unreadable: string[];
}

/** A page the app writes for people to read in the folder: the index, a system's summary. */
export interface BrainPage {
  /** Where it goes, inside the brain's folder: "LEIA-ME.md", "sistemas/portal.md". */
  path: string;
  text: string;
}

export interface BrainChange {
  /** Notes that are new, or changed. One whose file says the same already is not written again. */
  notes: BrainNoteFile[];
  /** Notes that are gone, by id. */
  removed: string[];
  /** New lines of the journal. */
  events: BrainEvent[];
  /** The pages the app writes for people, when they changed. */
  pages?: BrainPage[];
}

/** What the person changed in the folder, outside the app. */
export interface BrainOutside {
  /** Notes whose file the person wrote or changed. */
  notes: BrainNoteFile[];
  /** Notes whose file the person removed, by id. */
  removed: string[];
  /** Every file that cannot be read right now, by name. */
  unreadable: string[];
}

/** The journal's newest lines first, then by id, so two lines of the same moment keep their order. */
export const newestFirst = (a: BrainEvent, b: BrainEvent): number => b.at.localeCompare(a.at) || b.id.localeCompare(a.id);

/**
 * A journal line with the words of a note taken out: what happened stays,
 * what the note said does not (nor the local AI's reason, which may quote it).
 */
export function withoutWords(event: BrainEvent): BrainEvent {
  const { before: _before, after: _after, text: _text, reason: _reason, ...left } = event;
  return left;
}

export interface MemoryBrainStore extends BrainStore {
  /** The notes as they are kept now, by id. */
  readonly notes: ReadonlyMap<string, BrainNoteFile>;
  /** The whole journal, oldest first. */
  readonly journal: readonly BrainEvent[];
  readonly pages: ReadonlyMap<string, string>;
  /** How many times something was kept. */
  readonly saves: number;
}

/** The second brain kept only while the page is open: the browser version of the app, and the tests. */
export function createMemoryBrainStore(initial: { notes?: BrainNoteFile[]; journal?: BrainEvent[] } = {}): MemoryBrainStore {
  const notes = new Map((initial.notes ?? []).map((note) => [note.id, note]));
  let journal: BrainEvent[] = [...(initial.journal ?? [])];
  const pages = new Map<string, string>();
  let saves = 0;
  return {
    get notes() {
      return notes;
    },
    get journal() {
      return journal;
    },
    get pages() {
      return pages;
    },
    get saves() {
      return saves;
    },
    async load(since) {
      return { notes: [...notes.values()], journal: journal.filter((event) => event.at >= since).sort(newestFirst), unreadable: [] };
    },
    async compact(before) {
      journal = journal.map((event) => (event.at < before && (event.before || event.after || event.text) ? withoutWords(event) : event));
    },
    async save(change) {
      for (const note of change.notes) notes.set(note.id, note);
      for (const id of change.removed) notes.delete(id);
      const gone = new Set(change.removed);
      journal = [...journal, ...change.events].map((event) => (event.noteId && gone.has(event.noteId) ? withoutWords(event) : event));
      for (const page of change.pages ?? []) pages.set(page.path, page.text);
      saves += 1;
    },
  };
}
