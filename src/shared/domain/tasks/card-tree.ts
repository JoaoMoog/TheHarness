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
  // Um card da pessoa que só agrupa outros dela não é uma tarefa a mais na frente.
  for (const task of workTasks(tasks)) {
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

/** Uma linha da lista em árvore de "Minhas tarefas". */
export interface TreeRow<T extends Task> {
  key: string;
  /** Quantos níveis para dentro ela aparece: 0 é a raiz. */
  depth: number;
  /** A tarefa da pessoa nesta linha; ausente num card de cima que não é dela (só agrupa). */
  task?: T;
  /** O card desta linha quando ele não é uma tarefa da pessoa: a Iniciativa, o Épico, a Feature. */
  card?: CardAncestor;
  /** Os níveis escondidos logo acima desta linha, por não acrescentarem nada (um Épico com uma Feature só). */
  skipped: CardAncestor[];
  /** Quantas tarefas da pessoa, ainda para fazer, estão dentro dela, em qualquer nível. */
  inside: number;
}

interface TreeNode<T extends Task> {
  key: string;
  task?: T;
  card?: CardAncestor;
  children: TreeNode<T>[];
}

/**
 * As tarefas abertas como uma árvore enxuta: a Iniciativa (ou o card mais alto)
 * uma vez só, como cabeçalho, e as tarefas da pessoa dentro dela. Um nível do
 * meio que não é da pessoa e não se divide (um Épico com uma Feature só)
 * some, para a lista não repetir a árvore inteira em cada tarefa.
 *
 * Os filhos vêm antes do que dá para fechar: o que é para fazer agora são as
 * pontas, e cada grupo vem na ordem da tarefa mais urgente dentro dele.
 * `fits` filtra as pontas (rápidas, demoradas); um card da pessoa que agrupa
 * outros aparece enquanto houver alguma ponta dentro dele.
 */
export function taskTree<T extends Task>(tasks: readonly T[], fits: (task: T) => boolean = () => true): TreeRow<T>[] {
  const open = tasks.filter((task) => task.stage !== 'done');
  const containers = containerCardIds(open);
  const isContainer = (task: T): boolean => task.cardId !== undefined && containers.has(task.cardId);
  const leaves = open.filter((task) => !isContainer(task) && fits(task));
  const byCard = new Map(open.flatMap((task) => (task.cardId === undefined ? [] : [[task.cardId, task] as const])));

  const roots: TreeNode<T>[] = [];
  const nodes = new Map<string, TreeNode<T>>();
  const place = (key: string, parent: TreeNode<T> | undefined, fill: Omit<TreeNode<T>, 'key' | 'children'>): TreeNode<T> => {
    let node = nodes.get(key);
    if (!node) {
      node = { key, children: [], ...fill };
      nodes.set(key, node);
      (parent ? parent.children : roots).push(node);
    }
    return node;
  };
  for (const leaf of leaves) {
    let parent: TreeNode<T> | undefined;
    for (const ancestor of pathOf(leaf)) {
      const mine = byCard.get(ancestor.id);
      parent = place(`c${ancestor.id}`, parent, mine ? { task: mine } : { card: ancestor });
    }
    place(leaf.cardId === undefined ? `t${leaf.id}` : `c${leaf.cardId}`, parent, { task: leaf });
  }

  const due = (task: T): string => task.dueOn ?? '9999';
  const rank = (task: T): string => `${task.priority}${due(task)}`;
  const best = new Map<TreeNode<T>, string>();
  const count = new Map<TreeNode<T>, number>();
  const measure = (node: TreeNode<T>): void => {
    node.children.forEach(measure);
    if (node.children.length === 0) {
      best.set(node, node.task ? rank(node.task) : '9');
      count.set(node, 1);
      return;
    }
    node.children.sort((a, b) => best.get(a)!.localeCompare(best.get(b)!));
    best.set(node, best.get(node.children[0]!)!);
    count.set(node, node.children.reduce((sum, child) => sum + count.get(child)!, 0));
  };
  roots.forEach(measure);
  roots.sort((a, b) => best.get(a)!.localeCompare(best.get(b)!));

  const rows: TreeRow<T>[] = [];
  const emit = (node: TreeNode<T>, depth: number, skipped: CardAncestor[]): void => {
    const shown = depth === 0 || node.task !== undefined || node.children.length !== 1;
    if (!shown) {
      emit(node.children[0]!, depth, [...skipped, node.card!]);
      return;
    }
    rows.push({
      key: node.key,
      depth,
      ...(node.task ? { task: node.task } : {}),
      ...(node.card ? { card: node.card } : {}),
      skipped,
      inside: node.children.length === 0 ? 0 : count.get(node)!,
    });
    for (const child of node.children) emit(child, depth + 1, []);
  };
  for (const root of roots) emit(root, 0, []);
  return rows;
}

/** As pontas da árvore, na ordem em que aparecem: o que dá para fazer agora, sem esperar ninguém. */
export const leavesOf = <T extends Task>(rows: readonly TreeRow<T>[]): T[] => rows.flatMap((row) => (row.task && row.inside === 0 ? [row.task] : []));

/** As linhas que têm algo dentro: as que dá para recolher e expandir. */
export const groupKeys = <T extends Task>(rows: readonly TreeRow<T>[]): string[] => rows.flatMap((row) => (row.inside > 0 ? [row.key] : []));

/**
 * As linhas que aparecem com alguns grupos recolhidos: tudo o que está dentro
 * de uma linha recolhida some (em qualquer nível), e a linha em si continua lá.
 * Uma chave que não existe mais na árvore não esconde nada.
 */
export function visibleRows<T extends Task>(rows: readonly TreeRow<T>[], collapsed: ReadonlySet<string>): TreeRow<T>[] {
  const shown: TreeRow<T>[] = [];
  let hiddenBelow: number | undefined;
  for (const row of rows) {
    if (hiddenBelow !== undefined) {
      if (row.depth > hiddenBelow) continue;
      hiddenBelow = undefined;
    }
    shown.push(row);
    if (row.inside > 0 && collapsed.has(row.key)) hiddenBelow = row.depth;
  }
  return shown;
}
