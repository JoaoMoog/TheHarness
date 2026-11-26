import type { BrainNote, NoteTrust, Task } from '../domain';
import { t } from '../textos';
import { stemsOf } from './brain';

/**
 * The librarian: chooses, from the second brain, what goes with a request to
 * the AI. Always a small summary of the system (the notes it trusts and uses
 * most), then the notes the request is about, found by their words (BM25,
 * the same measure SQLite and Lucene use, over the stems of the words), by
 * the repositories they name, and by how far they can be trusted. And up to
 * two finished tasks that look like this one, with where the person worked
 * and where they stopped.
 *
 * Only notes in use go: one waiting for the person, archived or replaced
 * never does. A note someone else said needs to be clearly about the request.
 */

const K1 = 1.2;
const B = 0.75;

export interface Ranked<T> {
  item: T;
  score: number;
}

/** BM25: how much each document has to do with the query, by the stems they share, the rarer the stem the more. */
export function bm25<T>(documents: readonly T[], stemsOfDocument: (document: T) => readonly string[], query: readonly string[]): Ranked<T>[] {
  const prepared = documents.map((document) => {
    const counts = new Map<string, number>();
    const stems = stemsOfDocument(document);
    for (const stem of stems) counts.set(stem, (counts.get(stem) ?? 0) + 1);
    return { document, counts, length: stems.length };
  });
  const total = prepared.length;
  if (total === 0) return [];
  const average = prepared.reduce((sum, each) => sum + each.length, 0) / total || 1;
  const terms = [...new Set(query)];
  const holding = new Map(terms.map((term) => [term, prepared.filter((each) => each.counts.has(term)).length]));
  return prepared.map(({ document, counts, length }) => {
    let score = 0;
    for (const term of terms) {
      const found = counts.get(term);
      if (!found) continue;
      const rarity = Math.log(1 + (total - holding.get(term)! + 0.5) / (holding.get(term)! + 0.5));
      score += (rarity * found * (K1 + 1)) / (found + K1 * (1 - B + (B * length) / average));
    }
    return { item: document, score };
  });
}

/** What a request is about, for the notes to be chosen. */
export interface NoteContext {
  systemId?: string;
  repositoryIds: readonly string[];
  /** What the request says: title, description, follow-ups, who asked. */
  text: string;
  /** Notes already going with it (the system's summary): not chosen twice. */
  exclude?: ReadonlySet<string>;
  /** How alike each note is to the request by meaning, from the local AI, when it is on. */
  meaning?: ReadonlyMap<string, number>;
}

export interface NoteLimits {
  max: number;
  /** All the notes together, so a long one does not crowd out the rest. */
  chars: number;
}

export const NOTE_LIMITS: NoteLimits = { max: 8, chars: 4000 };

/**
 * A note is about a request when it shares at least two stems with it, or a
 * rare one (a BM25 score this high); a match this strong counts in full.
 * Sharing four stems counts in full too: a word every note has carries
 * little in BM25, but a note with all the request's words is still about it.
 */
const SOME_MATCH = 0.8;
const STRONG_MATCH = 3;
const FEW_SHARED = 2;
const MANY_SHARED = 4;
/** Someone else's words go only when they are clearly about the request. */
const CLEARLY = 0.5;
/**
 * From this likeness on, a note is about the request by meaning alone, even
 * with no word in common ("estorno" and "devolução"). Measured in the "Prova
 * do Cérebro" (tests/eval): 73% of the right notes are above it, and 1% of the
 * others.
 */
export const ABOUT_BY_MEANING = 0.5;
/** How much a note found by meaning weighs, like a share of words: from 0.4 at the limit to 1 well above it. */
function wordsByMeaning(likeness: number): number {
  return likeness < ABOUT_BY_MEANING ? 0 : 0.4 + 0.6 * Math.min(1, (likeness - ABOUT_BY_MEANING) / 0.25);
}
const TRUST_POINTS: Readonly<Record<NoteTrust, number>> = { high: 1, medium: 0.5, low: 0 };
/** Two notes this alike say the same: only the first goes. */
const ALIKE = 0.8;

const noteStems = (note: BrainNote): string[] => stemsOf(`${note.text} ${note.paths.join(' ')}`);

/** Two notes that say the same thing, in about the same words. */
export function sayTheSame(a: BrainNote, b: BrainNote): boolean {
  return alike(a, b);
}

function alike(a: BrainNote, b: BrainNote): boolean {
  const left = new Set(noteStems(a));
  const right = new Set(noteStems(b));
  let shared = 0;
  for (const stem of left) if (right.has(stem)) shared++;
  return shared / (left.size + right.size - shared || 1) >= ALIKE;
}

/** Notes in use, about the request's system or about none. */
const usable = (note: BrainNote, systemId: string | undefined): boolean =>
  note.status === 'active' && !(note.systemId && systemId && note.systemId !== systemId);

/** Picks, in order, what fits the limits, leaving out what says the same as a note already picked. */
function within(notes: readonly BrainNote[], limits: NoteLimits): BrainNote[] {
  const chosen: BrainNote[] = [];
  let chars = 0;
  for (const note of notes) {
    if (chosen.length >= limits.max) break;
    if (chars + note.text.length > limits.chars) continue;
    if (chosen.some((other) => alike(other, note))) continue;
    chosen.push(note);
    chars += note.text.length;
  }
  return chosen;
}

/** The notes that go with a request: the ones about it, the most useful first, within the limits. */
export function pickNotes(notes: readonly BrainNote[], context: NoteContext, limits: NoteLimits = NOTE_LIMITS): BrainNote[] {
  const candidates = notes.filter((note) => usable(note, context.systemId) && !context.exclude?.has(note.id));
  const query = stemsOf(context.text);
  const asked = new Set(query);
  const ranked = bm25(candidates, noteStems, query);
  const best = Math.max(STRONG_MATCH, ...ranked.map((each) => each.score));
  const scored = ranked.flatMap(({ item: note, score }) => {
    const shared = new Set(noteStems(note).filter((stem) => asked.has(stem))).size;
    const about = score >= SOME_MATCH || shared >= FEW_SHARED;
    const byWords = about ? 0.5 * Math.min(1, score / best) + 0.5 * Math.min(1, shared / Math.min(asked.size, MANY_SHARED)) : 0;
    // The meaning only finds more: a note about the request by its words keeps what its words give.
    const words = Math.max(byWords, wordsByMeaning(context.meaning?.get(note.id) ?? 0));
    const repositories = note.repositoryIds.filter((id) => context.repositoryIds.includes(id)).length;
    if (words === 0 && repositories === 0) return [];
    if (note.trust === 'low' && words < CLEARLY) return [];
    const total =
      words * 5 +
      (note.systemId && note.systemId === context.systemId ? 1.5 : 0) +
      Math.min(repositories, 2) * 1.5 +
      TRUST_POINTS[note.trust] +
      Math.min(note.uses, 5) * 0.1;
    return [{ note, total }];
  });
  scored.sort((a, b) => b.total - a.total || b.note.uses - a.note.uses || b.note.updatedAt.localeCompare(a.note.updatedAt));
  return within(
    scored.map((each) => each.note),
    limits,
  );
}

/** A system's summary: what goes with every request of it. Small, and only what is trusted. */
export const SUMMARY_LIMITS: NoteLimits = { max: 5, chars: 800 };

const lastSeen = (note: BrainNote): string => [note.checkedAt, note.lastUsedAt, note.updatedAt].filter(Boolean).sort().at(-1) ?? '';

/** The notes of a system it trusts and uses most: its summary, which goes with every request of that system. */
export function systemSummary(notes: readonly BrainNote[], systemId: string | undefined, limits: NoteLimits = SUMMARY_LIMITS): BrainNote[] {
  if (!systemId) return [];
  const trusted = notes.filter((note) => note.systemId === systemId && note.status === 'active' && note.trust !== 'low');
  trusted.sort(
    (a, b) =>
      TRUST_POINTS[b.trust] - TRUST_POINTS[a.trust] || b.uses - a.uses || lastSeen(b).localeCompare(lastSeen(a)) || a.id.localeCompare(b.id),
  );
  return within(trusted, limits);
}

/** How a note introduces itself to the AI: what it is, and where it came from. */
export function noteLabel(note: BrainNote): string {
  const kind = t.brain.kinds[note.kind].toLowerCase();
  const source = note.source;
  const from =
    source.kind === 'message'
      ? note.trust === 'low'
        ? t.brain.labels.saidUnconfirmed(source.by)
        : t.brain.labels.said(source.by)
      : t.brain.labels[source.kind];
  return `${kind} · ${from}`;
}

/* --------------------------------------------------------- similar tasks */

/** A finished task that looks like the one at hand, as it goes to the AI. */
export interface SimilarTask {
  title: string;
  /** When it was finished, as "nov/2026". */
  when: string;
  /** Where the person worked: repository and path. */
  where: string[];
  /** The last "onde parei". */
  stopped?: string;
}

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'] as const;
/** A finished task must share at least this much with the request to be like it. */
const LOOKS_ALIKE = 1.5;
const MOST_SIMILAR = 2;

const taskStems = (task: Task): string[] => stemsOf(`${task.title} ${task.summary} ${task.acceptance.join(' ')}`);

/** What of a finished task goes to the AI: where it worked (what the person did not say was wrong), and where they stopped. */
export function similarOf(task: Task): SimilarTask {
  const where = (task.prevalidation?.findings ?? [])
    .filter((finding) => finding.section === 'where' && finding.repository && finding.verdict?.kind !== 'wrong')
    .map((finding) => (finding.path ? `${finding.repository}/${finding.path}` : finding.repository!))
    .slice(0, 3);
  const date = new Date(task.lastActivityAt);
  const similar: SimilarTask = { title: task.title, when: `${MONTHS[date.getMonth()]}/${date.getFullYear()}`, where };
  if (task.stoppedAt?.note) similar.stopped = task.stoppedAt.note;
  return similar;
}

/** Up to two finished tasks like the request, of the same system: what the person learned doing them. */
export function similarTasks(tasks: readonly Task[], context: { systemId?: string; text: string; exclude?: string }): Task[] {
  const done = tasks.filter(
    (task) => task.stage === 'done' && task.id !== context.exclude && (!context.systemId || !task.systemId || task.systemId === context.systemId),
  );
  return bm25(done, taskStems, stemsOf(context.text))
    .filter((each) => each.score >= LOOKS_ALIKE)
    .sort((a, b) => b.score - a.score)
    .slice(0, MOST_SIMILAR)
    .map((each) => each.item);
}
