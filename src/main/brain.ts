import { powerMonitor } from 'electron';
import { data } from './data';

/**
 * The gardener's turn: while the computer has been idle for a while, and at
 * most once an hour, the second brain is tended (files checked, notes
 * lifted, archived or merged, the journal and the folder's pages tidied).
 * It never runs while the person is working: it waits for the computer to
 * rest.
 */

const LOOK_EVERY_MS = 60_000;
/** Idle at least this long, in seconds: the person stepped away. */
const IDLE_FOR_S = 5 * 60;
/** At most once in this long. */
const AT_MOST_EVERY_MS = 60 * 60_000;

export interface TendOptions {
  tend?: () => Promise<void>;
  /** How long the computer has been idle, in seconds. */
  idleSeconds?: () => number;
  lookEveryMs?: number;
  idleFor?: number;
  atMostEveryMs?: number;
}

export function tendWhenIdle(options: TendOptions = {}): () => void {
  const tend = options.tend ?? (() => data().tendBrain());
  const idleSeconds = options.idleSeconds ?? (() => powerMonitor.getSystemIdleTime());
  let last = 0;
  let running = false;
  const timer = setInterval(() => {
    if (running || Date.now() - last < (options.atMostEveryMs ?? AT_MOST_EVERY_MS)) return;
    if (idleSeconds() < (options.idleFor ?? IDLE_FOR_S)) return;
    running = true;
    last = Date.now();
    void tend()
      .catch(() => undefined)
      .finally(() => {
        running = false;
      });
  }, options.lookEveryMs ?? LOOK_EVERY_MS);
  return () => clearInterval(timer);
}
