import { powerMonitor } from 'electron';
import { data } from './data';

/**
 * Keeps the time on the task the person is on honest. It stops when the
 * screen locks, the computer sleeps, or nobody touches it for a while, at the
 * moment they really left. Back soon, it starts again by itself; back after a
 * long time, the person is asked (`back`). Every few minutes the app notes it
 * is still there, so closing without notice costs at most those minutes.
 */

const MINUTE = 60_000;
const isTest = process.env['HARNESS_TEST'] === '1';
/** Untouched this long, the person is away. In a test run only when the test asks: a test machine is never touched. */
const IDLE_MS = isTest ? Number(process.env['HARNESS_IDLE_MS']) || Number.POSITIVE_INFINITY : 15 * MINUTE;
/** Back within this, it was a short break: the clock starts again by itself. */
const BACK_WITHIN_MS = 30 * MINUTE;
const SEEN_EVERY_MS = 5 * MINUTE;

export interface FocusOptions {
  /** The person came back after a long time: ask whether to go back to the task. */
  back?: (taskId: string) => void;
}

/** Starts watching. Returns what stops it. */
export function keepFocusHonest(options: FocusOptions = {}): () => void {
  // When the clock stopped by itself; only then does it start again by itself.
  let stoppedAt: number | null = null;

  const stop = (atMs: number): void => {
    if (!data().getSnapshot().focus) return;
    stoppedAt = atMs;
    void data().pauseFocus({ why: 'away', at: new Date(atMs).toISOString() });
  };

  const back = (): void => {
    if (stoppedAt === null) return;
    const away = Date.now() - stoppedAt;
    stoppedAt = null;
    const { focus, paused } = data().getSnapshot();
    // The person chose something else meanwhile: that stands.
    if (focus || paused?.why !== 'away') return;
    if (away <= BACK_WITHIN_MS) void data().resumeFocus();
    else options.back?.(paused.taskId);
  };

  const left = (): void => stop(Date.now());
  powerMonitor.on('lock-screen', left);
  powerMonitor.on('suspend', left);
  powerMonitor.on('unlock-screen', back);
  powerMonitor.on('resume', back);

  const checkEvery = Number.isFinite(IDLE_MS) ? Math.max(250, Math.min(MINUTE, IDLE_MS / 2)) : MINUTE;
  const idle = setInterval(() => {
    const idleMs = powerMonitor.getSystemIdleTime() * 1000;
    if (idleMs >= IDLE_MS) stop(Date.now() - idleMs);
    else if (idleMs < Math.min(MINUTE, IDLE_MS)) back();
  }, checkEvery);

  const seen = setInterval(() => {
    if (data().getSnapshot().focus) data().seenFocus();
  }, SEEN_EVERY_MS);

  return () => {
    clearInterval(idle);
    clearInterval(seen);
    powerMonitor.off('lock-screen', left);
    powerMonitor.off('suspend', left);
    powerMonitor.off('unlock-screen', back);
    powerMonitor.off('resume', back);
  };
}
