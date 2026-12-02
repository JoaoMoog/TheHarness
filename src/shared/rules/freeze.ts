import type { ReleaseFreeze } from '../domain';
import { RELEASE_TIME_ZONE, isoToZoned } from './release';

/**
 * O congelamento de produção: dias em que nada sobe, nem agendado. O dia é o
 * de Brasília, esteja o computador onde estiver.
 */

export type FreezeReason = { kind: 'weekday'; weekday: number } | { kind: 'date'; date: string } | { kind: 'month-end'; days: number };

/** "2026-12-04": o dia, em Brasília, de um instante. */
export function dayInZone(at: Date | string, timeZone = RELEASE_TIME_ZONE): string {
  return isoToZoned(typeof at === 'string' ? new Date(at) : at, timeZone).slice(0, 10);
}

/** Por que um instante cai num dia congelado; `null` quando pode subir. */
export function freezeReason(at: Date | string, rules: ReleaseFreeze | undefined): FreezeReason | null {
  if (!rules) return null;
  const day = dayInZone(at);
  if (rules.dates.includes(day)) return { kind: 'date', date: day };
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  // O dia da semana de uma data de calendário não depende de fuso: meio-dia em UTC daquele dia.
  const weekday = new Date(Date.UTC(year, month - 1, date, 12)).getUTCDay();
  if (rules.weekdays.includes(weekday)) return { kind: 'weekday', weekday };
  if (rules.monthEndDays > 0) {
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    if (date > lastDay - rules.monthEndDays) return { kind: 'month-end', days: rules.monthEndDays };
  }
  return null;
}

/** Verdadeiro quando há alguma regra de congelamento ligada. */
export function freezeOn(rules: ReleaseFreeze | undefined): boolean {
  return Boolean(rules && (rules.weekdays.length > 0 || rules.dates.length > 0 || rules.monthEndDays > 0));
}

const iso = (year: number, month: number, day: number): string => `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

/** O domingo de Páscoa (o cálculo de Meeus/Jones/Butcher). */
function easter(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

/**
 * Os feriados nacionais de um ano, mais Carnaval e Corpus Christi (pontos
 * facultativos em que quase ninguém quer subir nada). Os estaduais e
 * municipais a pessoa acrescenta.
 */
export function nationalHolidays(year: number): string[] {
  const shift = (days: number): string => {
    const at = new Date(easter(year).getTime() + days * 86_400_000);
    return iso(at.getUTCFullYear(), at.getUTCMonth() + 1, at.getUTCDate());
  };
  const fixed = [
    [1, 1],
    [4, 21],
    [5, 1],
    [9, 7],
    [10, 12],
    [11, 2],
    [11, 15],
    [11, 20],
    [12, 25],
  ].map(([month, day]) => iso(year, month!, day!));
  // Carnaval (segunda e terça), Sexta-feira Santa e Corpus Christi.
  return [...fixed, shift(-48), shift(-47), shift(-2), shift(60)].sort();
}
