import type { Snapshot } from '../snapshot';

/**
 * Os prints a que algo ainda se refere: um pedido na Caixa de entrada, uma
 * pendência, ou o pedido de onde uma tarefa veio. Qualquer outro print pode
 * ser apagado.
 */
export function imagesInUse(snapshot: Pick<Snapshot, 'inbox' | 'pending' | 'tasks'>): Set<string> {
  const used = new Set<string>();
  const keep = (images: ReadonlyArray<{ src: string }> | undefined): void => {
    for (const image of images ?? []) used.add(image.src);
  };
  for (const item of snapshot.inbox) keep(item.images);
  for (const item of snapshot.pending) keep(item.images);
  for (const task of snapshot.tasks) keep(task.origin?.request.images);
  return used;
}
