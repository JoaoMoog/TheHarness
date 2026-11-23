import type { Task } from '../domain';

/** Most urgent first: by priority, then by the nearest due date, then oldest card. */
export function byUrgency(a: Task, b: Task): number {
  const NO_DATE = '9999-12-31';
  return a.priority - b.priority || (a.dueOn ?? NO_DATE).localeCompare(b.dueOn ?? NO_DATE) || a.cardId - b.cardId;
}
