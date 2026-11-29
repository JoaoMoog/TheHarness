/**
 * A IA local do jeito que a pessoa lê sobre ela: onde os arquivos dela são
 * publicados, e tamanhos e velocidades em palavras simples.
 */

/**
 * A cópia dos arquivos da IA local no GitHub, conferida e publicada por
 * .github/workflows/modelos.yml. Para baixar, a pessoa precisa estar logada no
 * GitHub: o repositório é privado.
 */
export const LOCAL_AI_FILES_PAGE = 'https://github.com/JoaoMoog/TheHarness/releases/tag/ia-local-1';

/** "0,6 GB", "2,7 GB"; "180 MB" abaixo de um GB. */
export function sizeLabel(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} GB`;
  return `${Math.max(1, Math.round(bytes / 1e6)).toLocaleString('pt-BR')} MB`;
}

/** Memória livre que o computador reserva para todo o resto enquanto um modelo está carregado. */
export const MEMORY_SPARE_BYTES = 1.5 * 1024 ** 3;

/** A memória livre de que a IA local precisa para trabalhar com um modelo deste tamanho. */
export const memoryToWork = (modelBytes: number): number => modelBytes + MEMORY_SPARE_BYTES;

/** Para estes modelos, uma palavra em português dá mais ou menos um pedaço e meio de texto (tokens). */
const TOKENS_PER_WORD = 1.5;

/** Pedaços de texto por segundo, como palavras por segundo, com uma casa decimal. */
export function wordsPerSecond(tokensPerSecond: number): number {
  return Math.round((tokensPerSecond / TOKENS_PER_WORD) * 10) / 10;
}
