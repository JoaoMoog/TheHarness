import { describe, expect, it } from 'vitest';
import { duration } from '@shared/format/duration';
import { minutesBetween, minutesOnDay, timeSpent, wholeSteps, withStretch, workedToday } from '@shared/rules/time-spent';

/** Wednesday, 25 November 2026, 15:00, local time. */
const NOW = new Date(2026, 10, 25, 15, 0);
const at = (day: number, hour: number, minute = 0): string => new Date(2026, 10, day, hour, minute).toISOString();

describe('time spent on a task', () => {
  it('counts minutes, and nothing when the end comes first', () => {
    expect(minutesBetween(at(25, 9), at(25, 10, 30))).toBe(90);
    expect(minutesBetween(at(25, 10), at(25, 9))).toBe(0);
    expect(minutesBetween('nonsense', at(25, 9))).toBe(0);
  });

  it('cuts a stretch across midnight between the two days', () => {
    const stretches = [{ start: at(24, 23, 30), end: at(25, 0, 45) }];
    expect(minutesOnDay(stretches, new Date(2026, 10, 24, 12))).toBe(30);
    expect(minutesOnDay(stretches, NOW)).toBe(45);
  });

  it('adds the stretch under way when the task is the one the person is on', () => {
    const task = { id: 't-1', time: { stretches: [{ start: at(24, 14), end: at(24, 16) }, { start: at(25, 9), end: at(25, 10) }], earlier: 30 } };
    expect(timeSpent(task, undefined, NOW)).toEqual({ today: 60, total: 210 });
    const focus = { taskId: 't-1', since: at(25, 14, 20), seenAt: at(25, 14, 55), how: 'click' as const };
    expect(timeSpent(task, focus, NOW)).toEqual({ today: 100, total: 250 });
    // Someone else's task under way adds nothing here.
    expect(timeSpent(task, { ...focus, taskId: 't-2' }, NOW).today).toBe(60);
  });

  it('says how long the person worked today, and on how many tasks', () => {
    const tasks = [
      { id: 't-1', time: { stretches: [{ start: at(25, 9), end: at(25, 10) }], earlier: 0 } },
      { id: 't-2', time: { stretches: [{ start: at(24, 9), end: at(24, 18) }], earlier: 0 } },
      { id: 't-3' },
    ];
    const focus = { taskId: 't-3', since: at(25, 14, 30), seenAt: at(25, 14, 30), how: 'branch' as const };
    expect(workedToday(tasks, focus, NOW)).toEqual({ minutes: 90, tasks: 2 });
  });

  it('keeps stretches one by one for weeks, and older ones only in the total', () => {
    const old = { start: at(1, 9), end: at(1, 11) };
    const kept = withStretch({ stretches: [{ start: '2026-08-01T12:00:00.000Z', end: '2026-08-01T13:00:00.000Z' }, old], earlier: 15 }, { start: at(25, 9), end: at(25, 9, 30) }, NOW);
    expect(kept.stretches).toEqual([old, { start: at(25, 9), end: at(25, 9, 30) }]);
    expect(kept.earlier).toBe(75);
    expect(withStretch(undefined, { start: at(25, 9), end: at(25, 10) }, NOW)).toEqual({ stretches: [{ start: at(25, 9), end: at(25, 10) }], earlier: 0 });
  });

  it('sends hours to the card only in whole steps of 15 minutes', () => {
    expect(wholeSteps(14.9)).toBe(0);
    expect(wholeSteps(15)).toBe(15);
    expect(wholeSteps(44.99)).toBe(30);
    expect(wholeSteps(61, 30)).toBe(60);
  });

  it('says it the way people do', () => {
    expect(duration(0.4)).toBe('menos de 1 min');
    expect(duration(40)).toBe('40 min');
    expect(duration(60)).toBe('1 h');
    expect(duration(65.9)).toBe('1 h 05');
    expect(duration(130)).toBe('2 h 10');
  });
});
