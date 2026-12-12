import type { Task } from './model';

/**
 * Fatiar o card grande: quando uma feature é grande, a IA propõe dividi-la em
 * partes menores que sobem sozinhas, cada uma com o seu card no Azure e a
 * ordem entre elas (o que precisa vir antes). A pessoa revê, muda o que
 * quiser e só então os cards são criados, como filhos do card grande.
 *
 * Partes pequenas andam em paralelo, com pessoas diferentes, são revisadas
 * mais rápido e, se uma der problema, as outras sobem.
 */

/** Uma parte do card grande. */
export interface CardSlice {
  id: string;
  title: string;
  /** O que esta parte entrega, em linguagem simples (vira a descrição do card). */
  summary: string;
  acceptance: string[];
  /** As partes que precisam subir antes desta (pelo `id`). Vazio: pode começar já. */
  after: string[];
  /** P: até um dia; M: dois ou três. */
  size: 'P' | 'M';
}

export type SlicingStatus = 'writing' | 'ready' | 'creating' | 'created' | 'failed';

/** A proposta de fatias de uma tarefa, e os cards criados a partir dela. */
export interface Slicing {
  status: SlicingStatus;
  slices: CardSlice[];
  /** Em uma frase: por que dividir assim. */
  why?: string;
  by: 'ai' | 'rules';
  startedAt: string;
  finishedAt?: string;
  /** Os cards criados no Azure, um por parte. */
  created?: Array<{ sliceId: string; cardId: number; url: string }>;
  /** O tipo dos cards criados ("User Story", "Product Backlog Item"...). */
  cardType?: string;
  problem?: string;
  credits?: number;
  model?: string;
}

/** Quantas partes, no máximo: mais que isso é outro card grande. */
export const MAX_SLICES = 8;

const BIG_TYPES = /\b(feature|epic|épico|epico|user story|história|historia|product backlog item|requirement|requisito)\b/i;
const SMALL_TYPES = /\b(bug|task|tarefa|defeito|issue|impediment)\b/i;

/** Horas acima das quais a estimativa diz "grande". */
const BIG_HOURS = 24;

/**
 * O card é grande o bastante para valer a pena fatiar: é uma feature ou
 * história (não bug nem tarefa) e tem muitos critérios, foi dito "demorado"
 * ou a estimativa passa de três dias.
 */
export function isBigTask(task: Pick<Task, 'card' | 'cardType' | 'acceptance' | 'effort' | 'estimate' | 'stage'>): boolean {
  if (task.stage === 'done') return false;
  const type = task.card?.type ?? task.cardType ?? '';
  if (SMALL_TYPES.test(type) && !BIG_TYPES.test(type)) return false;
  const bigEstimate = (task.estimate?.high ?? 0) > BIG_HOURS;
  return task.acceptance.length >= 4 || task.effort === 'long' || bigEstimate || /\b(feature|epic|épico|epico)\b/i.test(type);
}

/** O tipo dos cards das partes: filho de Feature ou Épico é história; o resto, o mesmo tipo do card grande. */
export function sliceCardType(parentType: string | undefined, requirementType: string | undefined): string {
  const fallback = requirementType || 'User Story';
  if (!parentType || /\b(feature|epic|épico|epico)\b/i.test(parentType)) return fallback;
  return parentType;
}

/**
 * Pelas regras, sem a IA: uma parte para cada critério de aceite (juntando de
 * dois em dois quando passa do máximo). Ninguém depende de ninguém: a pessoa
 * põe a ordem, se houver.
 */
export function plainSlices(task: Pick<Task, 'title' | 'summary' | 'acceptance'>): CardSlice[] {
  const criteria = task.acceptance.map((line) => line.trim()).filter(Boolean);
  if (criteria.length < 2) return [];
  const per = Math.ceil(criteria.length / MAX_SLICES);
  const groups: string[][] = [];
  for (let start = 0; start < criteria.length; start += per) groups.push(criteria.slice(start, start + per));
  return groups.map((group, index) => ({
    id: `s${index + 1}`,
    title: `${task.title}: ${lowerFirst(group[0]!.replace(/\.$/, ''))}`.slice(0, 120),
    summary: `Parte ${index + 1} de ${groups.length} de "${task.title}". ${group.join(' ')}`,
    acceptance: group,
    after: [],
    size: group.length > 1 ? 'M' : 'P',
  }));
}

const lowerFirst = (text: string): string => (text ? text[0]!.toLowerCase() + text.slice(1) : text);

const asText = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/** Lê a resposta da IA: partes com título, ordem só entre partes que existem, sem dependência circular. */
export function readSliceAnswer(raw: unknown): { slices: CardSlice[]; why?: string } | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const list = Array.isArray(value['slices']) ? value['slices'] : [];
  const slices: CardSlice[] = [];
  for (const entry of list.slice(0, MAX_SLICES)) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const title = asText(item['title']).slice(0, 160);
    if (!title) continue;
    const id = `s${slices.length + 1}`;
    slices.push({
      id,
      title,
      summary: asText(item['summary']).slice(0, 2000),
      acceptance: (Array.isArray(item['acceptance']) ? item['acceptance'] : []).map(asText).filter(Boolean).slice(0, 12),
      // A IA conta as partes de 1 em diante: "depende da 1" vira `s1`.
      after: (Array.isArray(item['after']) ? item['after'] : []).flatMap((ref) => {
        const number = typeof ref === 'number' ? ref : Number(asText(ref).replace(/^s/i, ''));
        return Number.isInteger(number) && number >= 1 ? [`s${number}`] : [];
      }),
      size: item['size'] === 'M' ? 'M' : 'P',
    });
  }
  if (slices.length < 2) return null;
  const why = asText(value['why']);
  return { slices: cleanOrder(slices), ...(why ? { why } : {}) };
}

/**
 * A ordem limpa: só depende de partes que existem e que vêm antes na lista
 * (assim nunca há um ciclo), sem repetir.
 */
export function cleanOrder(slices: readonly CardSlice[]): CardSlice[] {
  return slices.map((slice, index) => {
    const before = new Set(slices.slice(0, index).map((each) => each.id));
    return { ...slice, after: [...new Set(slice.after.filter((id) => before.has(id)))] };
  });
}

/** As partes que podem começar juntas, em ondas: a primeira não depende de ninguém, a segunda depende só da primeira... */
export function sliceWaves(slices: readonly CardSlice[]): CardSlice[][] {
  const clean = cleanOrder(slices);
  const wave = new Map<string, number>();
  for (const slice of clean) wave.set(slice.id, slice.after.length === 0 ? 0 : Math.max(...slice.after.map((id) => wave.get(id) ?? 0)) + 1);
  const waves: CardSlice[][] = [];
  for (const slice of clean) (waves[wave.get(slice.id)!] ??= []).push(slice);
  return waves.filter(Boolean);
}

/** A descrição do card da parte, em HTML simples, dizendo de qual card grande ela veio. */
export function sliceDescription(slice: CardSlice, parent: { cardId?: number; title: string }, all: readonly CardSlice[]): string {
  const escape = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const after = slice.after.map((id) => all.find((each) => each.id === id)?.title).filter(Boolean) as string[];
  return [
    `<div>${escape(slice.summary || slice.title)}</div>`,
    `<div><br>Parte de ${parent.cardId !== undefined ? `#${parent.cardId} ` : ''}${escape(parent.title)}.</div>`,
    after.length > 0 ? `<div>Depois de: ${after.map(escape).join('; ')}.</div>` : '',
  ].join('');
}

/** Lê do arquivo de dados: o que não tem forma de fatia fica de fora. */
export function readSlicing(value: unknown): Slicing | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const item = value as Record<string, unknown>;
  const status = item['status'];
  if (!['ready', 'created', 'failed'].includes(status as string)) return undefined;
  const slices = (Array.isArray(item['slices']) ? item['slices'] : []).flatMap((entry): CardSlice[] => {
    if (!entry || typeof entry !== 'object') return [];
    const slice = entry as Record<string, unknown>;
    const id = asText(slice['id']);
    const title = asText(slice['title']);
    if (!id || !title) return [];
    return [
      {
        id,
        title,
        summary: asText(slice['summary']),
        acceptance: (Array.isArray(slice['acceptance']) ? slice['acceptance'] : []).map(asText).filter(Boolean),
        after: (Array.isArray(slice['after']) ? slice['after'] : []).map(asText).filter(Boolean),
        size: slice['size'] === 'M' ? 'M' : 'P',
      },
    ];
  });
  const created = (Array.isArray(item['created']) ? item['created'] : []).flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return [];
    const made = entry as Record<string, unknown>;
    return typeof made['cardId'] === 'number' && typeof made['sliceId'] === 'string' && typeof made['url'] === 'string' ? [{ sliceId: made['sliceId'], cardId: made['cardId'], url: made['url'] }] : [];
  });
  const text = (key: string): string | undefined => (typeof item[key] === 'string' ? (item[key] as string) : undefined);
  return {
    status: status as SlicingStatus,
    slices,
    by: item['by'] === 'ai' ? 'ai' : 'rules',
    startedAt: text('startedAt') ?? new Date(0).toISOString(),
    ...(text('why') ? { why: text('why') } : {}),
    ...(text('finishedAt') ? { finishedAt: text('finishedAt') } : {}),
    ...(created.length > 0 ? { created } : {}),
    ...(text('cardType') ? { cardType: text('cardType') } : {}),
    ...(text('problem') ? { problem: text('problem') } : {}),
  };
}
