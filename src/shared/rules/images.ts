import type { Snapshot } from '../api';

/**
 * The prints something still refers to: a request in the inbox, a follow-up,
 * or the request a task came from. Every other print can be deleted.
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
