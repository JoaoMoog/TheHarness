import { describe, expect, it } from 'vitest';
import type { AiUsage } from '@shared/domain';
import { automaticUsedToday, dayOf, withAutomaticCredits } from '@shared/rules/usage';

const MORNING = new Date(2026, 10, 25, 9, 30);
const LATE = new Date(2026, 10, 25, 23, 59);
const NEXT_DAY = new Date(2026, 10, 26, 0, 1);

describe('what Automático spends in a day', () => {
  it('counts the day on this computer\'s calendar', () => {
    expect(dayOf(MORNING)).toBe('2026-11-25');
    expect(dayOf(new Date(2026, 0, 3, 0, 0))).toBe('2026-01-03');
  });

  it('adds up during the day, rounding each step up, and starts again from zero the next day', () => {
    let usage: AiUsage = { used: 300, allowance: 1900 };
    expect(automaticUsedToday(usage, MORNING)).toBe(0);

    usage = withAutomaticCredits(usage, 12.2, MORNING);
    usage = withAutomaticCredits(usage, 30, LATE);
    expect(automaticUsedToday(usage, LATE)).toBe(43);
    // The month is counted where the credits are reported; this only counts the day.
    expect(usage.used).toBe(300);

    expect(automaticUsedToday(usage, NEXT_DAY)).toBe(0);
    usage = withAutomaticCredits(usage, 5, NEXT_DAY);
    expect(usage.automatic).toEqual({ day: '2026-11-26', used: 5 });
  });

  it('never counts less than nothing', () => {
    const usage = withAutomaticCredits({ used: 0, allowance: 0 }, Number.NaN, MORNING);
    expect(usage.automatic).toEqual({ day: '2026-11-25', used: 0 });
    expect(withAutomaticCredits(usage, -4, MORNING).automatic).toEqual({ day: '2026-11-25', used: 0 });
  });
});
