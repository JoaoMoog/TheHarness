import type { CardAncestor, Task } from '../model';

/**
 * A árvore dos cards do Azure (Iniciativa → Épico → Feature → História →
 * Tarefa) vista de onde a pessoa trabalha. O quadro mostra o card em que ela
 * atua; o que fica acima dele vira a trilha do cartão e o filtro de frentes,
 * em vez de aparecer como mais um cartão.
 */

/** O caminho acima do card de uma tarefa, da raiz até o pai. */
export const pathOf = (task: Pick<Task, 'card'>): readonly CardAncestor[] => task.card?.path ?? [];

/**
 * Os cards da pessoa que estão acima de outro card dela que ainda não acabou:
 * uma Iniciativa ou Feature atribuída a ela, com o trabalho de verdade em
 * histórias lá dentro. Esses não viram cartão; aparecem na trilha dos filhos.
 */
export function containerCardIds(tasks: readonly Task[]): Set<number> {
  const above = new Set<number>();
  for (const task of tasks) {
    if (task.stage === 'done') continue;
    for (const ancestor of pathOf(task)) above.add(ancestor.id);
  }
  const mine = new Set(tasks.flatMap((task) => (task.cardId === undefined ? [] : [task.cardId])));
  return new Set([...above].filter((id) => mine.has(id)));
}

/** As tarefas que viram cartão: todas, menos as que só servem de frente para outras. */
export function workTasks<T extends Task>(tasks: readonly T[]): T[] {
  const containers = containerCardIds(tasks);
  return tasks.filter((task) => task.cardId === undefined || !containers.has(task.cardId));
}

/** Uma frente de trabalho: o card logo acima das tarefas (normalmente a Feature), com o caminho até a raiz. */
export interface Front {
  /** O card da frente: o último do caminho. */
  card: CardAncestor;
  /** Da raiz até a frente, inclusive. */
  path: CardAncestor[];
  /** Quantas tarefas abertas da pessoa estão nela, em qualquer nível abaixo. */
  count: number;
}

/**
 * As frentes das tarefas abertas: agrupadas pelo pai direto, na ordem da árvore
 * (as da mesma Iniciativa juntas), cada uma com quantas tarefas tem.
 */
export function frontsOf(tasks: readonly Task[]): Front[] {
  const fronts = new Map<number, Front>();
  for (const task of tasks) {
    if (task.stage === 'done') continue;
    const path = pathOf(task);
    const card = path.at(-1);
    if (!card) continue;
    const front = fronts.get(card.id) ?? { card, path: [...path], count: 0 };
    front.count += 1;
    fronts.set(card.id, front);
  }
  const key = (front: Front): string => front.path.map((each) => each.title.toLocaleLowerCase('pt-BR')).join('\u0000');
  return [...fronts.values()].sort((a, b) => key(a).localeCompare(key(b), 'pt-BR'));
}

/** Se a tarefa está dentro de um card: ele é um dos que estão acima dela, em qualquer nível. */
export function isUnder(task: Pick<Task, 'card'>, cardId: number): boolean {
  return pathOf(task).some((ancestor) => ancestor.id === cardId);
}

/** O nível de um tipo de card, para a trilha dar um nome curto e uma cor a cada um. */
export type CardLevel = 'initiative' | 'epic' | 'feature' | 'story' | 'task' | 'bug' | 'other';

/** Pelo nome do tipo, em inglês (processos padrão do Azure) ou português (processos da própria empresa). */
export function levelOf(type: string): CardLevel {
  const name = type.trim().toLowerCase();
  if (/initiative|iniciativa|theme|tema|objetivo|objective/.test(name)) return 'initiative';
  if (/epic|épico|epico/.test(name)) return 'epic';
  if (/feature|funcionalidade|recurso/.test(name)) return 'feature';
  if (/bug|defeito|incidente/.test(name)) return 'bug';
  if (/task|tarefa/.test(name)) return 'task';
  if (/story|história|historia|backlog item|requirement|requisito|issue/.test(name)) return 'story';
  return 'other';
}
