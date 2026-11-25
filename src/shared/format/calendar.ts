import type { Meeting } from '../domain';
import { freeNow, meetingAt, stretchAt } from '../rules/calendar';
import type { Workday } from '../rules/calendar';
import { t } from '../textos';
import { clock } from './dates';
import { duration } from './duration';

/** A meeting's name, as the calendar has it. It stays on this computer. */
export const subjectOf = (meeting: Meeting): string => meeting.subject || t.calendar.untitled;

/**
 * The person's day in one sentence: "Em reunião até 11:00: Daily", "Livre
 * até 15:00 (50 min) · depois: Refinamento", or "Livre até o fim do seu dia
 * (2 h 10)". Nothing outside the workday.
 */
export function dayLine(meetings: readonly Meeting[], now: Date, workday: Workday): string | null {
  const stretch = stretchAt(meetings, now);
  const meeting = meetingAt(meetings, now);
  if (stretch && meeting) return t.calendar.inMeeting(clock(stretch.end), subjectOf(meeting));
  const free = freeNow(meetings, now, workday);
  if (!free) return null;
  return free.meeting
    ? `${t.calendar.freeUntil(clock(free.until), duration(free.minutes))} · ${t.calendar.then(subjectOf(free.meeting))}`
    : t.calendar.dayEnd(duration(free.minutes));
}
