import type { Snapshot } from '../api';
import type { PendingItem, Task } from '../domain';

/**
 * Follow-ups ("pendências"): what is still open, in which order to show it,
 * and which tasks to offer when something new arrives.
 */

const newestFirst = (a: PendingItem, b: PendingItem): number => b.createdAt.localeCompare(a.createdAt);

/**
 * Everything still to do across the tasks being shown, newest first. A
 * follow-up of a finished task no longer asks for anything.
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

/** One task's follow-ups: what is open first, then what was ticked off, latest first. */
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
 * The tasks worth offering when a message was just picked: the ones in hand,
 * with those the same person asked for first, then the most recently touched.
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
