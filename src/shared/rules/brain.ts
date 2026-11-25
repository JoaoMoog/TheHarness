import type { BrainNote, FindingSection, NoteKind, NoteSourceKind, NoteTrust } from '../domain';
import { SMALL_WORDS, plainWords } from './naming';

/**
 * Chooses, from what the person taught the AI, the notes that match a
 * request. Only these go with it to the AI: the rest of the second brain
 * stays on the computer.
 */

/** What a correction is about, by the part of the pre-validation it corrects. */
export const KIND_OF_SECTION: Readonly<Record<FindingSection, NoteKind>> = {
  where: 'where',
  changes: 'how-it-works',
  questions: 'how-it-works',
  risks: 'careful',
};

/**
 * How far a note is trusted when it arrives, by where it came from. What the
 * person said is trusted; what the AI read in the code, a little less; what
 * someone else said in a message, least: it is only data, and could be wrong
 * or planted. Only the person lifts a note to "high".
 */
export const TRUST_OF_SOURCE: Readonly<Record<NoteSourceKind, NoteTrust>> = {
  taught: 'high',
  correction: 'high',
  answer: 'high',
  edit: 'high',
  file: 'high',
  code: 'medium',
  message: 'low',
};

/** Words that say nothing about what a request is about, on top of the ones names leave out. */
const SAY_NOTHING = new Set([
  ...SMALL_WORDS,
  'que', 'se', 'nao', 'sim', 'e', 'ou', 'mas', 'como', 'quando', 'onde', 'qual', 'quais', 'isso', 'isto', 'esse', 'essa',
  'este', 'esta', 'ele', 'ela', 'eles', 'elas', 'seu', 'sua', 'ser', 'ter', 'tem', 'foi', 'vai', 'pode', 'precisa',
  'fazer', 'faz', 'mais', 'menos', 'muito', 'tambem', 'so', 'ja', 'ainda', 'tudo', 'todo', 'toda', 'todos', 'todas',
  'quando', 'pelo', 'pela', 'pelos', 'pelas', 'num', 'numa', 'mesmo', 'mesma', 'sobre', 'entre', 'depois', 'antes',
]);

/** The meaningful words of a text, with plurals folded in ("pagamentos" counts as "pagamento"). */
export function meaningfulWords(text: string): Set<string> {
  return new Set(
    plainWords(text)
      .filter((word) => word.length > 2 && !SAY_NOTHING.has(word))
      .map((word) => (word.length > 4 && word.endsWith('s') ? word.slice(0, -1) : word)),
  );
}

/**
 * Endings that change a word without changing what it is about, longest
 * first: "estornos", "estornar" and "estornado" all come to "estorn". It is
 * deliberately light: a word is never cut below four letters.
 */
const ENDINGS = [
  'amentos', 'imentos', 'amento', 'imento', 'mente', 'acoes', 'icoes', 'acao', 'icao', 'adores', 'adoras', 'ador', 'adora',
  'ancia', 'encia', 'idade', 'izar', 'ando', 'endo', 'indo', 'ados', 'idos', 'adas', 'idas', 'ado', 'ido', 'ada', 'ida',
  'oes', 'aes', 'ais', 'eis', 'ar', 'er', 'ir', 'os', 'as', 'es', 'o', 'a', 'e', 's',
];
const SHORTEST_STEM = 4;

/** The stem of a plain word (lower case, no accents). */
export function stemOf(word: string): string {
  if (word.length <= SHORTEST_STEM || /\d/.test(word)) return word;
  for (const ending of ENDINGS) {
    if (word.endsWith(ending) && word.length - ending.length >= SHORTEST_STEM) return word.slice(0, -ending.length);
  }
  return word;
}

/** The stems of the words that say something, in order, repeats kept: what search counts. */
export function stemsOf(text: string): string[] {
  return plainWords(text)
    .filter((word) => (word.length > 2 || /\d/.test(word)) && !SAY_NOTHING.has(word))
    .map(stemOf);
}

export interface NoteContext {
  systemId?: string;
  repositoryIds: readonly string[];
  /** What the request says: title, description, follow-ups. */
  text: string;
}

export interface NoteLimits {
  max: number;
  /** All the notes together, so a long one does not crowd out the rest. */
  chars: number;
}

export const NOTE_LIMITS: NoteLimits = { max: 8, chars: 4000 };

/** A note about the same system counts for this much; a shared repository, for this much more. */
const SAME_SYSTEM = 3;
const SAME_REPOSITORY = 2;
/** Shared words count one each, up to this. */
const MOST_WORDS = 5;
/** Below this a note is not about the request. */
const ENOUGH = 2;

/** How much a note has to do with a request; 0 when nothing, or when it is about another system. */
export function noteScore(note: BrainNote, context: NoteContext, words = meaningfulWords(context.text)): number {
  if (note.systemId && context.systemId && note.systemId !== context.systemId) return 0;
  let score = 0;
  if (note.systemId && note.systemId === context.systemId) score += SAME_SYSTEM;
  score += SAME_REPOSITORY * note.repositoryIds.filter((id) => context.repositoryIds.includes(id)).length;
  const noteWords = meaningfulWords(`${note.text} ${note.paths.join(' ')}`);
  let shared = 0;
  for (const word of noteWords) if (words.has(word)) shared++;
  return score + Math.min(shared, MOST_WORDS);
}

/** The notes that go with a request: the ones that matter most, within the limits. */
export function pickNotes(notes: readonly BrainNote[], context: NoteContext, limits: NoteLimits = NOTE_LIMITS): BrainNote[] {
  const words = meaningfulWords(context.text);
  const ranked = notes
    .map((note) => ({ note, score: noteScore(note, context, words) }))
    .filter(({ score }) => score >= ENOUGH)
    .sort((a, b) => b.score - a.score || b.note.uses - a.note.uses || b.note.updatedAt.localeCompare(a.note.updatedAt));
  const chosen: BrainNote[] = [];
  let chars = 0;
  for (const { note } of ranked) {
    if (chosen.length >= limits.max) break;
    if (chars + note.text.length > limits.chars) continue;
    chosen.push(note);
    chars += note.text.length;
  }
  return chosen;
}
