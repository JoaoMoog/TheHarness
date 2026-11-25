import { dayOf } from './usage';

/**
 * Dates and urgency said in plain Portuguese, the way requests are written:
 * "até sexta", "amanhã", "dia 3", "30/11", "semana que vem", "urgente".
 * Plain rules, used when the AI is not there and to check what it says.
 */

/** Lower case, without accents, so "Terça" and "terca" read the same. */
const plain = (text: string): string =>
  text
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

const WEEKDAYS: ReadonlyArray<[RegExp, number]> = [
  [/\bdomingo\b/, 0],
  [/\bsegunda(-feira)?\b/, 1],
  [/\bterca(-feira)?\b/, 2],
  [/\bquarta(-feira)?\b/, 3],
  [/\bquinta(-feira)?\b/, 4],
  [/\bsexta(-feira)?\b/, 5],
  [/\bsabado\b/, 6],
];

const addDays = (date: Date, days: number): Date => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

/** The weekday names as people write them, for the AI to be told what day it is. */
export const WEEKDAY_NAMES = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'] as const;

/** A real calendar day, or nothing ("31/02" is not one). */
function calendarDay(year: number, month: number, day: number): Date | null {
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

/**
 * The first deadline the text names, as an ISO date (no time). Days that
 * already went by this month or year mean the next one. `undefined` when the
 * text names none.
 */
export function dueFromText(text: string, now: Date): string | undefined {
  const said = plain(text);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const found: Array<{ at: number; date: Date }> = [];
  const note = (index: number, date: Date | null): void => {
    if (index >= 0 && date) found.push({ at: index, date });
  };

  note(said.search(/\bhoje\b/), today);
  note(said.search(/\bdepois de amanha\b/), addDays(today, 2));
  const tomorrow = /\bamanha\b/g;
  for (let match = tomorrow.exec(said); match; match = tomorrow.exec(said)) {
    // "depois de amanhã" was counted above.
    if (!said.slice(Math.max(0, match.index - 10), match.index).includes('depois de')) note(match.index, addDays(today, 1));
  }

  for (const [name, weekday] of WEEKDAYS) {
    const index = said.search(name);
    if (index < 0) continue;
    // The next one: today's weekday means a week from now, as in "até sexta" said on a Friday.
    const ahead = (weekday - today.getDay() + 7) % 7 || 7;
    note(index, addDays(today, ahead));
  }

  // "semana que vem" or "próxima semana": the Friday of next week.
  note(said.search(/\b(semana que vem|proxima semana)\b/), addDays(today, ((5 - today.getDay() + 7) % 7) + 7));
  // "fim do mês": its last day.
  note(said.search(/\b(fim|final) do mes\b/), new Date(today.getFullYear(), today.getMonth() + 1, 0));

  const slash = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g;
  for (let match = slash.exec(said); match; match = slash.exec(said)) {
    const day = Number(match[1]);
    const month = Number(match[2]);
    const written = match[3] ? Number(match[3]) : undefined;
    const year = written === undefined ? today.getFullYear() : written < 100 ? 2000 + written : written;
    let date = calendarDay(year, month, day);
    // With no year, a day that already went by is next year's.
    if (date && written === undefined && date < today) date = calendarDay(year + 1, month, day);
    note(match.index, date);
  }

  const dayOfMonth = /\bdia (\d{1,2})\b(?!\/)/g;
  for (let match = dayOfMonth.exec(said); match; match = dayOfMonth.exec(said)) {
    const day = Number(match[1]);
    const thisMonth = calendarDay(today.getFullYear(), today.getMonth() + 1, day);
    if (thisMonth && thisMonth >= today) {
      note(match.index, thisMonth);
      continue;
    }
    // A day that already went by this month is next month's.
    const next = new Date(today.getFullYear(), today.getMonth() + 1, 1);
    note(match.index, calendarDay(next.getFullYear(), next.getMonth() + 1, day));
  }

  const first = found.sort((a, b) => a.at - b.at)[0];
  return first ? dayOf(first.date) : undefined;
}

/** How urgent the text says it is: 1 urgent, 2 normal, 3 can wait. */
export function priorityFromText(text: string): 1 | 2 | 3 {
  const said = plain(text);
  if (/\b(sem pressa|sem urgencia|quando (der|puder)|pode esperar|nao e urgente)\b/.test(said)) return 3;
  if (/\b(urgente|urgencia|pra ontem|para ontem|o quanto antes|o mais rapido possivel|asap|fora do ar|parad[oa] em producao)\b/.test(said)) return 1;
  return 2;
}
