import type { Variable } from '../connections/model';
import { variableValue } from '../connections/variables';
import { toLocalDateString } from '../../kernel/time';
import type { SpendDay } from './spend-log';

/**
 * Um orçamento só para a IA (0.36.0): a pessoa diz quanto a IA pode gastar por
 * mês, em dólares (IA_ORCAMENTO_MES), e o resto sai dele.
 *
 * - O limite do dia do Automático é o que sobra do mês, dividido pelos dias
 *   úteis que faltam (hoje incluído). Ele é calculado com o que foi gasto até
 *   ontem, para não encolher a cada passo do dia.
 * - Gastou o mês inteiro: o Automático pausa até o mês virar (ou o orçamento
 *   subir). O que a pessoa pede com um clique continua funcionando.
 * - COPILOT_LIMITE_DIA, quando a pessoa deu um em Avançado, ainda vale como
 *   teto: o menor dos dois manda.
 *
 * Sem orçamento (0 ou vazio), tudo é como antes: o limite do dia de Avançado,
 * ou 100 créditos.
 */

/** 1 crédito do Copilot vale US$ 0,01. */
export const CREDITS_PER_DOLLAR = 100;

/** O orçamento da IA por mês, em dólares (IA_ORCAMENTO_MES). 0 ou vazio: sem orçamento. */
export function monthlyBudget(snapshot: { variables: readonly Variable[] }): number | undefined {
  const value = Number(variableValue(snapshot.variables, 'IA_ORCAMENTO_MES'));
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

/** Os dias úteis (segunda a sexta) de hoje até o fim do mês. Num fim de semana, hoje conta como um. */
export function workdaysLeft(now: Date): number {
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  let count = 0;
  for (let day = now.getDate(); day <= last; day += 1) {
    const weekday = new Date(now.getFullYear(), now.getMonth(), day).getDay();
    if (weekday !== 0 && weekday !== 6) count += 1;
  }
  return Math.max(1, count);
}

/** Créditos gastos no mês de `now`, por todo mundo (Automático e cliques), do livro-caixa. `beforeToday` deixa hoje de fora. */
export function monthCredits(log: readonly SpendDay[] | undefined, now: Date, beforeToday = false): number {
  const today = toLocalDateString(now);
  const month = today.slice(0, 7);
  return (log ?? []).reduce((sum, day) => (day.day.startsWith(month) && (!beforeToday || day.day < today) ? sum + day.credits : sum), 0);
}

export interface MonthAllowance {
  /** O orçamento do mês, em créditos. */
  budget: number;
  /** O que já foi gasto no mês, em créditos. */
  spent: number;
  /** O que o dia de hoje pode gastar, em créditos: o que sobrava ontem dividido pelos dias úteis que faltam. */
  daily: number;
  /** O mês inteiro já foi gasto: o Automático para. */
  over: boolean;
}

/** O que o orçamento do mês deixa para hoje. `undefined` sem orçamento. */
export function monthAllowance(snapshot: { variables: readonly Variable[]; spendLog?: readonly SpendDay[] }, now: Date): MonthAllowance | undefined {
  const dollars = monthlyBudget(snapshot);
  if (dollars === undefined) return undefined;
  const budget = Math.round(dollars * CREDITS_PER_DOLLAR);
  const spent = monthCredits(snapshot.spendLog, now);
  const before = monthCredits(snapshot.spendLog, now, true);
  const daily = Math.max(0, Math.floor((budget - before) / workdaysLeft(now)));
  return { budget, spent, daily, over: spent >= budget };
}
