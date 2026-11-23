import type { Task } from '../domain';

/** Most urgent first: by priority, then by the nearest due date, then oldest card. */
export function byUrgency(a: Task, b: Task): number {
  const NO_DATE = '9999-12-31';
  const NO_CARD = Number.MAX_SAFE_INTEGER;
  return (
    a.priority - b.priority ||
    (a.dueOn ?? NO_DATE).localeCompare(b.dueOn ?? NO_DATE) ||
    (a.cardId ?? NO_CARD) - (b.cardId ?? NO_CARD) ||
    a.id.localeCompare(b.id)
  );
}
