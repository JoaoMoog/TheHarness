import { calendarDaysBetween, parseLocalDate } from '../rules/time';

/**
 * Dates the way people say them: "hoje 14:00", "há 4 dias", "sexta".
 * Every function takes `now`, so the same input always gives the same words.
 */

const LOCALE = 'pt-BR';

const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** A time of day, as the person reads it: 09:30. */
export function clock(date: Date): string {
  return new Intl.DateTimeFormat(LOCALE, { hour: '2-digit', minute: '2-digit' }).format(date);
}

function shortDate(date: Date): string {
  return new Intl.DateTimeFormat(LOCALE, { day: '2-digit', month: '2-digit' }).format(date);
}

/** "quarta", "sábado": the weekday without the "-feira". */
function weekday(date: Date): string {
  const name = new Intl.DateTimeFormat(LOCALE, { weekday: 'long' }).format(date);
  return name.replace('-feira', '');
}

/** A day relative to today, in lower case: "hoje", "amanhã", "quinta", "há 4 dias", "27/11". */
export function dayLabel(date: Date, now: Date): string {
  const days = calendarDaysBetween(now, date);
  if (days === 0) return 'hoje';
  if (days === 1) return 'amanhã';
  if (days === -1) return 'ontem';
  if (days > 1 && days < 7) return weekday(date);
  if (days < -1 && days >= -14) return `há ${-days} dias`;
  return shortDate(date);
}

/** "Hoje 14:00", "Quinta 10:00", "27/11 10:00". */
export function dayAndTime(iso: string, now: Date): string {
  const date = new Date(iso);
  return `${capitalize(dayLabel(date, now))} ${clock(date)}`;
}

/** How long ago something happened: "agora", "há 40 min", "há 2 h", "ontem 16:40", "há 3 dias". */
export function timeAgo(iso: string, now: Date): string {
  const date = new Date(iso);
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  const days = calendarDaysBetween(date, now);

  if (minutes < 1) return 'agora';
  if (days === 0) {
    if (minutes < 60) return `há ${minutes} min`;
    return `há ${Math.floor(minutes / 60)} h`;
  }
  if (days === 1) return `ontem ${clock(date)}`;
  if (days <= 14) return `há ${days} dias`;
  return shortDate(date);
}

export type DueTone = 'danger' | 'warning' | 'neutral';

export interface DueInfo {
  /** Calendar days until the due date; negative when it has passed. */
  days: number;
  tone: DueTone;
  /** "hoje", "amanhã", "sexta", "27/11" — or the overdue distance in days. */
  day: string;
}

export function dueInfo(dueOn: string, now: Date): DueInfo {
  const date = parseLocalDate(dueOn);
  const days = calendarDaysBetween(now, date);
  // Late is something to deal with, not an alarm: red is kept for what broke.
  const tone: DueTone = days <= 1 ? 'warning' : 'neutral';
  return { days, tone, day: days < 0 ? whenWas(date, now) : dayLabel(date, now) };
}

/** A day gone by, the way people say it: "ontem", "segunda", "18/11". */
export function whenWas(date: Date, now: Date): string {
  const days = calendarDaysBetween(now, date);
  if (days === -1) return 'ontem';
  if (days < -1 && days > -7) return weekday(date);
  return days === 0 ? 'hoje' : shortDate(date);
}

/** "Quarta-feira, 25 de novembro". */
export function longDate(now: Date): string {
  return capitalize(new Intl.DateTimeFormat(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' }).format(now));
}

/** A value for `<input type="datetime-local">`, in local time. */
export function toDateTimeInputValue(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
