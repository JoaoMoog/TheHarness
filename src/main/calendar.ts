import { net, powerMonitor } from 'electron';
import type { Meeting } from '@shared/domain';
import { meetingAt, nextChange, stretchAt } from '@shared/rules/calendar';
import { data } from './data';

/**
 * Keeps the person's meetings fresh, once the Microsoft 365 calendar is
 * connected: it is read every ten minutes, and right after the computer
 * wakes up. Reading only: nothing here writes to the calendar. The meetings
 * stay in memory; the engine says when the calendar needs the person again.
 */

const isTest = process.env['HARNESS_TEST'] === '1';
const EVERY_MS = (isTest && Number(process.env['HARNESS_CALENDAR_READ_MS'])) || 10 * 60_000;
/** The first reading, a moment after the app opens: the window comes first. */
const FIRST_AFTER_MS = isTest ? 500 : 10_000;

export function keepMeetingsFresh(): () => void {
  let timer: NodeJS.Timeout | null = null;
  let asleep = false;

  const schedule = (ms: number): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void read(), ms);
  };

  async function read(): Promise<void> {
    timer = null;
    // Asleep: the network may not be there. Waking up reads again.
    if (asleep) return;
    // Offline, or the calendar is not connected: the engine reads nothing, and the next look is the usual one.
    if (net.isOnline()) await data().refreshMeetings().catch(() => undefined);
    schedule(EVERY_MS);
  }

  const sleep = (): void => {
    asleep = true;
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const wake = (): void => {
    asleep = false;
    schedule(3_000);
  };

  powerMonitor.on('suspend', sleep);
  powerMonitor.on('resume', wake);
  powerMonitor.on('unlock-screen', wake);
  schedule(FIRST_AFTER_MS);

  return () => {
    if (timer) clearTimeout(timer);
    powerMonitor.off('suspend', sleep);
    powerMonitor.off('resume', wake);
    powerMonitor.off('unlock-screen', wake);
  };
}

/** A timer is never set further than this: the computer's clock can jump (sleep, a new time zone). */
const LOOK_AT_LEAST_EVERY_MS = 30 * 60_000;
/** How long the end of a meeting waits for the person to be back at the computer. */
const WAIT_FOR_PERSON_MS = 3 * 60 * 60_000;

export interface MeetingEvents {
  /** A stretch of meetings began; `meeting` is the one under way. */
  started(meeting: Meeting): void;
  /** The stretch ended. */
  ended(): void;
}

/**
 * Says when the person goes into a stretch of meetings and when they come out
 * of it: at each start and end, after every reading of the calendar, and on
 * waking up. Opening the app in the middle of a meeting counts as going in.
 */
export function followMeetings(events: MeetingEvents): () => void {
  let timer: NodeJS.Timeout | null = null;
  let inMeeting = false;
  let stopped = false;

  const meetings = (): Meeting[] => {
    const snapshot = data().getSnapshot();
    return snapshot.features.calendar && snapshot.meetings ? snapshot.meetings.items : [];
  };

  function look(): void {
    if (timer) clearTimeout(timer);
    timer = null;
    if (stopped) return;
    const now = new Date();
    const items = meetings();
    const stretch = stretchAt(items, now);
    if (stretch && !inMeeting) {
      inMeeting = true;
      const meeting = meetingAt(items, now);
      if (meeting) events.started(meeting);
    } else if (!stretch && inMeeting) {
      inMeeting = false;
      events.ended();
    }
    const next = nextChange(items, now);
    const wait = next ? next.getTime() - now.getTime() + 250 : LOOK_AT_LEAST_EVERY_MS;
    timer = setTimeout(look, Math.min(Math.max(wait, 1000), LOOK_AT_LEAST_EVERY_MS));
  }

  let seen = data().getSnapshot().meetings;
  const unsubscribe = data().subscribe(() => {
    const now = data().getSnapshot().meetings;
    if (now === seen) return;
    seen = now;
    look();
  });
  powerMonitor.on('resume', look);
  look();

  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    unsubscribe();
    powerMonitor.off('resume', look);
  };
}

/**
 * Runs `then` once the person is at the computer: now, or as soon as they
 * unlock it or use it again (a meeting ends while they are still in the
 * meeting room, say). Gives up after a few hours.
 */
export function whenAtTheComputer(then: () => void): void {
  const here = (): boolean => {
    const state = powerMonitor.getSystemIdleState(60);
    return state === 'active' || state === 'unknown';
  };
  if (isTest || here()) {
    then();
    return;
  }
  const since = Date.now();
  const poll = setInterval(() => {
    if (Date.now() - since > WAIT_FOR_PERSON_MS) {
      clearInterval(poll);
      return;
    }
    if (!here()) return;
    clearInterval(poll);
    then();
  }, 10_000);
}
