/**
 * Onde cortar o print da tela. Todas as entradas são números simples, então a
 * conta que precisa dar certo em telas de qualquer tamanho e zoom é testada
 * sem uma tela.
 */

export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

/** Folga em volta da mensagem, nos pixels da própria tela. */
const PADDING = 10;
/** O corte quando nada pôde ser lido: uma caixa deste tamanho em volta do clique, em unidades da tela. */
export const DEFAULT_BOX: Size = { width: 760, height: 260 };

function clip(rect: PixelRect, bitmap: Size): PixelRect | null {
  const x = Math.max(0, Math.round(rect.x));
  const y = Math.max(0, Math.round(rect.y));
  const right = Math.min(bitmap.width, Math.round(rect.x + rect.width));
  const bottom = Math.min(bitmap.height, Math.round(rect.y + rect.height));
  return right - x >= 4 && bottom - y >= 4 ? { x, y, width: right - x, height: bottom - y } : null;
}

/**
 * O corte para um elemento que o leitor mediu. `rect` e `monitor` estão nas
 * mesmas unidades (pixels físicos), então basta o tamanho da imagem tirada
 * daquele monitor para cair no lugar certo, seja qual for o zoom.
 */
export function cropForElement(
  rect: readonly [number, number, number, number],
  monitor: { x: number; y: number; w: number; h: number },
  bitmap: Size,
): PixelRect | null {
  if (monitor.w <= 0 || monitor.h <= 0) return null;
  const scale = bitmap.width / monitor.w;
  return clip(
    {
      x: (rect[0] - monitor.x - PADDING) * scale,
      y: (rect[1] - monitor.y - PADDING) * scale,
      width: (rect[2] + PADDING * 2) * scale,
      height: (rect[3] + PADDING * 2) * scale,
    },
    bitmap,
  );
}

/** Espaço entre uma mensagem e a marca desenhada em volta dela, nas unidades que as janelas usam. */
const MARK_PADDING = 4;

/**
 * Onde desenhar a marca de uma mensagem pega na camada, nas unidades da própria
 * camada: dentro do monitor dela, com as medidas que as janelas do app usam.
 */
export function markForElement(
  rect: readonly [number, number, number, number],
  monitor: { x: number; y: number; w: number; h: number },
  display: Size,
): PixelRect | null {
  if (monitor.w <= 0 || monitor.h <= 0 || display.width <= 0 || display.height <= 0) return null;
  const scale = display.width / monitor.w;
  return clip(
    {
      x: (rect[0] - monitor.x) * scale - MARK_PADDING,
      y: (rect[1] - monitor.y) * scale - MARK_PADDING,
      width: rect[2] * scale + MARK_PADDING * 2,
      height: rect[3] * scale + MARK_PADDING * 2,
    },
    display,
  );
}

/** A marca quando só se sabe o clique: a caixa de onde o print é cortado. */
export function markAroundPoint(point: { x: number; y: number }, display: Size, box: Size = DEFAULT_BOX): PixelRect | null {
  return cropAroundPoint(point, display, display, box);
}

/**
 * O corte quando só se sabe o clique. `point` é onde o clique caiu dentro do
 * monitor, e `display` é o tamanho desse monitor, os dois nas unidades que as
 * janelas do app usam.
 */
export function cropAroundPoint(point: { x: number; y: number }, display: Size, bitmap: Size, box: Size = DEFAULT_BOX): PixelRect | null {
  if (display.width <= 0 || display.height <= 0) return null;
  const scale = bitmap.width / display.width;
  const width = Math.min(box.width, display.width);
  const height = Math.min(box.height, display.height);
  // A caixa fica inteira na tela: perto de uma borda, ela desliza em vez de encolher.
  const left = Math.min(Math.max(0, point.x - width / 2), display.width - width);
  const top = Math.min(Math.max(0, point.y - height / 2), display.height - height);
  return clip({ x: left * scale, y: top * scale, width: width * scale, height: height * scale }, bitmap);
}
