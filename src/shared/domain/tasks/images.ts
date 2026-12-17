import type { Snapshot } from '../snapshot';

/**
 * Os prints a que algo ainda se refere: um pedido na Caixa de entrada, uma
 * pendência, ou o pedido de onde uma tarefa veio. Qualquer outro print pode
 * ser apagado.
 */
export function imagesInUse(snapshot: Pick<Snapshot, 'inbox' | 'pending' | 'tasks'> & Partial<Pick<Snapshot, 'chatRequests'>>): Set<string> {
  const used = new Set<string>();
  const keep = (images: ReadonlyArray<{ src?: string }> | undefined): void => {
    for (const image of images ?? []) if (image.src) used.add(image.src);
  };
  // Os anexos (17/12) moram na mesma pasta e vivem pela mesma regra.
  for (const item of snapshot.inbox) {
    keep(item.images);
    keep(item.files);
  }
  for (const item of snapshot.pending) {
    keep(item.images);
    keep(item.files);
  }
  for (const task of snapshot.tasks) {
    keep(task.origin?.request.images);
    keep(task.origin?.request.files);
  }
  // Os rascunhos prontos que esperam em "Para aprovar" levam os prints do pedido.
  for (const request of snapshot.chatRequests ?? [])
    if (request.kind === 'card-draft' && request.status === 'waiting') {
      keep(request.draft.images);
      keep(request.draft.files);
    }
  return used;
}
