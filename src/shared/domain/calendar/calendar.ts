import type { Snapshot } from '../snapshot';
import type { Meeting } from '../model';
import { minutesLeftToday } from '../tasks/next';

/**
 * O dia da pessoa, a partir das reuniões do calendário: se ela está numa
 * agora, até quando está livre, e o que vem depois.
 *
 * Uma reunião ocupa o tempo da pessoa, a não ser que ela apareça como livre
 * nela, que a reunião tenha sido cancelada, que ela tenha recusado, ou que dure
 * o dia inteiro (um feriado, uma folga). "Talvez" conta: o tempo fica ocupado
 * até a pessoa dizer outra coisa. Reuniões uma logo depois da outra (com cinco
 * minutos ou menos entre elas) são um bloco só: ninguém pega uma tarefa para os
 * minutos no meio.
 */

const MINUTE = 60_000;
const BACK_TO_BACK_MS = 5 * MINUTE;

export interface Workday {
  start: string;
  end: string;
}

/** Reuniões próximas, como um bloco só de tempo ocupado. */
export interface Stretch {
  start: Date;
  end: Date;
  meetings: Meeting[];
}

export interface FreeTime {
  /** Livre até esse momento: a próxima reunião, ou o fim do horário de trabalho. */
  until: Date;
  minutes: number;
  /** A reunião que encerra o tempo livre, quando há uma. */
  meeting?: Meeting;
}

export function takesTime(meeting: Meeting): boolean {
  return !meeting.allDay && !meeting.cancelled && !meeting.declined && meeting.showAs !== 'free';
}

/** As reuniões que ocupam tempo, na ordem em que acontecem. */
export function busyMeetings(meetings: readonly Meeting[]): Meeting[] {
  return meetings.filter(takesTime).sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || Date.parse(a.end) - Date.parse(b.end));
}

/** As reuniões como blocos de tempo ocupado, em ordem. */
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

/** O bloco de reuniões em que a pessoa está em `now`. */
export function stretchAt(meetings: readonly Meeting[], now: Date): Stretch | undefined {
  const at = now.getTime();
  return stretchesOf(meetings).find((stretch) => stretch.start.getTime() <= at && at < stretch.end.getTime());
}

/** A reunião em andamento em `now`; nos minutos entre duas reuniões próximas, a que está para começar. */
export function meetingAt(meetings: readonly Meeting[], now: Date): Meeting | undefined {
  const stretch = stretchAt(meetings, now);
  if (!stretch) return undefined;
  const at = now.getTime();
  const under = stretch.meetings.filter((meeting) => Date.parse(meeting.start) <= at && at < Date.parse(meeting.end));
  return under.at(-1) ?? stretch.meetings.find((meeting) => Date.parse(meeting.start) > at);
}

/** A próxima reunião que começa depois de `now`. */
export function nextMeeting(meetings: readonly Meeting[], now: Date): Meeting | undefined {
  const at = now.getTime();
  return busyMeetings(meetings).find((meeting) => Date.parse(meeting.start) > at);
}

/** Hoje num horário do relógio ("18:00"), na hora do próprio computador. */
function clockToday(clock: string, now: Date): Date {
  const [hour = 0, minute = 0] = clock.split(':').map(Number);
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute);
}

/** O tempo livre a partir de agora, dentro do horário de trabalho. Nada durante uma reunião, ou fora do horário. */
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
 * Minutos livres a partir de agora, para "Por onde começo?": até a próxima
 * reunião quando o calendário é lido, até o fim do horário de trabalho quando
 * não é. Nada durante uma reunião ou fora do horário de trabalho.
 */
export function freeMinutes(snapshot: Pick<Snapshot, 'meetings' | 'settings'>, now: Date): number | undefined {
  if (!snapshot.meetings) return minutesLeftToday(snapshot.settings.workday, now);
  return freeNow(snapshot.meetings.items, now, snapshot.settings.workday)?.minutes;
}

/** As reuniões de hoje que ocupam tempo, em ordem. */
export function meetingsToday(meetings: readonly Meeting[], now: Date): Meeting[] {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
  return busyMeetings(meetings).filter((meeting) => Date.parse(meeting.end) > start && Date.parse(meeting.start) < end);
}

/** O próximo momento em que algo muda (um bloco começa ou termina), depois de `now`: quando olhar de novo. */
export function nextChange(meetings: readonly Meeting[], now: Date): Date | undefined {
  const at = now.getTime();
  const moments = stretchesOf(meetings)
    .flatMap((stretch) => [stretch.start.getTime(), stretch.end.getTime()])
    .filter((moment) => moment > at);
  return moments.length > 0 ? new Date(Math.min(...moments)) : undefined;
}
