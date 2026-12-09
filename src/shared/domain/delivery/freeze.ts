import type { FreezePeriod, FreezeWindow, ReleaseFreeze, WeekTime } from '../model';
import { RELEASE_TIME_ZONE, isoToZoned, zonedToIso } from './release';

/**
 * O congelamento de produção: dias em que nada sobe, nem agendado. O dia é o
 * de Brasília, esteja o computador onde estiver.
 */

export type FreezeReason =
  | { kind: 'weekday'; weekday: number }
  | { kind: 'date'; date: string }
  | { kind: 'month-end'; days: number }
  /** `until`: o instante (ISO) em que a janela ou o período termina. */
  | { kind: 'window'; label: string; until: string }
  | { kind: 'period'; label: string; until: string };

const WEEK_MINUTES = 7 * 24 * 60;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Os minutos desde domingo 00:00 de um horário da semana; `null` quando a hora não vale. */
export function weekMinute(at: WeekTime): number | null {
  const match = TIME.exec(at.time);
  if (!match || !Number.isInteger(at.weekday) || at.weekday < 0 || at.weekday > 6) return null;
  return at.weekday * 1440 + Number(match[1]) * 60 + Number(match[2]);
}

/** "2026-12-04T18:00" mais alguns minutos, ainda no relógio de Brasília. */
function addLocal(local: string, minutes: number): string {
  return new Date(Date.parse(`${local}:00.000Z`) + minutes * 60_000).toISOString().slice(0, 16);
}

/** A janela semanal em que um horário local cai, e quantos minutos faltam para ela acabar. */
function inWindow(local: string, window: FreezeWindow): number | null {
  const from = weekMinute(window.from);
  const to = weekMinute(window.to);
  if (from === null || to === null || from === to) return null;
  const weekday = new Date(`${local.slice(0, 10)}T12:00:00.000Z`).getUTCDay();
  const now = weekday * 1440 + Number(local.slice(11, 13)) * 60 + Number(local.slice(14, 16));
  const inside = from < to ? now >= from && now < to : now >= from || now < to;
  return inside ? (to - now + WEEK_MINUTES) % WEEK_MINUTES : null;
}

/** O período em que um horário local cai. */
function inPeriod(local: string, period: FreezePeriod): boolean {
  return period.start <= local && local < period.end;
}

/** "2026-12-04": o dia, em Brasília, de um instante. */
export function dayInZone(at: Date | string, timeZone = RELEASE_TIME_ZONE): string {
  return isoToZoned(typeof at === 'string' ? new Date(at) : at, timeZone).slice(0, 10);
}

/** Por que um instante cai num dia congelado; `null` quando pode subir. */
export function freezeReason(at: Date | string, rules: ReleaseFreeze | undefined): FreezeReason | null {
  if (!rules) return null;
  const local = isoToZoned(typeof at === 'string' ? new Date(at) : at);
  const day = local.slice(0, 10);
  // Primeiro o que tem nome e hora para acabar: é o que diz mais a quem lê.
  for (const period of rules.periods ?? []) {
    if (inPeriod(local, period)) return { kind: 'period', label: period.label, until: zonedToIso(period.end) ?? period.end };
  }
  for (const window of rules.windows ?? []) {
    const left = inWindow(local, window);
    if (left !== null) return { kind: 'window', label: window.label, until: zonedToIso(addLocal(local, left)) ?? '' };
  }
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

/**
 * O primeiro instante, a partir de `at`, em que produção não está congelada:
 * o que a tela oferece como "agendar para quando abrir". `null` quando tudo
 * fica congelado pelos próximos `withinDays` dias.
 */
export function nextUnfrozen(at: Date | string, rules: ReleaseFreeze | undefined, withinDays = 60): string | null {
  let when = typeof at === 'string' ? new Date(at) : at;
  const limit = when.getTime() + withinDays * 86_400_000;
  while (when.getTime() <= limit) {
    const reason = freezeReason(when, rules);
    if (!reason) return when.toISOString();
    // Um dia congelado acaba à meia-noite de Brasília; uma janela ou um período, na hora deles.
    const next = reason.kind === 'window' || reason.kind === 'period' ? reason.until : zonedToIso(`${addLocal(`${dayInZone(when)}T00:00`, 1440)}`);
    const nextAt = next ? new Date(next) : new Date(NaN);
    when = nextAt.getTime() > when.getTime() ? nextAt : new Date(when.getTime() + 60_000);
  }
  return null;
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
