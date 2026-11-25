import type { Focus, Task, TaskTime, WorkStretch } from '../domain';
import { startOfDay } from './time';

/**
 * The time spent on tasks, counted from their stretches of work. Every
 * function takes the time as an argument: no hidden clock.
 */

const MINUTE = 60_000;

/** How long stretches are kept one by one. Older ones only add to the total. */
export const KEEP_STRETCHES_DAYS = 60;

/** The smallest piece of time written on a card. */
export const HOURS_STEP_MINUTES = 15;

/** Minutes from `start` to `end`; nothing when `end` comes first. */
export function minutesBetween(start: string | Date, end: string | Date): number {
  const ms = new Date(end).getTime() - new Date(start).getTime();
  return Number.isFinite(ms) && ms > 0 ? ms / MINUTE : 0;
}

/** The task's stretches, with the one under way ending at `now` when the task is the one the person is on. */
export function stretchesOf(task: Pick<Task, 'id' | 'time'>, focus: Focus | undefined, now: Date): WorkStretch[] {
  const closed = task.time?.stretches ?? [];
  return focus?.taskId === task.id ? [...closed, { start: focus.since, end: now.toISOString() }] : closed;
}

/** Minutes worked on the local day of `day`. A stretch across midnight counts on each side. */
export function minutesOnDay(stretches: readonly WorkStretch[], day: Date): number {
  const from = startOfDay(day);
  const to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 1);
  return stretches.reduce((total, stretch) => {
    const start = Math.max(new Date(stretch.start).getTime(), from.getTime());
    const end = Math.min(new Date(stretch.end).getTime(), to.getTime());
    return total + (end > start ? (end - start) / MINUTE : 0);
  }, 0);
}

export interface TimeSpent {
  /** Minutes today, local day. */
  today: number;
  /** Minutes since the task began. */
  total: number;
}

export function timeSpent(task: Pick<Task, 'id' | 'time'>, focus: Focus | undefined, now: Date): TimeSpent {
  const stretches = stretchesOf(task, focus, now);
  const kept = stretches.reduce((sum, stretch) => sum + minutesBetween(stretch.start, stretch.end), 0);
  return { today: minutesOnDay(stretches, now), total: kept + (task.time?.earlier ?? 0) };
}

/** Today, over every task: how long the person worked, and on how many tasks. */
export function workedToday(tasks: readonly Pick<Task, 'id' | 'time'>[], focus: Focus | undefined, now: Date): { minutes: number; tasks: number } {
  let minutes = 0;
  let count = 0;
  for (const task of tasks) {
    const today = minutesOnDay(stretchesOf(task, focus, now), now);
    if (today >= 1) {
      minutes += today;
      count += 1;
    }
  }
  return { minutes, tasks: count };
}

/** A stretch added to the task's time. What is older than the kept weeks only adds to `earlier`. */
export function withStretch(time: TaskTime | undefined, stretch: WorkStretch, now: Date): TaskTime {
  const oldest = new Date(now.getTime() - KEEP_STRETCHES_DAYS * 86_400_000).toISOString();
  const all = [...(time?.stretches ?? []), stretch];
  const kept = all.filter((each) => each.end >= oldest);
  const dropped = all.filter((each) => each.end < oldest);
  const earlier = (time?.earlier ?? 0) + dropped.reduce((sum, each) => sum + minutesBetween(each.start, each.end), 0);
  return { stretches: kept, earlier };
}

/** The minutes that can go to a card now: whole steps only; the rest waits for the next one. */
export function wholeSteps(minutes: number, step: number = HOURS_STEP_MINUTES): number {
  return step > 0 ? Math.floor(minutes / step + 1e-9) * step : 0;
}
