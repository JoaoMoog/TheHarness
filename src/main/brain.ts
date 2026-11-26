import { freemem } from 'node:os';
import { powerMonitor } from 'electron';
import { meetingAt } from '@shared/rules/calendar';
import { data } from './data';

/**
 * The gardener's turn: while the computer has been idle for a while, and at
 * most once an hour, the second brain is tended (files checked, notes
 * lifted, archived or merged, the journal and the folder's pages tidied).
 * It never runs while the person is working: it waits for the computer to
 * rest.
 *
 * The local AI works in that same turn only when, on top of that, the
 * computer is plugged in, the person is not in a meeting (idle is not away:
 * a video call is idle too) and there is memory for its models. While it
 * works, the person coming back, or the computer going on battery, stops it
 * at once: its process is stopped, and its memory comes back.
 */

const LOOK_EVERY_MS = 60_000;
/** Idle at least this long, in seconds: the person stepped away. */
const IDLE_FOR_S = 5 * 60;
/** At most once in this long. */
const AT_MOST_EVERY_MS = 60 * 60_000;
/** While the local AI works: how often to look whether the person came back. */
const WATCH_EVERY_MS = 2_000;
/** Idle for less than this, in seconds: the person is back. */
const BACK_S = 10;
/** Free memory the computer keeps for everything else while a model is loaded. */
const MEMORY_SPARE = 1.5 * 1024 ** 3;

export interface ThinkState {
  onBattery: boolean;
  inMeeting: boolean;
  /** Free memory, and the biggest model there is, in bytes. */
  freeBytes: number;
  modelBytes: number;
}

/** True when the local AI may work now. */
export function mayThink(state: ThinkState): boolean {
  return !state.onBattery && !state.inMeeting && state.modelBytes > 0 && state.freeBytes >= state.modelBytes + MEMORY_SPARE;
}

/** The computer as it is now. */
function thinkStateNow(): ThinkState {
  const snapshot = data().getSnapshot();
  const models = [snapshot.localAi?.search.model?.bytes ?? 0, snapshot.localAi?.gardener.model?.bytes ?? 0];
  return {
    onBattery: powerMonitor.isOnBatteryPower(),
    inMeeting: Boolean(meetingAt(snapshot.meetings?.items ?? [], new Date())),
    freeBytes: freemem(),
    modelBytes: Math.max(...models),
  };
}

export interface TendOptions {
  tend?: (options: { signal: AbortSignal; localAi: boolean }) => Promise<void>;
  /** How long the computer has been idle, in seconds. */
  idleSeconds?: () => number;
  /** True when the local AI may work now. */
  localAiMayWork?: () => boolean;
  lookEveryMs?: number;
  watchEveryMs?: number;
  idleFor?: number;
  atMostEveryMs?: number;
}

export function tendWhenIdle(options: TendOptions = {}): () => void {
  const tend = options.tend ?? ((round) => data().tendBrain(round));
  const idleSeconds = options.idleSeconds ?? (() => powerMonitor.getSystemIdleTime());
  const localAiMayWork =
    options.localAiMayWork ??
    (() => {
      try {
        return mayThink(thinkStateNow());
      } catch {
        // The computer's state could not be read: the rules work alone, as always.
        return false;
      }
    });
  let last = 0;
  let running = false;
  const timer = setInterval(() => {
    if (running || Date.now() - last < (options.atMostEveryMs ?? AT_MOST_EVERY_MS)) return;
    if (idleSeconds() < (options.idleFor ?? IDLE_FOR_S)) return;
    running = true;
    last = Date.now();
    const controller = new AbortController();
    const localAi = localAiMayWork();
    // The person came back, or the computer went on battery: the local AI stops at once.
    const watch = localAi
      ? setInterval(() => {
          if (idleSeconds() < BACK_S || !localAiMayWork()) controller.abort();
        }, options.watchEveryMs ?? WATCH_EVERY_MS)
      : undefined;
    void tend({ signal: controller.signal, localAi })
      .catch(() => undefined)
      .finally(() => {
        clearInterval(watch);
        running = false;
      });
  }, options.lookEveryMs ?? LOOK_EVERY_MS);
  return () => clearInterval(timer);
}
