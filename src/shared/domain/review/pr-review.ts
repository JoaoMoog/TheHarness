import type { AiReviewFinding, AiReviewSeverity, AiReviewVerdict, PromotionReview } from '../model';
import { t } from '../../presentation/textos';
import { cleanText, compact, isRecord, jsonIn, plainRepositoryPath } from '../checkin/answers';
import { redactSecrets } from '../../kernel/redact';

/**
 * As regras da revisão da IA antes de uma subida: o que fazer com o resultado
 * (segurar ou deixar juntar), o que a IA respondeu, conferido como nos outros
 * agentes, e o comentário que vai para o pull request no Azure DevOps.
 */

/** "bloquear": um problema sério segura o pull request; "avisar": só comenta; "desligada": não revisa. */
export type ReviewMode = 'bloquear' | 'avisar' | 'desligada';
export const REVIEW_MODES: readonly ReviewMode[] = ['bloquear', 'avisar', 'desligada'];

export function reviewModeOf(value: string | undefined): ReviewMode {
  return REVIEW_MODES.find((mode) => mode === value?.trim().toLowerCase()) ?? 'bloquear';
}

/** A revisão segura a subida só quando acha um problema sério e a pessoa quer que segure. */
export function reviewHolds(verdict: AiReviewVerdict, mode: ReviewMode): boolean {
  return mode === 'bloquear' && verdict === 'blocking';
}

/** O diff que vai inteiro para a IA; o que passar disso ela lê pelos arquivos. */
export const MAX_DIFF_CHARS = 120_000;

/** Corta o diff num tamanho que a IA lê de uma vez, no fim de uma linha. */
export function trimDiff(diff: string, max = MAX_DIFF_CHARS): { diff: string; truncated: boolean } {
  if (diff.length <= max) return { diff, truncated: false };
  const cut = diff.lastIndexOf('\n', max);
  return { diff: diff.slice(0, cut > 0 ? cut : max), truncated: true };
}

const VERDICTS: readonly AiReviewVerdict[] = ['approve', 'attention', 'blocking'];
const SEVERITIES: readonly AiReviewSeverity[] = ['blocker', 'warning', 'suggestion'];
const MAX_TEXT = 1500;
const MAX_LINE = 600;
const MAX_FINDINGS = 25;

const said = (value: unknown, max: number): string => redactSecrets(cleanText(value, max));

/**
 * O que a IA respondeu, conferido: repositórios conhecidos, caminhos simples,
 * nada que pareça um segredo. O veredito nunca é mais brando que os achados:
 * um achado que bloqueia faz a revisão bloquear.
 */
export function readReviewAnswer(raw: unknown, repositories: readonly string[]): Omit<ReviewAnswer, 'credits' | 'model'> | null {
  const answer = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (!isRecord(answer)) return null;
  const told = VERDICTS.find((each) => each === answer['verdict']);
  const summary = said(answer['summary'], MAX_TEXT);
  if (!told || !summary) return null;
  const known = new Set(repositories);
  const findings = (Array.isArray(answer['findings']) ? answer['findings'] : [])
    .flatMap((item): AiReviewFinding[] => {
      if (!isRecord(item)) return [];
      const text = said(item['text'], MAX_LINE);
      const severity = SEVERITIES.find((each) => each === item['severity']);
      if (!text || !severity) return [];
      const repository = typeof item['repository'] === 'string' && known.has(item['repository']) ? item['repository'] : undefined;
      const line = Number.isInteger(item['line']) && (item['line'] as number) > 0 ? (item['line'] as number) : undefined;
      return [compact({ severity, text, repository, path: plainRepositoryPath(item['path']), line })];
    })
    .sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity))
    .slice(0, MAX_FINDINGS);
  const verdict: AiReviewVerdict = findings.some((finding) => finding.severity === 'blocker')
    ? 'blocking'
    : told === 'blocking' || (told === 'approve' && findings.some((finding) => finding.severity === 'warning'))
      ? 'attention'
      : told;
  return { verdict, summary, findings };
}

const MARK: Record<AiReviewSeverity, string> = { blocker: '⛔', warning: '⚠️', suggestion: '💡' };
const HEADLINE: Record<AiReviewVerdict, string> = { approve: '✅', attention: '⚠️', blocking: '⛔' };

/** Onde fica um achado: `caminho:linha`, quando a IA disse. */
function placeOf(finding: Pick<AiReviewFinding, 'path' | 'line'>): string {
  if (!finding.path) return '';
  return `\`${finding.path}${finding.line ? `:${finding.line}` : ''}\` — `;
}

/**
 * O comentário do pull request de um repositório: o veredito, o resumo e os
 * achados daquele repositório (e os que não dizem de qual são). Markdown, que
 * o Azure DevOps mostra formatado.
 */
export function reviewComment(
  review: Pick<PromotionReview, 'verdict' | 'summary' | 'findings' | 'model'>,
  repository: string,
  environment: string,
  holds: boolean,
  /** Outra última linha, para um pull request que não é de subida (o da correção de um build). */
  footer?: string,
): string {
  const r = t.prReview;
  const verdict = review.verdict ?? 'attention';
  const mine = review.findings.filter((finding) => !finding.repository || finding.repository === repository);
  return [
    `### ${HEADLINE[verdict]} ${r.commentTitle}: ${r.verdict[verdict]}`,
    '',
    review.summary ?? '',
    ...(mine.length > 0 ? ['', `**${r.findingsTitle}**`, '', ...mine.map((finding) => `- ${MARK[finding.severity]} ${placeOf(finding)}${finding.text}`)] : []),
    '',
    `_${footer ?? r.commentFooter(environment, review.model, holds)}_`,
  ].join('\n');
}

/** Quantos achados de cada tipo, para uma linha curta na tela. */
export function findingCounts(findings: readonly AiReviewFinding[]): Record<AiReviewSeverity, number> {
  const counts: Record<AiReviewSeverity, number> = { blocker: 0, warning: 0, suggestion: 0 };
  for (const finding of findings) counts[finding.severity]++;
  return counts;
}

export interface ReviewAnswer {
  verdict: 'approve' | 'attention' | 'blocking';
  summary: string;
  findings: Array<{ severity: 'blocker' | 'warning' | 'suggestion'; text: string; repository?: string; path?: string; line?: number }>;
  credits: number;
  model: string;
}
