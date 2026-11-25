/**
 * Where to cut the print of the screen. All inputs are plain numbers, so the
 * arithmetic that has to be right on screens of any size and zoom is tested
 * without a screen.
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

/** Breathing room around the message, in the screen's own pixels. */
const PADDING = 10;
/** What is cut when nothing could be read: a box this big around the click, in screen units. */
export const DEFAULT_BOX: Size = { width: 760, height: 260 };

function clip(rect: PixelRect, bitmap: Size): PixelRect | null {
  const x = Math.max(0, Math.round(rect.x));
  const y = Math.max(0, Math.round(rect.y));
  const right = Math.min(bitmap.width, Math.round(rect.x + rect.width));
  const bottom = Math.min(bitmap.height, Math.round(rect.y + rect.height));
  return right - x >= 4 && bottom - y >= 4 ? { x, y, width: right - x, height: bottom - y } : null;
}

/**
 * The cut for an element the reader measured. `rect` and `monitor` are both
 * in the same units (physical pixels), so only the size of the picture taken
 * of that monitor is needed to land on the right spot, whatever the zoom.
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

/** Room between a message and the mark drawn around it, in the units windows use. */
const MARK_PADDING = 4;

/**
 * Where to draw the mark of a picked message on the cover, in the cover's own
 * units: inside its display, measured the way the app's windows are.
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

/** The mark when only the click is known: the box the print is cut from. */
export function markAroundPoint(point: { x: number; y: number }, display: Size, box: Size = DEFAULT_BOX): PixelRect | null {
  return cropAroundPoint(point, display, display, box);
}

/**
 * The cut when only the click is known. `point` is where the click landed
 * inside the display, and `display` that display's size, both in the units
 * the app's windows use.
 */
export function cropAroundPoint(point: { x: number; y: number }, display: Size, bitmap: Size, box: Size = DEFAULT_BOX): PixelRect | null {
  if (display.width <= 0 || display.height <= 0) return null;
  const scale = bitmap.width / display.width;
  const width = Math.min(box.width, display.width);
  const height = Math.min(box.height, display.height);
  // Keep the whole box on the screen: near an edge it slides instead of shrinking.
  const left = Math.min(Math.max(0, point.x - width / 2), display.width - width);
  const top = Math.min(Math.max(0, point.y - height / 2), display.height - height);
  return clip({ x: left * scale, y: top * scale, width: width * scale, height: height * scale }, bitmap);
}
