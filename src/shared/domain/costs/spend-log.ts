import type { SpendProviderId } from '../connections/model';
import type { Snapshot } from '../snapshot';
import type { AiSpendKind } from '../tasks/cost';
import type { Task } from '../tasks/model';
import { toLocalDateString } from '../../kernel/time';
import { aiTarget } from '../ai/ai-provider';

/**
 * O livro-caixa da IA: tudo o que a IA gastou, dia a dia, para o painel de
 * custos. A conta de cada tarefa (`domain/tasks/cost`) diz quanto UMA tarefa
 * custou; este livro diz quanto o MÊS custou, inclusive o que não é de tarefa
 * nenhuma (organizar um pedido, ler o Teams, o Cérebro lendo um
 * repositório).
 *
 * Cada dia guarda os créditos (1 crédito = US$ 0,01), sem arredondar, com as
 * quebras que o painel mostra: por IA, por trabalho, por sistema, por tipo de
 * card e por tarefa. O sistema e o tipo são anotados na hora do gasto: uma
 * tarefa apagada depois continua contando no sistema dela.
 *
 * Entra o que a IA informou em cada resposta. Só quando o Copilot não diz os
 * créditos de uma resposta a conta usa o preço por token que ele publica do
 * modelo: "sem informação" não quer dizer de graça.
 */

/** O trabalho que gastou: o de uma tarefa (`AiSpendKind`) ou um que acontece fora de tarefa. */
export type SpendArea =
  | AiSpendKind
  /** Organizar um pedido (a Caixa de entrada, o Automático). */
  | 'organize'
  /** Ler as mensagens do Teams. */
  | 'teams'
  /** "Novidades": o resumo da IA. */
  | 'news'
  /** "Explica pra mim". */
  | 'explain'
  /** A revisão da IA de um pull request de outra pessoa. */
  | 'pr-review'
  /** O check-in, que saiu na 0.61.0: fica para os gastos antigos. */
  | 'checkin'
  /** O Cérebro lendo um repositório. */
  | 'brain'
  /** As perguntas ao histórico, a wiki, avisar quem pediu. */
  | 'people'
  /** O teste de uma conexão de IA. */
  | 'connection-test'
  /** A conversa com o Maestro (o chat flutuante). */
  | 'chat';

export const OUTSIDE_TASK_AREAS = ['organize', 'teams', 'news', 'explain', 'pr-review', 'checkin', 'brain', 'people', 'connection-test', 'chat'] as const satisfies readonly SpendArea[];

/** Um dia do livro. As chaves dos registros só existem quando houve gasto. */
export interface SpendDay {
  /** Dia local ("2026-12-12"). */
  day: string;
  credits: number;
  /** Quantas respostas da IA cobraram algo (uma fração quando o gasto foi dividido entre tarefas). */
  runs: number;
  byProvider: Partial<Record<SpendProviderId, number>>;
  byArea: Partial<Record<SpendArea, number>>;
  /** Por id do sistema; '' é o que não é de sistema nenhum. */
  bySystem: Record<string, number>;
  /** Por tipo do card ("Bug", "User Story"...); '' é o que não tem card. */
  byType: Record<string, number>;
  /** Por id da tarefa: para somar o custo do que foi entregue. */
  byTask: Record<string, number>;
  /** Os tokens do dia, para saber quanto veio do cache (desde a 0.35). */
  tokens?: TokenTally;
}

/** Tokens somados. O cache já está dentro da entrada, como o Copilot conta. */
export interface TokenTally {
  input: number;
  output: number;
  cacheRead: number;
}

/** Quantos dias o livro guarda: pouco mais de um ano. Um dia ocupa pouco: só somas. */
export const SPEND_LOG_DAYS = 400;

export interface SpendEntry {
  credits: number;
  provider: SpendProviderId;
  area: SpendArea;
  at: string;
  /** As tarefas que dividem o gasto, em partes iguais. Vazio: um gasto fora de tarefa. */
  taskIds?: readonly string[];
}

const clean = (credits: number): number => (Number.isFinite(credits) && credits > 0 ? credits : 0);

const add = <K extends string>(record: Partial<Record<K, number>>, key: K, value: number): Partial<Record<K, number>> => ({
  ...record,
  [key]: (record[key] ?? 0) + value,
});

export const typeOfTask = (task: Pick<Task, 'card' | 'cardType'>): string => task.card?.type ?? task.cardType ?? '';

/** O livro com mais um gasto. Um gasto zero, ou não informado, não muda nada. */
export function withSpendLog(snapshot: Snapshot, entry: SpendEntry): Snapshot {
  const credits = clean(entry.credits);
  if (credits === 0) return snapshot;
  const day = toLocalDateString(new Date(entry.at));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return snapshot;
  const log = snapshot.spendLog ?? [];
  const index = log.findIndex((each) => each.day === day);
  const before: SpendDay =
    index >= 0 ? log[index]! : emptyDay(day);
  const tasks = (entry.taskIds ?? []).flatMap((id) => snapshot.tasks.find((task) => task.id === id) ?? []);
  let bySystem = before.bySystem;
  let byType = before.byType;
  let byTask = before.byTask;
  if (tasks.length === 0) {
    bySystem = add(bySystem, '', credits) as Record<string, number>;
    byType = add(byType, '', credits) as Record<string, number>;
  } else {
    const share = credits / tasks.length;
    for (const task of tasks) {
      bySystem = add(bySystem, task.systemId ?? '', share) as Record<string, number>;
      byType = add(byType, typeOfTask(task), share) as Record<string, number>;
      byTask = add(byTask, task.id, share) as Record<string, number>;
    }
  }
  const after: SpendDay = {
    ...before,
    day,
    credits: before.credits + credits,
    runs: before.runs + 1,
    byProvider: add(before.byProvider, entry.provider, credits),
    byArea: add(before.byArea, entry.area, credits),
    bySystem,
    byType,
    byTask,
  };
  const next = index >= 0 ? log.map((each, at) => (at === index ? after : each)) : [...log, after];
  return { ...snapshot, spendLog: next.sort((a, b) => a.day.localeCompare(b.day)).slice(-SPEND_LOG_DAYS) };
}

const emptyDay = (day: string): SpendDay => ({ day, credits: 0, runs: 0, byProvider: {}, byArea: {}, bySystem: {}, byType: {}, byTask: {} });

/** O livro com os tokens de mais uma sessão da IA: só soma, para o painel dizer quanto veio do cache. */
export function withTokens(snapshot: Snapshot, tokens: TokenTally, at: string): Snapshot {
  const add3 = { input: clean(tokens.input), output: clean(tokens.output), cacheRead: clean(tokens.cacheRead) };
  if (add3.input + add3.output === 0) return snapshot;
  const day = toLocalDateString(new Date(at));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return snapshot;
  const log = snapshot.spendLog ?? [];
  const index = log.findIndex((each) => each.day === day);
  const before = index >= 0 ? log[index]! : emptyDay(day);
  const was = before.tokens ?? { input: 0, output: 0, cacheRead: 0 };
  const after: SpendDay = { ...before, tokens: { input: was.input + add3.input, output: was.output + add3.output, cacheRead: was.cacheRead + Math.min(add3.cacheRead, add3.input) } };
  const next = index >= 0 ? log.map((each, i) => (i === index ? after : each)) : [...log, after];
  return { ...snapshot, spendLog: next.sort((a, b) => a.day.localeCompare(b.day)).slice(-SPEND_LOG_DAYS) };
}

/** Um gasto fora de tarefa, na IA em uso agora (a que respondeu). */
export function withOutsideSpend(snapshot: Snapshot, area: SpendArea, credits: number, at: string): Snapshot {
  return withSpendLog(snapshot, { credits, provider: aiTarget(snapshot), area, at });
}

/* ------------------------------------------------- guardar e ler de volta */

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function numbers(value: unknown): Record<string, number> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(Object.entries(value).filter((pair): pair is [string, number] => typeof pair[1] === 'number' && Number.isFinite(pair[1]) && pair[1] > 0));
}

/** Um dia do livro como foi gravado; um que não faz sentido fica de fora. */
export function readSpendDay(value: unknown): SpendDay[] {
  if (!isRecord(value) || typeof value['day'] !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value['day'])) return [];
  const credits = typeof value['credits'] === 'number' && Number.isFinite(value['credits']) ? Math.max(0, value['credits']) : 0;
  const tokens = readTally(value['tokens']);
  if (credits === 0 && !tokens) return [];
  return [
    {
      day: value['day'],
      credits,
      runs: typeof value['runs'] === 'number' && Number.isFinite(value['runs']) ? Math.max(0, value['runs']) : 0,
      byProvider: numbers(value['byProvider']) as SpendDay['byProvider'],
      byArea: numbers(value['byArea']) as SpendDay['byArea'],
      bySystem: numbers(value['bySystem']),
      byType: numbers(value['byType']),
      byTask: numbers(value['byTask']),
      ...(tokens ? { tokens } : {}),
    },
  ];
}

function readTally(value: unknown): TokenTally | undefined {
  if (!isRecord(value)) return undefined;
  const read = (key: string): number => (typeof value[key] === 'number' && Number.isFinite(value[key]) && (value[key] as number) > 0 ? (value[key] as number) : 0);
  const tally = { input: read('input'), output: read('output'), cacheRead: read('cacheRead') };
  return tally.input + tally.output > 0 ? { ...tally, cacheRead: Math.min(tally.cacheRead, tally.input) } : undefined;
}
