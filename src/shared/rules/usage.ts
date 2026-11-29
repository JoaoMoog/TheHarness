import type { AiUsage } from '../domain';

/**
 * O que o Automático gasta. Além do limite que cada execução tem, ele tem um
 * limite por dia (COPILOT_LIMITE_DIA), contado no calendário deste computador.
 * O que a pessoa pede com um clique não conta para esse limite.
 */

/** O dia em que os créditos são contados ("2026-11-25"), no calendário deste computador. */
export const dayOf = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** Créditos que o Automático gastou hoje. O que ele gastou num dia anterior não conta mais. */
export function automaticUsedToday(usage: AiUsage, now: Date): number {
  return usage.automatic?.day === dayOf(now) ? usage.automatic.used : 0;
}

/** Conta o que um passo automático gastou hoje. O total do mês é contado onde os créditos são informados. */
export function withAutomaticCredits(usage: AiUsage, credits: number, now: Date): AiUsage {
  const spent = Math.ceil(Math.max(0, Number.isFinite(credits) ? credits : 0));
  return { ...usage, automatic: { day: dayOf(now), used: automaticUsedToday(usage, now) + spent } };
}
