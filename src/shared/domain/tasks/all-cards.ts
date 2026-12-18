import type { CardCategory } from './model';
import type { CardState } from './cards';
import { matches } from '../../kernel/page';

/**
 * "Todo o board" (18/12, pedido do João por voz): na tela Tarefas, todos os
 * cards dos boards da pessoa, não só os dela, para ter "controle máximo":
 * filtrar por vários estados de uma vez (os mesmos do Azure), por pessoa, por
 * ano, os que estão sem responsável, e pôr um responsável neles. A leitura é
 * feita no Azure pela consulta (WIQL); pôr responsável é uma escrita e só sai
 * depois do "Confirmar" da pessoa.
 */

/** A chave de "Sem responsável" no filtro de pessoas. */
export const NOBODY = '';

/** Uma pessoa do board: como o Azure mostra o nome e o login (e-mail) que o Azure aceita no "Assigned To". */
export interface CardPerson {
  name: string;
  key: string;
}

export interface AllCardsQuery {
  /** Os estados como o Azure chama ("Active", "Em andamento"); vazio: todos. */
  states: string[];
  /** Os logins das pessoas; `NOBODY` é "Sem responsável". Vazio: todas. */
  people: string[];
  /** O ano em que o card foi criado; null: qualquer ano. */
  year: number | null;
  /** Os tipos ("Bug", "User Story"); vazio: todos. */
  types: string[];
}

export interface AllCard {
  id: number;
  project: string;
  type: string;
  title: string;
  state: string;
  category: CardCategory;
  url: string;
  /** ISO: quando o card foi criado (é por ele que o filtro de ano escolhe). */
  createdAt: string;
  changedAt: string;
  assignedTo?: string;
  /** O login de quem tem o card: é ele que o filtro de pessoa usa. */
  assignedToKey?: string;
  area?: string;
  /** O card de cima (a Feature, o Épico), quando tem. */
  parent?: { id: number; type: string; title: string };
  /** Da raiz até o pai (Iniciativa › Épico › Feature): para filtrar e agrupar por Iniciativa e Épico. */
  path?: Array<{ id: number; type: string; title: string }>;
}

export interface AllCardsAnswer {
  at: string;
  cards: AllCard[];
  /** O Azure tinha mais do que o limite: só os mais recentes vieram. */
  truncated: boolean;
}

/** O que os filtros oferecem: os estados e tipos dos processos dos projetos e as pessoas dos boards. */
export interface AllCardsFacets {
  states: CardState[];
  types: string[];
  people: CardPerson[];
}

/** O resultado de pôr responsável num card. */
export type AssignResult = { id: number; ok: true } | { id: number; ok: false; why: 'changed' | 'refused' | 'offline' | 'failed'; said?: string };

/** Quantos cards uma consulta traz no máximo (os mais recentes primeiro). */
export const ALL_CARDS_MAX = 500;
/** Quantos anos para trás o filtro de ano oferece. */
export const BOARD_YEARS = 6;

/** Fechados e removidos ficam de fora até a pessoa pedir por eles. */
export const DONE_CATEGORIES: ReadonlySet<CardCategory> = new Set(['completed', 'removed']);

const CATEGORY_ORDER: Record<CardCategory, number> = { proposed: 0, 'in-progress': 1, resolved: 2, completed: 3, removed: 4 };

/**
 * Os estados de todos os tipos, sem repetir, na ordem do caminho: novos, em
 * andamento, resolvidos, fechados, removidos. Dentro de cada um, na ordem em
 * que o Azure os deu.
 */
export function orderStates(states: readonly CardState[]): CardState[] {
  const seen = new Map<string, CardState & { at: number }>();
  states.forEach((state, at) => {
    const key = state.name.trim().toLowerCase();
    if (key && !seen.has(key)) seen.set(key, { ...state, at });
  });
  return [...seen.values()].sort((a, b) => CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category] || a.at - b.at).map(({ at: _at, ...state }) => state);
}

/** Os estados que vêm marcados de início: tudo o que não acabou. */
export function openStates(states: readonly CardState[]): string[] {
  return states.filter((state) => !DONE_CATEGORIES.has(state.category)).map((state) => state.name);
}

/** Os anos do filtro: o atual e os anteriores. */
export function yearsOf(now: Date, count = BOARD_YEARS): number[] {
  return Array.from({ length: count }, (_, index) => now.getFullYear() - index);
}

const quote = (value: string): string => `'${value.replace(/'/g, "''")}'`;
const list = (values: readonly string[]): string => `(${values.map(quote).join(', ')})`;

/**
 * A consulta do Azure para os cards de um board: a área dele, e os filtros
 * que o Azure sabe aplicar (estado, tipo, pessoa, ano). A busca por texto fica
 * na tela, sobre o que veio.
 */
export function allCardsWiql(area: string, query: AllCardsQuery): string {
  const where = ['[System.TeamProject] = @project', `[System.AreaPath] UNDER ${quote(area)}`];
  if (query.states.length > 0) where.push(`[System.State] IN ${list(query.states)}`);
  if (query.types.length > 0) where.push(`[System.WorkItemType] IN ${list(query.types)}`);
  const people = query.people.filter((key) => key !== NOBODY);
  const nobody = query.people.includes(NOBODY);
  if (people.length > 0 || nobody) {
    const either = [...(people.length > 0 ? [`[System.AssignedTo] IN ${list(people)}`] : []), ...(nobody ? ["[System.AssignedTo] = ''"] : [])];
    where.push(either.length > 1 ? `(${either.join(' OR ')})` : either[0]!);
  }
  if (query.year !== null) where.push(`[System.CreatedDate] >= '${query.year}-01-01'`, `[System.CreatedDate] < '${query.year + 1}-01-01'`);
  return `SELECT [System.Id] FROM WorkItems WHERE ${where.join(' AND ')} ORDER BY [System.ChangedDate] DESC`;
}

/** A mesma escolha feita aqui, sem o Azure: para o exemplo e para conferir o que veio. */
export function fitsAllCardsQuery(card: AllCard, query: AllCardsQuery): boolean {
  if (query.states.length > 0 && !query.states.includes(card.state)) return false;
  if (query.types.length > 0 && !query.types.includes(card.type)) return false;
  if (query.people.length > 0 && !query.people.includes(card.assignedToKey ?? NOBODY)) return false;
  if (query.year !== null && new Date(card.createdAt).getFullYear() !== query.year) return false;
  return true;
}

/** A busca da tela: pelo número (com ou sem #), título, pessoa, tipo ou o card de cima. */
export function searchAllCards(cards: readonly AllCard[], text: string): AllCard[] {
  const wanted = text.trim().replace(/^#/, '');
  if (!wanted) return [...cards];
  if (/^\d+$/.test(wanted)) return cards.filter((card) => String(card.id).startsWith(wanted));
  return cards.filter((card) => matches(wanted, card.title, card.assignedTo, card.type, card.state, ...(card.path ?? []).map((each) => each.title), card.parent?.title));
}

/** Quantos cards estão sem responsável (dos que não acabaram). */
export const unassignedOf = (cards: readonly AllCard[]): AllCard[] => cards.filter((card) => !card.assignedToKey && !DONE_CATEGORIES.has(card.category));

/**
 * As pessoas para o filtro e para "Pôr responsável": as dos times dos boards
 * mais quem aparece nos cards, sem repetir, em ordem alfabética.
 */
export function cardPeople(members: readonly CardPerson[], cards: readonly AllCard[]): CardPerson[] {
  const found = new Map<string, CardPerson>();
  const add = (person: CardPerson): void => {
    const key = person.key.trim().toLowerCase();
    if (key && !found.has(key)) found.set(key, { name: person.name || person.key, key: person.key });
  };
  members.forEach(add);
  for (const card of cards) if (card.assignedToKey) add({ name: card.assignedTo ?? card.assignedToKey, key: card.assignedToKey });
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

/** Se a consulta é a de início (sem nada além dos estados abertos). */
export function sameQuery(a: AllCardsQuery, b: AllCardsQuery): boolean {
  const same = (x: readonly string[], y: readonly string[]): boolean => x.length === y.length && x.every((each) => y.includes(each));
  return a.year === b.year && same(a.states, b.states) && same(a.people, b.people) && same(a.types, b.types);
}
