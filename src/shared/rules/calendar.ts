import type { Snapshot } from '../api';
import type { Meeting } from '../domain';
import { minutesLeftToday } from './next';

/**
 * The person's day, from the meetings in the calendar: whether they are in
 * one now, until when they are free, and what comes next.
 *
 * A meeting takes the person's time unless they show as free in it, it was
 * cancelled, they said no, or it lasts the whole day (a holiday, a day off).
 * "Maybe" counts: the time is taken until the person says otherwise.
 * Meetings one right after the other (five minutes apart or less) are one
 * stretch: nobody picks a task up for the minutes in between.
 */

const MINUTE = 60_000;
const BACK_TO_BACK_MS = 5 * MINUTE;

export interface Workday {
  start: string;
  end: string;
}

/** Meetings close together, as one stretch of time taken. */
export interface Stretch {
  start: Date;
  end: Date;
  meetings: Meeting[];
}

export interface FreeTime {
  /** Free until then: the next meeting, or the end of the workday. */
  until: Date;
  minutes: number;
  /** The meeting that ends the free time, when one does. */
  meeting?: Meeting;
}

export function takesTime(meeting: Meeting): boolean {
  return !meeting.allDay && !meeting.cancelled && !meeting.declined && meeting.showAs !== 'free';
}

/** The meetings that take time, in the order they happen. */
export function busyMeetings(meetings: readonly Meeting[]): Meeting[] {
  return meetings.filter(takesTime).sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || Date.parse(a.end) - Date.parse(b.end));
}

/** The meetings as stretches of time taken, in order. */
export function stretchesOf(meetings: readonly Meeting[]): Stretch[] {
  const stretches: Stretch[] = [];
  for (const meeting of busyMeetings(meetings)) {
    const start = Date.parse(meeting.start);
    const end = Date.parse(meeting.end);
    const last = stretches.at(-1);
    if (last && start <= last.end.getTime() + BACK_TO_BACK_MS) {
      last.meetings.push(meeting);
      if (end > last.end.getTime()) last.end = new Date(end);
    } else {
      stretches.push({ start: new Date(start), end: new Date(end), meetings: [meeting] });
    }
  }
  return stretches;
}

/** The stretch of meetings the person is in at `now`. */
export function stretchAt(meetings: readonly Meeting[], now: Date): Stretch | undefined {
  const at = now.getTime();
  return stretchesOf(meetings).find((stretch) => stretch.start.getTime() <= at && at < stretch.end.getTime());
}

/** The meeting under way at `now`; in the minutes between two close meetings, the one about to start. */
export function meetingAt(meetings: readonly Meeting[], now: Date): Meeting | undefined {
  const stretch = stretchAt(meetings, now);
  if (!stretch) return undefined;
  const at = now.getTime();
  const under = stretch.meetings.filter((meeting) => Date.parse(meeting.start) <= at && at < Date.parse(meeting.end));
  return under.at(-1) ?? stretch.meetings.find((meeting) => Date.parse(meeting.start) > at);
}

/** The next meeting that starts after `now`. */
export function nextMeeting(meetings: readonly Meeting[], now: Date): Meeting | undefined {
  const at = now.getTime();
  return busyMeetings(meetings).find((meeting) => Date.parse(meeting.start) > at);
}

/** Today at a clock time ("18:00"), in the computer's own time. */
function clockToday(clock: string, now: Date): Date {
  const [hour = 0, minute = 0] = clock.split(':').map(Number);
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute);
}

/** The time free from now, inside the workday. Nothing during a meeting, or outside the workday. */
export function freeNow(meetings: readonly Meeting[], now: Date, workday: Workday): FreeTime | null {
  if (minutesLeftToday(workday, now) === undefined || stretchAt(meetings, now)) return null;
  const dayEnd = clockToday(workday.end, now);
  const next = nextMeeting(meetings, now);
  const minutesTo = (until: Date): number => Math.max(0, Math.round((until.getTime() - now.getTime()) / MINUTE));
  if (next && Date.parse(next.start) < dayEnd.getTime()) {
    const until = new Date(next.start);
    return { until, minutes: minutesTo(until), meeting: next };
  }
  return { until: dayEnd, minutes: minutesTo(dayEnd) };
}

/**
 * Minutes free from now, for "Por onde começo?": until the next meeting when
 * the calendar is read, until the end of the workday when it is not. Nothing
 * during a meeting or outside the workday.
 */
export function freeMinutes(snapshot: Pick<Snapshot, 'meetings' | 'settings'>, now: Date): number | undefined {
  if (!snapshot.meetings) return minutesLeftToday(snapshot.settings.workday, now);
  return freeNow(snapshot.meetings.items, now, snapshot.settings.workday)?.minutes;
}

/** Today's meetings that take time, in order. */
export function meetingsToday(meetings: readonly Meeting[], now: Date): Meeting[] {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
  return busyMeetings(meetings).filter((meeting) => Date.parse(meeting.end) > start && Date.parse(meeting.start) < end);
}

/** The next moment something changes (a stretch starts or ends), after `now`: when to look again. */
export function nextChange(meetings: readonly Meeting[], now: Date): Date | undefined {
  const at = now.getTime();
  const moments = stretchesOf(meetings)
    .flatMap((stretch) => [stretch.start.getTime(), stretch.end.getTime()])
    .filter((moment) => moment > at);
  return moments.length > 0 ? new Date(Math.min(...moments)) : undefined;
}
