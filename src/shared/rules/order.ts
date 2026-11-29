import type { Task } from '../domain';

/** A mais urgente primeiro: pela prioridade, depois pelo prazo mais próximo, depois pelo card mais antigo. */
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
