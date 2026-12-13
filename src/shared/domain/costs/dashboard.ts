import type { SpendProviderId } from '../connections/model';
import type { Snapshot } from '../snapshot';
import type { AwsCostReading } from '../model';
import type { Task } from '../tasks/model';
import { totalCredits } from '../tasks/cost';
import { deliveredAt } from '../tasks/flow-time';
import { costConfig, systemOfTag } from '../delivery/aws-cost';
import { variableValue } from '../connections/variables';
import { parseLocalDate, toLocalDateString } from '../../kernel/time';
import type { SpendArea, SpendDay } from './spend-log';
import { OUTSIDE_TASK_AREAS } from './spend-log';

/**
 * O painel de custos para quem decide: quanto a IA gastou no período, se o mês
 * vai caber no orçamento, para onde o dinheiro foi (IA, trabalho, sistema, tipo
 * de card, tarefa) e quanto custou, em média, cada entrega.
 *
 * Tudo em dólares, do livro-caixa (`spend-log`). A previsão do mês é a conta
 * simples do ritmo de até agora (gasto ÷ dias corridos × dias do mês): o
 * painel diz isso, em vez de fingir um modelo melhor do que é.
 */

export type CostPeriod = 'month' | 'last-month' | 'quarter';
export const COST_PERIODS: readonly CostPeriod[] = ['month', 'last-month', 'quarter'];

/** Uma coluna do gráfico de gasto: um dia, ou uma semana no trimestre. */
export interface CostBucket {
  /** Primeiro dia ("2026-12-01"). */
  from: string;
  /** Último dia, igual a `from` num dia. */
  to: string;
  byProvider: Record<SpendProviderId, number>;
  total: number;
  /** Um dia que ainda não chegou (o resto do mês): a coluna fica vazia. */
  future?: boolean;
}

/** Um ponto do acumulado do mês: o gasto até o dia, ou a previsão daí em diante. */
export interface CumulativePoint {
  day: string;
  actual?: number;
  forecast?: number;
}

export interface CostSlice<K extends string = string> {
  key: K;
  dollars: number;
  /** Parte do total do período, de 0 a 1. */
  share: number;
}

export interface TaskCostRow {
  task?: Task;
  taskId: string;
  dollars: number;
  delivered: boolean;
}

export type BudgetState = 'ok' | 'near' | 'heading-over' | 'over';

export interface Budget {
  /** O orçamento do mês, em dólares. */
  limit: number;
  /** Gasto no mês até agora. */
  spent: number;
  /** De 0 em diante (pode passar de 1). */
  used: number;
  state: BudgetState;
}

export interface Deliveries {
  count: number;
  /** O que a IA gastou nas tarefas entregues no período, desde que cada uma começou. */
  dollars: number;
  /** Média por entrega; ausente sem entrega. */
  perDelivery?: number;
}

export interface CostDashboard {
  period: CostPeriod;
  from: string;
  to: string;
  /** Total da IA no período. */
  total: number;
  /** O mesmo trecho do período anterior (no mês: do dia 1 até o mesmo dia do mês passado). Ausente sem livro de antes. */
  previous?: number;
  /** Só no mês corrente: o total no fim do mês, no ritmo de até agora. */
  forecast?: number;
  /** Dias corridos que entraram na previsão. */
  forecastDays?: number;
  budget?: Budget;
  buckets: CostBucket[];
  /** Só no mês corrente, ou no mês passado (sem previsão). */
  cumulative: CumulativePoint[];
  byProvider: CostSlice<SpendProviderId>[];
  byArea: CostSlice<SpendArea>[];
  bySystem: Array<CostSlice & { name?: string }>;
  byType: CostSlice[];
  tasks: TaskCostRow[];
  /** O que foi gasto fora de tarefa (organizar pedido, Teams, Check-in...). */
  outsideTasks: number;
  deliveries: Deliveries;
  /** O livro começou depois do início do período: os números de antes não existem. */
  since?: string;
  aws: AwsSlice;
  /** Quanto do que a IA leu no período veio do cache (0 a 1), que custa bem menos. Ausente sem tokens anotados. */
  cacheShare?: number;
}

/**
 * A AWS inteira (servidores, banco, CloudWatch...) pelo Cost Explorer, por
 * valor da tag de custo (`domain/delivery/aws-cost`). Os dias da AWS são em UTC.
 */
export type AwsSlice =
  /** Sem a tag de custo nos Ajustes: o custo da AWS não é lido. */
  | { state: 'off' }
  /** Com a tag, mas ainda sem leitura (ou a AWS não está conectada). */
  | { state: 'waiting'; problem?: string }
  | {
      state: 'read';
      at: string;
      tagKey: string;
      total: number;
      previous?: number;
      bySystem: Array<CostSlice & { name?: string }>;
      /** Por dia, para o gráfico, no mesmo período. */
      byDay: Array<{ day: string; total: number; estimated?: boolean }>;
      /** A leitura começa depois do início do período: o total é parcial, desde este dia. */
      partialSince?: string;
      /** Há dias de custo ainda estimado pela AWS (os mais recentes). */
      estimated: boolean;
      problem?: string;
    };

const dollars = (credits: number): number => credits / 100;
const addDays = (day: string, days: number): string => {
  const date = parseLocalDate(day);
  date.setDate(date.getDate() + days);
  return toLocalDateString(date);
};
const daysInMonth = (day: string): number => {
  const date = parseLocalDate(day);
  return new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
};
const monthStart = (day: string): string => `${day.slice(0, 7)}-01`;
const monthEnd = (day: string): string => `${day.slice(0, 7)}-${String(daysInMonth(day)).padStart(2, '0')}`;

/** O orçamento da IA por mês, em dólares (IA_ORCAMENTO_MES). 0 ou vazio: sem orçamento. */
export function monthlyBudget(snapshot: Pick<Snapshot, 'variables'>): number | undefined {
  const value = Number(variableValue(snapshot.variables, 'IA_ORCAMENTO_MES'));
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

/** O período em dias locais, do primeiro ao último (o último pode estar no futuro, no mês corrente). */
export function periodRange(period: CostPeriod, today: string): { from: string; to: string } {
  if (period === 'month') return { from: monthStart(today), to: monthEnd(today) };
  if (period === 'last-month') {
    const last = addDays(monthStart(today), -1);
    return { from: monthStart(last), to: last };
  }
  // 13 semanas inteiras, terminando hoje.
  return { from: addDays(today, -90), to: today };
}

const inRange = (day: string, from: string, to: string): boolean => day >= from && day <= to;

function sumDays(days: readonly SpendDay[]): number {
  return days.reduce((sum, day) => sum + day.credits, 0);
}

function slices<K extends string>(totals: Partial<Record<K, number>>, total: number): CostSlice<K>[] {
  return (Object.entries(totals) as Array<[K, number]>)
    .filter(([, credits]) => credits > 0)
    .map(([key, credits]) => ({ key, dollars: dollars(credits), share: total > 0 ? credits / total : 0 }))
    .sort((a, b) => b.dollars - a.dollars);
}

function merge<K extends string>(days: readonly SpendDay[], pick: (day: SpendDay) => Partial<Record<K, number>>): Partial<Record<K, number>> {
  const out: Partial<Record<K, number>> = {};
  for (const day of days) {
    for (const [key, value] of Object.entries(pick(day)) as Array<[K, number]>) out[key] = (out[key] ?? 0) + value;
  }
  return out;
}

function bucketOf(days: readonly SpendDay[], from: string, to: string, today: string): CostBucket {
  const byProvider: Record<SpendProviderId, number> = { copilot: 0, bedrock: 0 };
  for (const day of days) {
    if (!inRange(day.day, from, to)) continue;
    for (const [provider, value] of Object.entries(day.byProvider) as Array<[SpendProviderId, number]>) byProvider[provider] = (byProvider[provider] ?? 0) + dollars(value);
  }
  return { from, to, byProvider, total: byProvider.copilot + byProvider.bedrock, ...(from > today ? { future: true } : {}) };
}

function bucketsOf(period: CostPeriod, days: readonly SpendDay[], from: string, to: string, today: string): CostBucket[] {
  const out: CostBucket[] = [];
  const step = period === 'quarter' ? 7 : 1;
  // O trimestre em semanas, terminando hoje.
  let start = from;
  while (start <= to) {
    const end = step === 1 ? start : addDays(start, step - 1);
    out.push(bucketOf(days, start, end > to ? to : end, today));
    start = addDays(start, step);
  }
  return out;
}

/** O resumo do período. `now` é o relógio de quem pede. */
export function costDashboard(snapshot: Snapshot, period: CostPeriod, now: Date): CostDashboard {
  const today = toLocalDateString(now);
  const { from, to } = periodRange(period, today);
  const log = snapshot.spendLog ?? [];
  const days = log.filter((day) => inRange(day.day, from, to > today ? today : to));
  const credits = sumDays(days);
  const total = dollars(credits);

  // O trecho de comparação: o mês anterior até o mesmo dia; no trimestre, os 90 dias antes.
  let previous: number | undefined;
  const first = log[0]?.day;
  if (period === 'month') {
    const prevEnd = addDays(from, -1);
    const prevFrom = monthStart(prevEnd);
    const sameDay = addDays(prevFrom, Math.min(parseLocalDate(today).getDate(), daysInMonth(prevEnd)) - 1);
    if (first && first <= prevFrom) previous = dollars(sumDays(log.filter((day) => inRange(day.day, prevFrom, sameDay))));
  } else if (period === 'last-month') {
    const prevEnd = addDays(from, -1);
    const prevFrom = monthStart(prevEnd);
    if (first && first <= prevFrom) previous = dollars(sumDays(log.filter((day) => inRange(day.day, prevFrom, prevEnd))));
  } else {
    const prevFrom = addDays(from, -91);
    if (first && first <= prevFrom) previous = dollars(sumDays(log.filter((day) => inRange(day.day, prevFrom, addDays(from, -1)))));
  }

  // A previsão e o acumulado do mês.
  const cumulative: CumulativePoint[] = [];
  let forecast: number | undefined;
  let forecastDays: number | undefined;
  if (period === 'month' || period === 'last-month') {
    const elapsed = period === 'month' ? parseLocalDate(today).getDate() : daysInMonth(from);
    const length = daysInMonth(from);
    if (period === 'month') {
      forecastDays = elapsed;
      forecast = elapsed > 0 ? (total / elapsed) * length : total;
    }
    let running = 0;
    for (let index = 0; index < length; index += 1) {
      const day = addDays(from, index);
      if (index < elapsed) {
        running += dollars(log.find((each) => each.day === day)?.credits ?? 0);
        // O último dia de verdade também começa a linha da previsão, para as duas se encontrarem.
        cumulative.push({ day, actual: running, ...(period === 'month' && index === elapsed - 1 && elapsed < length ? { forecast: running } : {}) });
      } else {
        cumulative.push({ day, forecast: total + ((forecast ?? total) - total) * ((index + 1 - elapsed) / (length - elapsed)) });
      }
    }
  }

  // O orçamento vale para o mês corrente (no mês passado, compara com o que foi).
  const limit = monthlyBudget(snapshot);
  let budget: Budget | undefined;
  if (limit !== undefined && period !== 'quarter') {
    const used = total / limit;
    const state: BudgetState =
      total >= limit ? 'over' : period === 'month' && (forecast ?? 0) > limit ? 'heading-over' : used >= 0.8 ? 'near' : 'ok';
    budget = { limit, spent: total, used, state };
  }

  const byProvider = slices(merge(days, (day) => day.byProvider), credits);
  const byArea = slices(merge(days, (day) => day.byArea), credits);
  const systems = new Map(snapshot.systems.map((system) => [system.id, system.name]));
  const bySystem = slices(merge(days, (day) => day.bySystem), credits).map((slice) => ({ ...slice, ...(systems.get(slice.key) ? { name: systems.get(slice.key)! } : {}) }));
  const byType = slices(merge(days, (day) => day.byType), credits);
  const outsideTasks = dollars(
    days.reduce((sum, day) => sum + OUTSIDE_TASK_AREAS.reduce((part, area) => part + (day.byArea[area] ?? 0), 0), 0),
  );

  // As entregas do período e o que a IA gastou em cada uma, do começo da tarefa.
  const end = to > today ? today : to;
  const delivered = snapshot.tasks.filter((task) => {
    const at = deliveredAt(task, snapshot.flowLog ?? []);
    return at !== undefined && inRange(toLocalDateString(new Date(at)), from, end);
  });
  const deliveredIds = new Set(delivered.map((task) => task.id));
  // O que cada tarefa entregue custou desde o começo: a conta dela, ou o livro, o que tiver mais (o livro é mais novo que algumas contas).
  const inLog = (taskId: string): number => log.reduce((sum, day) => sum + (day.byTask[taskId] ?? 0), 0);
  const deliveredCredits = delivered.reduce((sum, task) => sum + Math.max(totalCredits(task.aiSpend), inLog(task.id)), 0);
  const deliveries: Deliveries = {
    count: delivered.length,
    dollars: dollars(deliveredCredits),
    ...(delivered.length > 0 ? { perDelivery: dollars(deliveredCredits) / delivered.length } : {}),
  };

  const input = days.reduce((sum, day) => sum + (day.tokens?.input ?? 0), 0);
  const cacheRead = days.reduce((sum, day) => sum + (day.tokens?.cacheRead ?? 0), 0);

  const byTask = merge(days, (day) => day.byTask);
  const tasks: TaskCostRow[] = Object.entries(byTask)
    .filter(([, value]) => (value ?? 0) > 0)
    .map(([taskId, value]) => {
      const task = snapshot.tasks.find((each) => each.id === taskId);
      return { taskId, dollars: dollars(value ?? 0), delivered: deliveredIds.has(taskId), ...(task ? { task } : {}) };
    })
    .sort((a, b) => b.dollars - a.dollars);

  return {
    aws: awsSlice(snapshot, period, from, end),
    period,
    from,
    to,
    total,
    ...(previous !== undefined ? { previous } : {}),
    ...(forecast !== undefined ? { forecast, forecastDays } : {}),
    ...(budget ? { budget } : {}),
    buckets: bucketsOf(period, log, from, to, today),
    cumulative,
    byProvider,
    byArea,
    bySystem,
    byType,
    tasks,
    outsideTasks,
    deliveries,
    ...(first && first > from ? { since: first } : !first ? { since: today } : {}),
    ...(input > 0 ? { cacheShare: Math.min(1, cacheRead / input) } : {}),
  };
}

function awsSlice(snapshot: Snapshot, period: CostPeriod, from: string, to: string): AwsSlice {
  const reading = snapshot.awsCost;
  if (!costConfig(snapshot.variables).tagKey && !reading) return { state: 'off' };
  if (!reading || reading.days.length === 0) return { state: 'waiting', ...(reading?.problem ? { problem: reading.problem } : {}) };
  const days = [...reading.days].sort((a, b) => a.day.localeCompare(b.day));
  const dayTotal = (day: AwsCostReading['days'][number]): number => Object.values(day.costs).reduce((sum, value) => sum + value, 0);
  const inside = days.filter((day) => inRange(day.day, from, to));
  const total = inside.reduce((sum, day) => sum + dayTotal(day), 0);
  const first = days[0]!.day;
  const tags: Record<string, number> = {};
  for (const day of inside) for (const [tag, value] of Object.entries(day.costs)) tags[tag] = (tags[tag] ?? 0) + value;
  const bySystem = Object.entries(tags)
    .filter(([, value]) => value > 0.005)
    .map(([key, value]) => {
      const system = key ? systemOfTag(key, snapshot) : undefined;
      return { key, dollars: value, share: total > 0 ? value / total : 0, ...(system ? { name: system.name } : {}) };
    })
    .sort((a, b) => b.dollars - a.dollars);
  // A comparação só quando a leitura cobre o trecho anterior inteiro.
  let previous: number | undefined;
  if (period === 'month') {
    const prevEnd = addDays(from, -1);
    const prevFrom = monthStart(prevEnd);
    const sameDay = addDays(prevFrom, Math.min(parseLocalDate(to).getDate(), daysInMonth(prevEnd)) - 1);
    if (first <= prevFrom) previous = days.filter((day) => inRange(day.day, prevFrom, sameDay)).reduce((sum, day) => sum + dayTotal(day), 0);
  } else if (period === 'last-month') {
    const prevEnd = addDays(from, -1);
    const prevFrom = monthStart(prevEnd);
    if (first <= prevFrom) previous = days.filter((day) => inRange(day.day, prevFrom, prevEnd)).reduce((sum, day) => sum + dayTotal(day), 0);
  }
  return {
    state: 'read',
    at: reading.at,
    tagKey: reading.tagKey,
    total,
    ...(previous !== undefined ? { previous } : {}),
    bySystem,
    byDay: inside.map((day) => ({ day: day.day, total: dayTotal(day), ...(day.estimated ? { estimated: true } : {}) })),
    ...(first > from ? { partialSince: first } : {}),
    estimated: inside.some((day) => day.estimated),
    ...(reading.problem ? { problem: reading.problem } : {}),
  };
}

/** O aviso do orçamento para a caixa de avisos: um por mês e por estado, só quando pede atenção. */
export function budgetWarning(snapshot: Snapshot, now: Date): { key: string; state: Exclude<BudgetState, 'ok'>; budget: Budget; forecast?: number } | null {
  const limit = monthlyBudget(snapshot);
  if (limit === undefined || !snapshot.spendLog?.length) return null;
  const board = costDashboard(snapshot, 'month', now);
  if (!board.budget || board.budget.state === 'ok') return null;
  // Previsão com menos de 5 dias de base é barulho: o aviso de "vai passar" espera.
  if (board.budget.state === 'heading-over' && (board.forecastDays ?? 0) < 5) return null;
  return {
    key: `budget:${board.from.slice(0, 7)}:${board.budget.state}`,
    state: board.budget.state,
    budget: board.budget,
    ...(board.forecast !== undefined ? { forecast: board.forecast } : {}),
  };
}
