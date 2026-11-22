/** Date helpers. Every function takes its dates as arguments: no hidden clock. */

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** Calendar days from `earlier` to `later`; negative when `later` comes first. */
export function calendarDaysBetween(earlier: Date, later: Date): number {
  const ms = startOfDay(later).getTime() - startOfDay(earlier).getTime();
  return Math.round(ms / 86_400_000);
}

export function isSameDay(a: Date, b: Date): boolean {
  return calendarDaysBetween(a, b) === 0;
}

/** Parses a date-only value (`2026-11-27`) as a local day, not as UTC midnight. */
export function parseLocalDate(value: string): Date {
  const [year = NaN, month = NaN, day = NaN] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function toLocalDateString(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}
