import type { FindingSection, NoteKind, NoteSourceKind, NoteTrust } from '../model';
import { SMALL_WORDS, plainWords } from '../tasks/naming';

/**
 * As palavras do Cérebro: de que tipo é uma correção, o quanto se confia em
 * cada fonte, e os radicais que o juiz e o bibliotecário comparam.
 */

/** Do que trata uma correção, pela parte da pré-validação que ela corrige. */
export const KIND_OF_SECTION: Readonly<Record<FindingSection, NoteKind>> = {
  where: 'where',
  changes: 'how-it-works',
  questions: 'how-it-works',
  risks: 'careful',
};

/**
 * O quanto se confia numa nota quando ela chega, pelo lugar de onde veio. O que
 * a pessoa disse é confiável; o que a IA leu no código, um pouco menos; o que
 * outra pessoa disse numa mensagem, menos ainda: é só um dado, e pode estar
 * errado ou ter sido plantado. Só a pessoa sobe uma nota para "high".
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
  study: 'medium',
};

/** Palavras que não dizem nada sobre o assunto de um pedido, além das que os nomes já deixam de fora. */
const SAY_NOTHING = new Set([
  ...SMALL_WORDS,
  'que', 'se', 'nao', 'sim', 'e', 'ou', 'mas', 'como', 'quando', 'onde', 'qual', 'quais', 'isso', 'isto', 'esse', 'essa',
  'este', 'esta', 'ele', 'ela', 'eles', 'elas', 'seu', 'sua', 'ser', 'ter', 'tem', 'foi', 'vai', 'pode', 'precisa',
  'fazer', 'faz', 'mais', 'menos', 'muito', 'tambem', 'so', 'ja', 'ainda', 'tudo', 'todo', 'toda', 'todos', 'todas',
  'quando', 'pelo', 'pela', 'pelos', 'pelas', 'num', 'numa', 'mesmo', 'mesma', 'sobre', 'entre', 'depois', 'antes',
]);

/** As palavras com sentido de um texto, com os plurais no singular ("pagamentos" conta como "pagamento"). */
export function meaningfulWords(text: string): Set<string> {
  return new Set(
    plainWords(text)
      .filter((word) => word.length > 2 && !SAY_NOTHING.has(word))
      .map((word) => (word.length > 4 && word.endsWith('s') ? word.slice(0, -1) : word)),
  );
}

/**
 * Terminações que mudam uma palavra sem mudar o assunto dela, as mais longas
 * primeiro: "estornos", "estornar" e "estornado" viram todas "estorn". É leve
 * de propósito: uma palavra nunca fica com menos de quatro letras.
 */
const ENDINGS = [
  'amentos', 'imentos', 'amento', 'imento', 'mente', 'acoes', 'icoes', 'acao', 'icao', 'adores', 'adoras', 'ador', 'adora',
  'ancia', 'encia', 'idade', 'izar', 'ando', 'endo', 'indo', 'ados', 'idos', 'adas', 'idas', 'ado', 'ido', 'ada', 'ida',
  'oes', 'aes', 'ais', 'eis', 'ar', 'er', 'ir', 'os', 'as', 'es', 'o', 'a', 'e', 's',
];
const SHORTEST_STEM = 4;

/** O radical de uma palavra simples (minúscula, sem acentos). */
export function stemOf(word: string): string {
  if (word.length <= SHORTEST_STEM || /\d/.test(word)) return word;
  for (const ending of ENDINGS) {
    if (word.endsWith(ending) && word.length - ending.length >= SHORTEST_STEM) return word.slice(0, -ending.length);
  }
  return word;
}

/** Os radicais das palavras que dizem algo, em ordem, com as repetições: o que a busca conta. */
export function stemsOf(text: string): string[] {
  return plainWords(text)
    .filter((word) => (word.length > 2 || /\d/.test(word)) && !SAY_NOTHING.has(word))
    .map(stemOf);
}
