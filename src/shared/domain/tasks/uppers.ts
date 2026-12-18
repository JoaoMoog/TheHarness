import { levelOf } from './card-tree';

/**
 * Filtrar e agrupar por Iniciativa e por Épico (18/12, pedido do João: "deve
 * ter como também filtrar por iniciativa, filtrar por épico, conseguir agrupar
 * também"). Vale para as tarefas da pessoa e para "Todo o board": cada coisa
 * tem o caminho dela até a raiz (Iniciativa › Épico › Feature), e é por ele
 * que o filtro escolhe e o agrupamento junta.
 */

/** Um card de cima, como o caminho guarda. */
export interface Upper {
  id: number;
  type: string;
  title: string;
}

/** Um card de cima que dá para escolher no filtro, com o pai (o Épico aponta para a Iniciativa). */
export interface UpperChoice extends Upper {
  parentId?: number;
  closed?: boolean;
}

export type UpperLevel = 'initiative' | 'epic';
export type GroupBy = 'none' | UpperLevel;
export const GROUP_BYS: readonly GroupBy[] = ['none', 'initiative', 'epic'];

/** O card do nível pedido no caminho (o mais perto da raiz, se houver dois). */
export function upperOf(path: readonly Upper[], level: UpperLevel): Upper | undefined {
  return path.find((each) => levelOf(each.type) === level);
}

/**
 * As Iniciativas e os Épicos para o filtro: os do board e os que aparecem nos
 * caminhos, sem repetir. Os abertos primeiro, depois por nome.
 */
export function upperChoices(cards: readonly UpperChoice[], paths: ReadonlyArray<readonly Upper[]>): { initiatives: UpperChoice[]; epics: UpperChoice[] } {
  const found = new Map<number, UpperChoice>();
  for (const card of cards) if (!found.has(card.id)) found.set(card.id, card);
  for (const path of paths) {
    path.forEach((each, index) => {
      if (found.has(each.id)) return;
      const parent = index > 0 ? path[index - 1] : undefined;
      found.set(each.id, { id: each.id, type: each.type, title: each.title, ...(parent ? { parentId: parent.id } : {}) });
    });
  }
  const order = (a: UpperChoice, b: UpperChoice): number => Number(!!a.closed) - Number(!!b.closed) || a.title.localeCompare(b.title, 'pt-BR');
  const all = [...found.values()];
  return {
    initiatives: all.filter((each) => levelOf(each.type) === 'initiative').sort(order),
    epics: all.filter((each) => levelOf(each.type) === 'epic').sort(order),
  };
}

/** Se o caminho (com o próprio card no fim) passa por um dos escolhidos. Nada escolhido: tudo passa. */
export function underUppers(path: readonly Pick<Upper, 'id'>[], ids: readonly number[]): boolean {
  return ids.length === 0 || path.some((each) => ids.includes(each.id));
}

/**
 * Os cards de cima do board que ficam com o filtro: os escolhidos, o que está
 * dentro deles (em qualquer nível) e o que está acima deles (para a árvore
 * não perder o caminho).
 */
export function keepUnder<T extends { id: number; parentId?: number }>(cards: readonly T[], ids: readonly number[]): T[] {
  if (ids.length === 0) return [...cards];
  const byId = new Map(cards.map((card) => [card.id, card] as const));
  const chainOf = (card: T): number[] => {
    const chain: number[] = [];
    for (let at: T | undefined = card; at && !chain.includes(at.id); at = at.parentId === undefined ? undefined : byId.get(at.parentId)) chain.push(at.id);
    return chain;
  };
  const above = new Set<number>();
  for (const id of ids) {
    const card = byId.get(id);
    if (card) for (const each of chainOf(card)) above.add(each);
  }
  return cards.filter((card) => above.has(card.id) || chainOf(card).some((each) => ids.includes(each)));
}

/** Um grupo da lista: o card de cima (ou nenhum, "Sem Iniciativa") e o que está nele. */
export interface Group<T> {
  key: string;
  upper?: Upper;
  items: T[];
}

/** Junta a lista pelo nível pedido, na ordem em que cada grupo aparece; o grupo sem ninguém em cima fica por último. */
export function groupBy<T>(items: readonly T[], pathOf: (item: T) => readonly Upper[], by: GroupBy): Group<T>[] {
  if (by === 'none') return [{ key: 'all', items: [...items] }];
  const groups = new Map<string, Group<T>>();
  for (const item of items) {
    const upper = upperOf(pathOf(item), by);
    const key = upper ? `u${upper.id}` : 'none';
    const group = groups.get(key) ?? { key, ...(upper ? { upper } : {}), items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  const list = [...groups.values()];
  return [...list.filter((group) => group.upper), ...list.filter((group) => !group.upper)];
}
