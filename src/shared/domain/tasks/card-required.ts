import type { Snapshot } from '../snapshot';
import type { Task } from '../model';

/**
 * "Tarefa sempre no Azure": com o Azure DevOps ligado e podendo criar cards,
 * uma tarefa nasce como card no board (a pessoa confere tipo e lugar na árvore
 * e clica em "Criar"), e nunca fica só neste computador. Sem o Azure, a tarefa
 * fica no Maestro, porque não há para onde mandar.
 *
 * E excluir: a tarefa sai do Maestro; o card dela, quando a pessoa escolhe,
 * vai para a Lixeira do projeto no Azure. Só tirada do Maestro, o card fica lá
 * e a leitura dos cards não a traz de volta (`Settings.removedCards`).
 */

/** Se uma tarefa nova precisa nascer como card no Azure. */
export const cardRequired = (snapshot: Pick<Snapshot, 'features'>): boolean => snapshot.features.cardsCreate;

/** Uma tarefa em aberto que existe só no Maestro: ainda sem card, e sem criação dele em andamento. */
export const withoutCard = (task: Task): boolean => task.cardId === undefined && !task.cardCreation && task.stage !== 'done';

/** As tarefas em aberto que ainda não têm card, quando o Azure pode criá-lo. Vazio sem o Azure. */
export function tasksWithoutCard(snapshot: Pick<Snapshot, 'features' | 'tasks'>): Task[] {
  return cardRequired(snapshot) ? snapshot.tasks.filter(withoutCard) : [];
}

/** O texto que vira o rascunho do card de uma tarefa que só existe no Maestro. */
export function cardTextOf(task: Pick<Task, 'title' | 'summary' | 'acceptance' | 'requestedBy'>): string {
  const lines = [task.title.trim()];
  const summary = task.summary.trim();
  if (summary && summary !== lines[0]) lines.push(summary);
  const criteria = task.acceptance.map((line) => line.trim()).filter(Boolean);
  if (criteria.length > 0) lines.push(`Critérios: ${criteria.join('; ')}`);
  if (task.requestedBy?.trim()) lines.push(`Pedido por ${task.requestedBy.trim()}.`);
  return lines.join('\n');
}

/** O texto que vira o rascunho do card de um pedido anotado, com quem pediu quando se sabe. */
export function requestCardText(item: { text: string; from?: string }): string {
  const from = item.from?.trim();
  return from ? `${item.text.trim()}\nPedido por ${from}.` : item.text.trim();
}

/** O que excluir uma tarefa faz: `maestro` só a tira daqui; `azure` também manda o card para a Lixeira do Azure. */
export type DeleteTaskHow = 'maestro' | 'azure';

/**
 * Tira a tarefa do Maestro: ela, as pendências dela e o "fazendo agora" quando
 * era ela. Com o card ficando no Azure, ele é lembrado para não voltar.
 */
export function removeTask(snapshot: Snapshot, taskId: string, how: DeleteTaskHow): Snapshot {
  const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
  if (!task) return snapshot;
  const keepOut = how === 'maestro' && task.cardId !== undefined;
  const removed = snapshot.settings.removedCards ?? [];
  return {
    ...snapshot,
    tasks: snapshot.tasks.filter((candidate) => candidate.id !== taskId),
    pending: snapshot.pending.filter((item) => item.taskId !== taskId),
    ...(snapshot.focus?.taskId === taskId ? { focus: undefined } : {}),
    ...(keepOut && !removed.includes(task.cardId!) ? { settings: { ...snapshot.settings, removedCards: [task.cardId!, ...removed].slice(0, 500) } } : {}),
  };
}

/** Um card ligado de novo a uma tarefa, à mão, deixa de estar entre os tirados. */
export function cardBack(snapshot: Snapshot, cardId: number): Snapshot {
  const removed = snapshot.settings.removedCards ?? [];
  if (!removed.includes(cardId)) return snapshot;
  return { ...snapshot, settings: { ...snapshot.settings, removedCards: removed.filter((id) => id !== cardId) } };
}
