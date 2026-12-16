import type { Snapshot } from '../../domain/snapshot';
import type { Task } from '../../domain/model';

/**
 * O exemplo "board" (`?cenario=board`, 0.71.0): o board desatualizado de
 * todo dia, para o "Reorganizar" ter o que perguntar. Um bug já em produção
 * com o card em andamento, uma história parada há três semanas, uma começada
 * com o card ainda em "New" e uma solta na árvore, com pouca descrição.
 */
export function withSampleMessyBoard(snapshot: Snapshot, now: Date): Snapshot {
  const daysAgo = (days: number): string => new Date(now.getTime() - days * 86_400_000).toISOString();
  let tasks = snapshot.tasks;
  const set = (id: string, patch: (task: Task) => Task): void => {
    tasks = tasks.map((task) => (task.id === id ? patch(task) : task));
  };
  // O bug subiu há quatro dias e ninguém fechou o card.
  set('t-4540', (task) => ({ ...task, promotions: { ...task.promotions, prod: { ...task.promotions.prod, status: 'live', updatedAt: daysAgo(4) } }, lastActivityAt: daysAgo(4) }));
  // A segunda via está parada há três semanas.
  set('t-4498', (task) => ({ ...task, lastActivityAt: daysAgo(22) }));
  // O aviso de pagamento recusado já começou, e o card continua em "New".
  set('t-4533', (task) => ({ ...task, stage: 'doing', lastActivityAt: daysAgo(1) }));
  // O filtro por centro de custo ficou solto no board, com uma linha só.
  set('t-5133', (task) => ({ ...task, summary: 'Filtro por centro de custo.', acceptance: [], card: task.card ? { ...task.card, path: [] } : task.card }));
  return { ...snapshot, tasks };
}
