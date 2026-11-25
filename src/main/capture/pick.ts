import type { Display } from 'electron';
import { cropAroundPoint, cropForElement, markAroundPoint, markForElement } from '@shared/capture/crop';
import type { PixelRect } from '@shared/capture/crop';
import { parseReading } from '@shared/capture/parse';
import type { Reading } from '@shared/capture/protocol';
import type { CaptureTestResult } from '@shared/desktop';
import { writeDiagnostics } from './diagnostics';
import { SETTLE_MS, cancelPick, coverScreens, pickPoint, stopPick } from './overlay';
import type { PickedPoint } from './overlay';
import { createScreenReader } from './reader';
import { captureDisplay } from './screenshot';

/**
 * Picking something from the screen, from the moment the person asks to the
 * moment the app knows what it got.
 *
 *   ask → the screen is covered → a click → a print of that display and a
 *   reading of what was under the mouse, side by side → the print is cut
 *   around what was read.
 *
 * The capture test takes one click, and the cover goes away before reading.
 * Picking messages takes as many clicks as the person likes: each one marks a
 * message on the cover, a click on a mark takes it back, and Enter (or
 * "Pronto", or the shortcut again) ends it.
 *
 * The print is the thing that must not fail; the text is a bonus.
 */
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

/** Asking to pick while the screen is covered ends the pick: with what is marked, or with nothing. */
export const stopPicking = (): boolean => stopPick();

/** The app's window went away: the cover goes too, and nothing is kept. */
export const cancelPicking = (): void => cancelPick();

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
  /** The chat's number for the message, when it was one. */
  messageId?: string;
  /** Where it is marked on the cover, inside its display, in the units windows use. */
  mark: PixelRect;
  /** The reader only saw the app's own cover: it could not look through it. */
  blockedByCover: boolean;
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
    const picked = await whileAiming(() => pickPoint());
    if (!picked) return null;
    // The cover is gone; give it a moment to really leave the screen before the picture.
    await delay(SETTLE_MS);
    return await readAt(picked, keepPrintForDiagnosis);
  } finally {
    picking = false;
  }
}

/**
 * While the person aims, whatever is under the mouse gets its contents ready
 * to be read. The app's own windows are looked through: its cover is on top.
 */
async function whileAiming<T>(aim: () => Promise<T>): Promise<T> {
  const own = [process.pid];
  void reader.wake(own);
  const waking = setInterval(() => void reader.wake(own), WAKE_EVERY_MS);
  try {
    return await aim();
  } finally {
    clearInterval(waking);
  }
}

/**
 * Whether the reader sees through the cover while it lets clicks pass. Assumed
 * at first; the first time it does not, the cover steps off the screen for
 * every read after that.
 */
let readsThroughCover = true;

/**
 * Lets the person mark the messages of a request, one click each, and reads
 * each one as it is marked. `null` when nothing was marked, or they gave up.
 */
export async function pickMessages(): Promise<Picked[] | null> {
  if (picking) return null;
  picking = true;
  try {
    return await whileAiming(
      () =>
        new Promise<Picked[] | null>((resolve) => {
          const kept: Picked[] = [];
          let reading: { displayId: number; mark: PixelRect } | null = null;
          let queue: Promise<void> = Promise.resolve();
          let over = false;

          const draw = (): void =>
            cover.setMarks([
              ...kept.map((picked, index) => ({ id: `m${index}`, ...picked.mark, displayId: picked.display.id, reading: false })),
              ...(reading ? [{ id: 'reading', ...reading.mark, displayId: reading.displayId, reading: true }] : []),
            ]);
          const finish = (result: Picked[] | null): void => {
            if (over) return;
            over = true;
            cover.close();
            resolve(result);
          };
          // A read still under way is waited for: the message being read counts.
          const finishWhenRead = (): void => void queue.then(() => finish(kept.length > 0 ? [...kept] : null));

          const read = async (point: PickedPoint): Promise<Picked> => {
            if (readsThroughCover) {
              const through = await cover.seeThrough(() => readAt(point, false));
              if (!through.blockedByCover) return through;
              readsThroughCover = false;
              console.log('pick: the reader cannot see through the cover; it steps aside for each read from now on');
            }
            return cover.hideFor(() => readAt(point, false));
          };

          const cover = coverScreens(true, {
            click: (point) => {
              queue = queue.then(async () => {
                if (over) return;
                // A click on a mark takes that message back.
                const hit = kept.findIndex((picked) => picked.display.id === point.display.id && inside(picked.mark, point.inDisplay));
                if (hit >= 0) {
                  kept.splice(hit, 1);
                  draw();
                  return;
                }
                reading = { displayId: point.display.id, mark: { x: point.inDisplay.x - 12, y: point.inDisplay.y - 12, width: 24, height: 24 } };
                draw();
                const picked = await read(point).catch((error: unknown) => {
                  console.error('pick: reading failed', error);
                  return null;
                });
                reading = null;
                if (over) return;
                // The same message picked again is taken back too.
                const again = picked?.messageId === undefined ? -1 : kept.findIndex((other) => other.messageId === picked.messageId);
                if (again >= 0) kept.splice(again, 1);
                else if (picked && (picked.png || picked.test.text)) kept.push(picked);
                draw();
              });
            },
            done: finishWhenRead,
            stop: finishWhenRead,
            idle: finishWhenRead,
            cancel: () => finish(null),
          });
        }),
    );
  } finally {
    picking = false;
  }
}

const inside = (rect: PixelRect, point: { x: number; y: number }): boolean =>
  point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height;

/** Reads what is under a click and takes the print around it. */
async function readAt(picked: PickedPoint, keepPrintForDiagnosis: boolean): Promise<Picked> {
  const started = Date.now();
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
    messageId: message.messageId,
    mark:
      (reading.ok && message.rect && reading.monitor ? markForElement(message.rect, reading.monitor, picked.display.bounds) : null) ??
      markAroundPoint(picked.inDisplay, picked.display.bounds) ?? { x: picked.inDisplay.x - 12, y: picked.inDisplay.y - 12, width: 24, height: 24 },
    blockedByCover: !reading.ok && reading.error === 'own-window',
  };
}
