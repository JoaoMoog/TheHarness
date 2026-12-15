import type { CardCategory } from '../model';
import { toLocalDateString } from '../../kernel/time';

/**
 * "Quando fica pronto?", com chance (ideia 8, 15/12): para uma Feature ou um
 * Épico inteiro, em vez de uma data chutada, o Maestro diz "85% de chance até
 * 23/12, 50% até 19/12". A conta usa o ritmo real do time nos últimos dois
 * meses (quantos cards de ponta fecharam por dia útil) e roda milhares de
 * simulações neste computador (Monte Carlo): cada uma sorteia dias do passado
 * até acabar o que falta. Sem IA e sem custo.
 */

/** Um card de ponta dentro da Feature (história, bug, tarefa): o que se conta. */
export interface ForecastItem {
  id: number;
  type: string;
  title: string;
  state: string;
  category: CardCategory;
  assignedTo?: string;
}

/** O que o Azure diz para a previsão. */
export interface ForecastData {
  card: { id: number; type: string; title: string; url: string };
  /** Os cards de ponta debaixo dela, em qualquer nível. */
  items: ForecastItem[];
  /** Quando fechou cada card de ponta do time (na mesma área) nos últimos dias: o ritmo. */
  closed: string[];
  /** Quantos dias de ritmo foram lidos. */
  days: number;
}

/** Quantos dias de ritmo contam: dois meses. */
export const PACE_DAYS = 56;
/** Quantas simulações. */
export const FORECAST_RUNS = 5000;
/** Até quantos dias úteis à frente uma simulação anda antes de desistir. */
const MAX_WORKDAYS = 260;

export interface Forecast {
  /** Os que faltam (abertos, sem os removidos). */
  remaining: number;
  done: number;
  total: number;
  /** Quantos fecharam por semana, nas últimas oito: para o "Como calculei". */
  weeks: number[];
  /** Média de cards fechados por dia útil. */
  perDay: number;
  /** As datas (dia local) com 50%, 85% e 95% de chance de estar pronto até elas. */
  p50?: string;
  p85?: string;
  p95?: string;
  /** Quantas simulações terminaram em cada dia: a curva do modal. */
  curve: Array<{ day: string; runs: number }>;
  /** Sem ritmo (nada fechou no período): não dá para prever. */
  noPace?: boolean;
  /** Já está tudo pronto. */
  finished?: boolean;
  runs: number;
}

/** Um sorteio que dá sempre o mesmo resultado para os mesmos dados: a tela não pula a cada vez que abre. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let next = state;
    next = Math.imul(next ^ (next >>> 15), next | 1);
    next ^= next + Math.imul(next ^ (next >>> 7), next | 61);
    return ((next ^ (next >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const isWorkday = (date: Date): boolean => date.getDay() !== 0 && date.getDay() !== 6;

/** O dia útil seguinte a `date` (ou ele mesmo, com `include`). */
function nextWorkday(date: Date, include = false): Date {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + (include ? 0 : 1));
  while (!isWorkday(next)) next.setDate(next.getDate() + 1);
  return next;
}

/** Os dias úteis dos últimos `days` dias, antes de hoje, com quantos cards fecharam em cada um. */
export function dailyPace(closed: readonly string[], now: Date, days: number): number[] {
  const counts = new Map<string, number>();
  for (const at of closed) {
    const date = new Date(at);
    if (Number.isNaN(date.getTime())) continue;
    const day = toLocalDateString(date);
    counts.set(day, (counts.get(day) ?? 0) + 1);
  }
  const pace: number[] = [];
  for (let back = days; back >= 1; back -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
    if (!isWorkday(date)) continue;
    pace.push(counts.get(toLocalDateString(date)) ?? 0);
  }
  return pace;
}

/** Quantos fecharam em cada uma das últimas oito semanas (a mais antiga primeiro). */
export function weeklyPace(closed: readonly string[], now: Date): number[] {
  const weeks = Array.from({ length: 8 }, () => 0);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  for (const at of closed) {
    const time = Date.parse(at);
    if (Number.isNaN(time) || time >= today) continue;
    const back = Math.floor((today - time) / (7 * 86_400_000));
    if (back < 8) weeks[7 - back] = (weeks[7 - back] ?? 0) + 1;
  }
  return weeks;
}

const OPEN: ReadonlySet<CardCategory> = new Set(['proposed', 'in-progress', 'resolved']);

/** A previsão: as simulações e as datas de cada chance. */
export function forecastOf(data: Pick<ForecastData, 'items' | 'closed' | 'days' | 'card'>, now: Date, runs = FORECAST_RUNS): Forecast {
  const counted = data.items.filter((item) => item.category !== 'removed');
  const remaining = counted.filter((item) => OPEN.has(item.category)).length;
  const done = counted.length - remaining;
  const pace = dailyPace(data.closed, now, data.days);
  const weeks = weeklyPace(data.closed, now);
  const perDay = pace.length > 0 ? pace.reduce((sum, each) => sum + each, 0) / pace.length : 0;
  const base = { remaining, done, total: counted.length, weeks, perDay, runs, curve: [] as Forecast['curve'] };
  if (remaining === 0) return { ...base, finished: true };
  if (perDay === 0) return { ...base, noPace: true };

  const random = seededRandom(data.card.id * 7919 + remaining * 31 + pace.reduce((sum, each, index) => sum + each * (index + 1), 0));
  // Quantos dias úteis cada simulação levou.
  const took: number[] = [];
  for (let run = 0; run < runs; run += 1) {
    let left = remaining;
    let workdays = 0;
    while (left > 0 && workdays < MAX_WORKDAYS) {
      workdays += 1;
      left -= pace[Math.floor(random() * pace.length)] ?? 0;
    }
    took.push(workdays);
  }
  took.sort((a, b) => a - b);
  // O dia útil de número N, contando de hoje (hoje conta se ainda é dia útil).
  const dates = new Map<number, string>();
  const dayFor = (workdays: number): string => {
    const known = dates.get(workdays);
    if (known) return known;
    let date = nextWorkday(now, true);
    for (let step = 1; step < workdays; step += 1) date = nextWorkday(date);
    const day = toLocalDateString(date);
    dates.set(workdays, day);
    return day;
  };
  const at = (chance: number): string => dayFor(took[Math.min(took.length - 1, Math.ceil(chance * took.length) - 1)]!);
  const byDay = new Map<string, number>();
  for (const workdays of took) {
    const day = dayFor(workdays);
    byDay.set(day, (byDay.get(day) ?? 0) + 1);
  }
  const curve = [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([day, count]) => ({ day, runs: count }));
  const tooFar = took[Math.ceil(0.5 * took.length) - 1]! >= MAX_WORKDAYS;
  return { ...base, curve, ...(tooFar ? { noPace: true } : { p50: at(0.5), p85: at(0.85), p95: at(0.95) }) };
}

/** Os cards de ponta: os que não têm filho na lista (a Feature e as histórias com tarefas dentro não contam duas vezes). */
export function leavesOf<T extends { id: number; parentId?: number }>(items: readonly T[]): T[] {
  const parents = new Set(items.flatMap((item) => (item.parentId === undefined ? [] : [item.parentId])));
  return items.filter((item) => !parents.has(item.id));
}

/** O que a tela recebe: a previsão, de quem é o que falta e de onde veio o ritmo. */
export interface CardForecast {
  card: ForecastData['card'];
  /** Quando o Azure foi lido. */
  readAt: string;
  forecast: Forecast;
  /** Os cards que faltam, por pessoa ('' é sem ninguém). */
  people: Array<{ name: string; count: number }>;
  /** Quantos cards o time fechou no período do ritmo. */
  closedInPace: number;
  days: number;
}
