import { cropAroundPoint, cropForElement } from '@shared/capture/crop';
import { parseReading } from '@shared/capture/parse';
import type { Reading } from '@shared/capture/protocol';
import type { CaptureTestResult } from '@shared/desktop';
import { writeDiagnostics } from './diagnostics';
import { pickPoint } from './overlay';
import { createScreenReader } from './reader';
import { captureDisplay } from './screenshot';

/**
 * Picking something from the screen, from the moment the person asks to the
 * moment the app knows what it got.
 *
 *   ask → the screen is covered → one click → the cover goes away →
 *   a print of that display and a reading of what was under the mouse,
 *   side by side → the print is cut around what was read.
 *
 * The print is the thing that must not fail; the text is a bonus.
 */

/** Time for the cover to really leave the screen before the picture is taken. */
const SETTLE_MS = 60;
/** The print shown back to the person is small; the full one is on disk. */
const PREVIEW_WIDTH = 720;

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const reader = createScreenReader();
let picking = false;

export const readerInstalled = (): boolean => reader.installed;

export function stopReader(): void {
  reader.stop();
}

/** Runs one pick. `null` when the person gave up, or when one is already under way. */
export async function pickOnce(): Promise<CaptureTestResult | null> {
  if (picking) return null;
  picking = true;
  try {
    // While the person aims, the window under the mouse gets its contents ready.
    void reader.wake();

    const picked = await pickPoint();
    if (!picked) return null;

    const started = Date.now();
    await delay(SETTLE_MS);
    const [screenshot, reading] = await Promise.all([
      captureDisplay(picked.display),
      reader.installed
        ? reader.read([process.pid])
        : Promise.resolve<Reading>({ ok: false, error: 'unavailable', detail: 'no reader on this computer' }),
    ]);

    const message = reading.ok ? parseReading(reading) : { text: '', how: 'nothing' as const };
    const bitmap = screenshot?.getSize();
    const cut =
      bitmap &&
      ((reading.ok && message.rect && reading.monitor ? cropForElement(message.rect, reading.monitor, bitmap) : null) ??
        cropAroundPoint(picked.inDisplay, picked.display.bounds, bitmap));
    const cropped = screenshot && cut ? screenshot.crop(cut) : null;

    const now = new Date();
    const ms = Date.now() - started;
    const folder = await writeDiagnostics({
      now,
      png: cropped?.toPNG() ?? null,
      reading,
      facts: {
        ms,
        understoodAs: message.how,
        readerProblem: reader.problem || undefined,
        display: { bounds: picked.display.bounds, scaleFactor: picked.display.scaleFactor },
        click: picked.inDisplay,
        screenshot: bitmap ?? null,
        cut: cut ?? null,
      },
    });

    const preview = cropped && cropped.getSize().width > PREVIEW_WIDTH ? cropped.resize({ width: PREVIEW_WIDTH }) : cropped;
    return {
      at: now.toISOString(),
      how: message.how,
      text: message.text,
      from: message.from,
      image: preview ? { src: preview.toDataURL(), ...preview.getSize() } : undefined,
      window: reading.ok && reading.window ? { title: reading.window.title, process: reading.window.process } : undefined,
      reader: reading.ok ? 'ok' : reading.error === 'unavailable' ? 'unavailable' : reading.error === 'timeout' ? 'timeout' : 'failed',
      ms,
      folder,
    };
  } finally {
    picking = false;
  }
}
