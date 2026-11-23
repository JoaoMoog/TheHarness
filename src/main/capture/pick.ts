import type { Display } from 'electron';
import { cropAroundPoint, cropForElement } from '@shared/capture/crop';
import { parseReading } from '@shared/capture/parse';
import type { Reading } from '@shared/capture/protocol';
import type { CaptureTestResult } from '@shared/desktop';
import { writeDiagnostics } from './diagnostics';
import { cancelPick, pickPoint } from './overlay';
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
/** The print shown back to the person is small, at most this wide in the units windows use; the full one is on disk. */
const PREVIEW_WIDTH = 720;
/** While the person aims, whatever is under the mouse is asked to get ready, this often. */
const WAKE_EVERY_MS = 350;
/** How long a question about the reader waits for it to finish starting. */
const STATE_WAIT_MS = 1500;

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const reader = createScreenReader();
let picking = false;
let warmUp: Promise<unknown> | null = null;

/**
 * Starts the reader ahead of time. Its first start after the computer is
 * turned on can take seconds, which is better spent before the first pick.
 */
export function warmUpReader(): void {
  if (reader.installed) warmUp = reader.start();
}

/** Whether text can be read here: there may be no reader, or it may have failed to start. */
export async function readerState(): Promise<'ready' | 'unavailable' | 'blocked'> {
  if (!reader.installed) return 'unavailable';
  if (!warmUp) return 'ready';
  // Still starting counts as ready: the capture itself says so if it turns out otherwise.
  const hello = await Promise.race([warmUp, delay(STATE_WAIT_MS).then(() => 'starting' as const)]);
  return hello === null ? 'blocked' : 'ready';
}

export function stopReader(): void {
  reader.stop();
}

/** Asking to pick while the screen is already covered means "never mind": the cover goes away. */
export const cancelPicking = (): boolean => cancelPick();

/** Everything one pick produced. */
export interface Picked {
  /** What was understood, in the shape the capture test shows back. */
  test: CaptureTestResult;
  /** The print, cut around what was picked. `null` when no picture could be taken. */
  png: Buffer | null;
  /** The print's size in the units windows use (on a screen with zoom it has more pixels than that). */
  size: { width: number; height: number } | null;
  /** The screen the click was on. */
  display: Display;
  /** True when what was picked is in Microsoft Teams. */
  fromTeams: boolean;
}

/**
 * Runs one pick. `null` when the person gave up, or when one is already under way.
 * `keepPrintForDiagnosis` also leaves the print in the diagnostics folder, which a
 * test of the capture wants and a real capture does not (its print is kept elsewhere,
 * and goes away when the request does).
 */
export async function pickOnce({ keepPrintForDiagnosis }: { keepPrintForDiagnosis: boolean }): Promise<Picked | null> {
  if (picking) return null;
  picking = true;
  try {
    // While the person aims, whatever is under the mouse gets its contents ready to be read.
    // The app's own windows are looked through: by now its cover is on top of everything.
    const own = [process.pid];
    void reader.wake(own);
    const waking = setInterval(() => void reader.wake(own), WAKE_EVERY_MS);
    const picked = await pickPoint().finally(() => clearInterval(waking));
    if (!picked) return null;

    const started = Date.now();
    await delay(SETTLE_MS);
    const [screenshot, reading] = await Promise.all([
      captureDisplay(picked.display),
      reader.installed
        ? reader.read([process.pid])
        : Promise.resolve<Reading>({ ok: false, error: 'unavailable', detail: 'no reader on this computer' }),
    ]);
    // A reader that failed now is tried again from scratch the next time anyone asks about it.
    if (!reading.ok && reading.error === 'unavailable' && reader.installed) warmUp = reader.start();

    const message = reading.ok ? parseReading(reading) : { text: '', how: 'nothing' as const };
    const bitmap = screenshot?.getSize();
    const cut =
      bitmap &&
      ((reading.ok && message.rect && reading.monitor ? cropForElement(message.rect, reading.monitor, bitmap) : null) ??
        cropAroundPoint(picked.inDisplay, picked.display.bounds, bitmap));
    const cropped = screenshot && cut ? screenshot.crop(cut) : null;

    const now = new Date();
    const ms = Date.now() - started;
    const png = cropped?.toPNG() ?? null;
    const folder = await writeDiagnostics({
      now,
      png: keepPrintForDiagnosis ? png : null,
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

    // The print is made of the screen's own pixels; on a screen with zoom there are more of
    // them than the units a window is measured in, and it is shown at its real size.
    const zoom = picked.display.scaleFactor || 1;
    const widest = Math.round(PREVIEW_WIDTH * zoom);
    const preview = cropped && cropped.getSize().width > widest ? cropped.resize({ width: widest, quality: 'best' }) : cropped;
    const shown = preview?.getSize();
    const whole = cropped?.getSize();
    const from = reading.ok ? reading.window : null;
    return {
      test: {
        at: now.toISOString(),
        how: message.how,
        text: message.text,
        from: message.from,
        image:
          preview && shown
            ? { src: preview.toDataURL(), width: Math.round(shown.width / zoom), height: Math.round(shown.height / zoom) }
            : undefined,
        window: from ? { title: from.title, process: from.process } : undefined,
        reader: reading.ok ? 'ok' : reading.error === 'unavailable' ? 'unavailable' : reading.error === 'timeout' ? 'timeout' : 'failed',
        ms,
        folder,
      },
      png,
      size: whole ? { width: Math.round(whole.width / zoom), height: Math.round(whole.height / zoom) } : null,
      display: picked.display,
      fromTeams: from ? /teams/i.test(`${from.process} ${from.cls}`) : false,
    };
  } finally {
    picking = false;
  }
}
