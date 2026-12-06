import type { Meeting } from '../../domain/model';
import { freeNow, meetingAt, stretchAt } from '../../domain/calendar/calendar';
import type { Workday } from '../../domain/calendar/calendar';
import { t } from '../textos';
import { clock } from './dates';
import { duration } from './duration';

/** O nome de uma reunião, do jeito que está no calendário. Ele fica neste computador. */
export const subjectOf = (meeting: Meeting): string => meeting.subject || t.calendar.untitled;

/**
 * O dia da pessoa numa frase: "Em reunião até 11:00: Daily", "Livre
 * até 15:00 (50 min) · depois: Refinamento", ou "Livre até o fim do seu dia
 * (2 h 10)". Nada fora do horário de trabalho.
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
