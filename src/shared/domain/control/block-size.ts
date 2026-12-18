/**
 * O tamanho que a pessoa deu a um bloco da Sala, arrastando o canto (0.103.0).
 * Sem tamanho guardado, o bloco tem o tamanho de sempre (o do conteúdo e da
 * coluna). Com tamanho, a largura e a altura ficam presas ao que ela escolheu;
 * o que não cabe na altura rola dentro do bloco.
 */

export interface BlockSize {
  /** Largura em pixels; sem ela, a largura da coluna. */
  width?: number;
  /** Altura em pixels; sem ela, a altura do conteúdo. */
  height?: number;
}

export const BLOCK_MIN_WIDTH = 280;
export const BLOCK_MIN_HEIGHT = 72;
export const BLOCK_MAX_HEIGHT = 4000;
/** Quanto cada seta do teclado aumenta ou diminui. */
export const BLOCK_STEP = 32;

/** Lê o tamanho guardado; o que não for um número válido fica de fora. */
export function parseBlockSize(stored: string | null): BlockSize {
  if (!stored) return {};
  try {
    const value = JSON.parse(stored) as unknown;
    if (!value || typeof value !== 'object') return {};
    const { width, height } = value as Record<string, unknown>;
    const size: BlockSize = {};
    if (typeof width === 'number' && Number.isFinite(width) && width > 0) size.width = Math.round(width);
    if (typeof height === 'number' && Number.isFinite(height) && height > 0) size.height = Math.round(height);
    return size;
  } catch {
    return {};
  }
}

/** O texto que se guarda; `null` quando o bloco voltou ao tamanho de sempre. */
export function serializeBlockSize(size: BlockSize): string | null {
  if (size.width === undefined && size.height === undefined) return null;
  return JSON.stringify(size);
}

export function isCustomSize(size: BlockSize): boolean {
  return size.width !== undefined || size.height !== undefined;
}

/**
 * Prende o tamanho entre o mínimo e o máximo. `maxWidth` é o espaço que a
 * coluna dá: a largura que chega nele deixa de ser guardada (o bloco volta a
 * ocupar a coluna toda e acompanha a janela). Com `fill` falso (a coluna da
 * esquerda, que não tem "coluna toda"), a largura só para no máximo.
 */
export function clampBlockSize(size: BlockSize, maxWidth?: number, fill = true): BlockSize {
  const next: BlockSize = {};
  if (size.width !== undefined) {
    const max = maxWidth !== undefined ? Math.max(BLOCK_MIN_WIDTH, maxWidth) : Number.POSITIVE_INFINITY;
    const width = Math.round(Math.min(max, Math.max(BLOCK_MIN_WIDTH, size.width)));
    if (!fill || maxWidth === undefined || width < max - 4) next.width = width;
  }
  if (size.height !== undefined) next.height = Math.round(Math.min(BLOCK_MAX_HEIGHT, Math.max(BLOCK_MIN_HEIGHT, size.height)));
  return next;
}

export type SizeKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';

/** As setas do teclado: cima e baixo mudam a altura, esquerda e direita a largura. Parte do tamanho que o bloco tem na tela. */
export function stepBlockSize(current: Required<BlockSize>, key: SizeKey, kept: BlockSize, maxWidth?: number, fill = true): BlockSize {
  const step = {
    ArrowUp: [0, -BLOCK_STEP],
    ArrowDown: [0, BLOCK_STEP],
    ArrowLeft: [-BLOCK_STEP, 0],
    ArrowRight: [BLOCK_STEP, 0],
  }[key];
  const [dw, dh] = step as [number, number];
  return clampBlockSize(
    {
      ...(dw !== 0 ? { width: current.width + dw } : kept.width !== undefined ? { width: kept.width } : {}),
      ...(dh !== 0 ? { height: current.height + dh } : kept.height !== undefined ? { height: kept.height } : {}),
    },
    maxWidth,
    fill,
  );
}
