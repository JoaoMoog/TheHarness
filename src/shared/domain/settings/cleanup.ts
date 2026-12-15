import { calendarDaysBetween, parseLocalDate } from '../../kernel/time';
import { APP_FUNCTION_IDS } from './functions';
import type { AppFunctionId } from './functions';

/**
 * "Limpeza sugerida" (0.47.0): o app fica do tamanho do uso de cada pessoa.
 * O Maestro anota, neste computador, o dia em que cada função foi usada (a tela
 * aberta, um clique no bloco da Sala, o modal aberto). Quando alguma não é usada
 * há 14 dias, ele sugere esconder, no máximo uma vez por semana. Só sugere:
 * quem esconde é a pessoa, com um clique, e tudo volta em "O que eu vejo".
 */

/** Dias sem uso para a sugestão aparecer. */
export const UNUSED_DAYS = 14;
/** Depois de "Manter", a mesma função só volta a ser sugerida depois disso. */
export const KEPT_DAYS = 60;
/** Depois de qualquer resposta, a próxima sugestão espera uma semana. */
export const OFFER_EVERY_DAYS = 7;
/** No máximo três de uma vez: mais que isso vira uma lista para ler. */
export const OFFER_SIZE = 3;

/**
 * Nunca sugeridas: os erros em produção (esconder seria perder um alarme) e a
 * voz (não tem lugar na tela para contar o uso).
 */
export const NEVER_SUGGEST: ReadonlySet<AppFunctionId> = new Set(['incidents', 'voice']);

export interface FunctionUsage {
  /** Desde quando o app conta o uso (YYYY-MM-DD). Antes disso, nada é sugerido. */
  since: string;
  /** O último dia em que cada função foi usada. */
  used: Partial<Record<AppFunctionId, string>>;
  /** O dia em que a pessoa escolheu manter a função, quando ela foi sugerida. */
  kept: Partial<Record<AppFunctionId, string>>;
  /** O dia da última resposta a uma sugestão (esconder ou manter). */
  answered?: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (value: unknown): value is string => typeof value === 'string' && DAY.test(value);

function days(record: unknown): Partial<Record<AppFunctionId, string>> {
  if (!record || typeof record !== 'object') return {};
  const out: Partial<Record<AppFunctionId, string>> = {};
  for (const id of APP_FUNCTION_IDS) {
    const value = (record as Record<string, unknown>)[id];
    if (isDay(value)) out[id] = value;
  }
  return out;
}

/** Lê o que foi guardado, venha como vier; sem nada, começa a contar hoje. */
export function normalizeUsage(stored: unknown, today: string): FunctionUsage {
  const raw = stored && typeof stored === 'object' ? (stored as Record<string, unknown>) : {};
  return {
    since: isDay(raw['since']) ? raw['since'] : today,
    used: days(raw['used']),
    kept: days(raw['kept']),
    ...(isDay(raw['answered']) ? { answered: raw['answered'] } : {}),
  };
}

/** A função foi usada hoje. */
export function markUsed(usage: FunctionUsage, id: AppFunctionId, today: string): FunctionUsage {
  return usage.used[id] === today ? usage : { ...usage, used: { ...usage.used, [id]: today } };
}

const daysSince = (from: string, today: string): number => calendarDaysBetween(parseLocalDate(from), parseLocalDate(today));

/** Há quantos dias a função não é usada (contando desde que o app começou a contar). */
export function idleDays(usage: FunctionUsage, id: AppFunctionId, today: string): number {
  const last = usage.used[id];
  const from = last && last > usage.since ? last : usage.since;
  return daysSince(from, today);
}

/**
 * O que sugerir esconder hoje, entre as funções que estão à vista (`shown`):
 * as paradas há 14 dias, as mais paradas primeiro. Vazio quando ainda não deu
 * uma semana da última resposta.
 */
export function cleanupOffer(usage: FunctionUsage, shown: readonly AppFunctionId[], today: string): AppFunctionId[] {
  if (usage.answered && daysSince(usage.answered, today) < OFFER_EVERY_DAYS) return [];
  return shown
    .filter((id) => !NEVER_SUGGEST.has(id))
    .filter((id) => {
      const kept = usage.kept[id];
      return !kept || daysSince(kept, today) >= KEPT_DAYS;
    })
    .map((id) => ({ id, idle: idleDays(usage, id, today) }))
    .filter((each) => each.idle >= UNUSED_DAYS)
    .sort((a, b) => b.idle - a.idle || APP_FUNCTION_IDS.indexOf(a.id) - APP_FUNCTION_IDS.indexOf(b.id))
    .slice(0, OFFER_SIZE)
    .map((each) => each.id);
}

/** A resposta da pessoa: "Manter" anota o dia em cada uma; as duas respostas seguram a próxima sugestão por uma semana. */
export function answerOffer(usage: FunctionUsage, offered: readonly AppFunctionId[], answer: 'hide' | 'keep', today: string): FunctionUsage {
  const kept = answer === 'keep' ? Object.fromEntries(offered.map((id) => [id, today])) : {};
  return { ...usage, kept: { ...usage.kept, ...kept }, answered: today };
}
