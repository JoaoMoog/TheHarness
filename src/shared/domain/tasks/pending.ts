import type { Snapshot } from '../snapshot';
import type { PendingItem, Task } from '../model';

/**
 * Pendências: o que ainda está aberto, em que ordem mostrar, e quais tarefas
 * oferecer quando chega algo novo.
 */

const newestFirst = (a: PendingItem, b: PendingItem): number => b.createdAt.localeCompare(a.createdAt);

/**
 * Tudo o que ainda falta fazer nas tarefas mostradas, o mais novo primeiro. Uma
 * pendência de uma tarefa terminada não pede mais nada.
 */
export function openPending(snapshot: Pick<Snapshot, 'pending' | 'tasks'>, systemId: string | null): PendingItem[] {
  const tasks = new Map(snapshot.tasks.map((task) => [task.id, task]));
  return snapshot.pending
    .filter((item) => {
      const task = tasks.get(item.taskId);
      return item.doneAt === undefined && task !== undefined && task.stage !== 'done' && (systemId === null || task.systemId === systemId);
    })
    .sort(newestFirst);
}

/** As pendências de uma tarefa: primeiro as abertas, depois as já feitas, as mais recentes primeiro. */
export function pendingOf(snapshot: Pick<Snapshot, 'pending'>, taskId: string): PendingItem[] {
  const mine = snapshot.pending.filter((item) => item.taskId === taskId);
  const open = mine.filter((item) => item.doneAt === undefined).sort(newestFirst);
  const done = mine
    .filter((item) => item.doneAt !== undefined)
    .sort((a, b) => (b.doneAt ?? '').localeCompare(a.doneAt ?? ''));
  return [...open, ...done];
}

export function openPendingCount(snapshot: Pick<Snapshot, 'pending'>, taskId: string): number {
  return snapshot.pending.filter((item) => item.taskId === taskId && item.doneAt === undefined).length;
}

const sameName = (a: string | undefined, b: string | undefined): boolean =>
  a !== undefined && b !== undefined && a.trim().toLocaleLowerCase('pt-BR') === b.trim().toLocaleLowerCase('pt-BR');

/**
 * As tarefas que vale oferecer quando uma mensagem acabou de ser pega: as que
 * estão em mãos, primeiro as que a mesma pessoa pediu, depois as mexidas mais
 * recentemente.
 */
export function tasksToOffer(snapshot: Pick<Snapshot, 'tasks'>, from: string | undefined, limit = 4): Task[] {
  return snapshot.tasks
    .filter((task) => task.stage === 'doing' || task.stage === 'homologation' || task.stage === 'ready')
    .sort(
      (a, b) =>
        Number(sameName(b.requestedBy, from)) - Number(sameName(a.requestedBy, from)) ||
        b.lastActivityAt.localeCompare(a.lastActivityAt),
    )
    .slice(0, limit);
}
