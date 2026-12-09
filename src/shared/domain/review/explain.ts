import type { ExplainLevel, ExplainTarget, Explanation } from '../model';
import { cleanText, isRecord, jsonIn } from '../checkin/answers';
import { redactSecrets } from '../../kernel/redact';

/**
 * "Explica pra mim": a chave de cada pedido e a resposta da IA, conferida
 * antes de aparecer. O que vai para a IA é montado em `application/review/explain`.
 */

/** Quantas explicações ficam na memória: as mais antigas saem. */
export const MAX_EXPLANATIONS = 40;

const MAX_SUMMARY = 500;
const MAX_ITEM = 300;
const MAX_IMPACT = 500;
const MAX_CHANGES = 6;
const MAX_WATCH = 3;
const LEVELS: readonly ExplainLevel[] = ['low', 'medium', 'high'];

/** Uma chave por coisa explicada: o mesmo commit em duas telas é a mesma explicação. */
export function explainKey(target: ExplainTarget): string {
  if (target.kind === 'commit') return `commit:${target.repository}:${target.sha}`;
  if (target.kind === 'pull-request') return `pr:${target.repository}#${target.id}`;
  return `failure:${target.runId}`;
}

const said = (value: unknown, max: number): string => redactSecrets(cleanText(value, max, { oneLine: true }));

function list(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => said(item, MAX_ITEM)).filter(Boolean).slice(0, max);
}

/** A resposta da IA, conferida: um resumo é obrigatório; o resto vem quando faz sentido. */
export function readExplainAnswer(raw: unknown): Pick<Explanation, 'summary' | 'changes' | 'impact' | 'level' | 'watch'> | null {
  const answer = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (!isRecord(answer)) return null;
  const summary = said(answer['summary'], MAX_SUMMARY);
  if (!summary) return null;
  const impact = said(answer['impact'], MAX_IMPACT);
  const level = LEVELS.find((each) => each === answer['level']);
  return {
    summary,
    changes: list(answer['changes'], MAX_CHANGES),
    ...(impact ? { impact } : {}),
    ...(level ? { level } : {}),
    watch: list(answer['watch'], MAX_WATCH),
  };
}

/** Põe (ou troca) a explicação, a mais nova primeiro, sem passar do limite. */
export function withExplanation(list: readonly Explanation[] | undefined, next: Explanation): Explanation[] {
  return [next, ...(list ?? []).filter((each) => each.key !== next.key)].slice(0, MAX_EXPLANATIONS);
}
