/**
 * The local AI as the person reads about it: where its files are published,
 * and sizes and speeds in plain words.
 */

/**
 * The copy of the local AI's files on GitHub, checked and published by
 * .github/workflows/modelos.yml. Downloading needs the person logged in to
 * GitHub: the repository is private.
 */
export const LOCAL_AI_FILES_PAGE = 'https://github.com/JoaoMoog/TheHarness/releases/tag/ia-local-1';

/** "0,6 GB", "2,7 GB"; "180 MB" under one GB. */
export function sizeLabel(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} GB`;
  return `${Math.max(1, Math.round(bytes / 1e6)).toLocaleString('pt-BR')} MB`;
}

/** Free memory the computer keeps for everything else while a model is loaded. */
export const MEMORY_SPARE_BYTES = 1.5 * 1024 ** 3;

/** The free memory the local AI needs to work with a model this big. */
export const memoryToWork = (modelBytes: number): number => modelBytes + MEMORY_SPARE_BYTES;

/** A Portuguese word is about one and a half pieces of text (tokens) for these models. */
const TOKENS_PER_WORD = 1.5;

/** Pieces of text per second, as words per second, to one decimal. */
export function wordsPerSecond(tokensPerSecond: number): number {
  return Math.round((tokensPerSecond / TOKENS_PER_WORD) * 10) / 10;
}
