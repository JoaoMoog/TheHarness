/**
 * A IA local do jeito que a pessoa lê sobre ela: onde os arquivos dela são
 * publicados, e tamanhos e velocidades em palavras simples.
 */

import { updateFeedOf } from '../app/update';

/** A versão da cópia conferida dos arquivos da IA local (publicada por .github/workflows/modelos.yml). */
export const LOCAL_AI_COPY_TAG = 'ia-local-1';

/**
 * Onde fica a cópia dos arquivos da IA local: ao lado das atualizações do app
 * (ATUALIZACOES), para as redes onde o huggingface.co é bloqueado. Nas versões
 * de um repositório do GitHub, é a release ia-local-1 dele; numa pasta da
 * empresa, a subpasta ia-local-1. `null` sem ATUALIZACOES: aí só o huggingface.co.
 */
export function localAiCopyOf(updates: string | undefined): { files: string; page: string } | null {
  const feed = updateFeedOf(updates);
  if (!feed) return null;
  if (feed.kind === 'github') {
    const base = `https://github.com/${feed.owner}/${feed.repo}/releases`;
    return { files: `${base}/download/${LOCAL_AI_COPY_TAG}`, page: `${base}/tag/${LOCAL_AI_COPY_TAG}` };
  }
  return { files: `${feed.url}/${LOCAL_AI_COPY_TAG}`, page: `${feed.url}/${LOCAL_AI_COPY_TAG}/` };
}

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
