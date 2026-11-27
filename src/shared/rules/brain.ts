import type { FindingSection, NoteKind, NoteSourceKind, NoteTrust } from '../domain';
import { SMALL_WORDS, plainWords } from './naming';

/**
 * The words of the second brain: what kind a correction is, how far each
 * source is trusted, and the stems the judge and the librarian compare.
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
  conversation: 'medium',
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
