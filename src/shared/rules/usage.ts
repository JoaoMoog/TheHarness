import type { AiUsage } from '../domain';

/**
 * What Automático spends. On top of the limit each run has, it has a limit
 * per day (COPILOT_LIMITE_DIA), counted on this computer's calendar. What the
 * person asks for with a click does not count against it.
 */

/** The day credits are counted in ("2026-11-25"), on this computer's calendar. */
export const dayOf = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** Credits Automático spent today. What it spent on an earlier day no longer counts. */
export function automaticUsedToday(usage: AiUsage, now: Date): number {
  return usage.automatic?.day === dayOf(now) ? usage.automatic.used : 0;
}

/** Counts what an automatic step spent today. The month's total is counted where the credits are reported. */
export function withAutomaticCredits(usage: AiUsage, credits: number, now: Date): AiUsage {
  const spent = Math.ceil(Math.max(0, Number.isFinite(credits) ? credits : 0));
  return { ...usage, automatic: { day: dayOf(now), used: automaticUsedToday(usage, now) + spent } };
}
