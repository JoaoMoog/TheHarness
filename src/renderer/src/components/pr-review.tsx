import { ExternalLink, RefreshCw, ScanSearch } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { Snapshot } from '@shared/contracts/api';
import type { AiReviewSeverity, AiReviewVerdict, EnvironmentId, Promotion, Task } from '@shared/domain/model';
import { timeAgo } from '@shared/presentation/format/dates';
import { findingCounts } from '@shared/domain/review/pr-review';
import { Button, Panel, PanelHeader, Pill } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { Explain } from '@/components/explain';
import { FilteredFindings } from '@/components/review-findings';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * A revisão da IA do pull request de cada subida: o que ela achou, os links
 * para os pull requests (onde o mesmo texto está comentado) e, quando ela
 * segurou a subida, as duas saídas: revisar de novo depois de corrigir, ou
 * subir mesmo assim.
 */

export const VERDICT_TONE: Record<AiReviewVerdict, Tone> = { approve: 'ok', attention: 'warn', blocking: 'danger' };
const SEVERITY_TONE: Record<AiReviewSeverity, Tone> = { blocker: 'danger', warning: 'warn', suggestion: 'neutral' };

const REVIEWED: readonly EnvironmentId[] = ['dev', 'hml'];

/** As subidas desta tarefa que têm uma revisão da IA, da mais adiante para trás. */
export function reviewedPromotions(task: Task): Array<{ environment: EnvironmentId; promotion: Promotion }> {
  return [...REVIEWED]
    .reverse()
    .flatMap((environment) => (task.promotions[environment].aiReview ? [{ environment, promotion: task.promotions[environment] }] : []));
}

/** De qual branch para qual o pull request de uma subida vai: a da tarefa para a do ambiente. */
function promotionBranches(snapshot: Snapshot, task: Task, environment: EnvironmentId, name: string): { source: string; target: string } | null {
  const repository = snapshot.repositories.find((candidate) => candidate.name === name);
  const source = task.repositories.find((entry) => entry.repositoryId === repository?.id)?.branch;
  const target = repository?.environmentBranches[environment];
  return source && target ? { source, target } : null;
}

function OneReview({ task, environment, promotion }: { task: Task; environment: EnvironmentId; promotion: Promotion }): ReactNode {
  const { api, notify, now, snapshot } = useApp();
  const [busy, setBusy] = useState(false);
  const review = promotion.aiReview!;
  const r = t.prReview;
  const counts = findingCounts(review.findings);
  const blocked = promotion.status === 'review-blocked';

  async function act(what: () => Promise<void>, said: string): Promise<void> {
    setBusy(true);
    try {
      await what();
      notify(said);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby={`pr-review-${environment}`} className="flex min-w-0 flex-col gap-3">
      <h3 id={`pr-review-${environment}`} className="flex flex-wrap items-center gap-2 font-semibold">
        {r.to(t.environment[environment])}
        {review.status === 'done' && review.verdict ? <Pill tone={VERDICT_TONE[review.verdict]}>{r.verdict[review.verdict]}</Pill> : null}
        {review.finishedAt ? <span className="text-caption font-normal text-muted-foreground">{timeAgo(review.finishedAt, now)}</span> : null}
      </h3>

      {review.status === 'running' ? (
        <p className="inline-flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
          <RefreshCw aria-hidden className="size-4 shrink-0 animate-spin" />
          {review.progress ?? r.running}
        </p>
      ) : null}

      {review.status === 'failed' ? (
        <p className="rounded-md bg-warning-soft px-3.5 py-2.5 text-sm">
          {review.problem ? `${t.agentWork.problem[review.problem]} ` : `${r.stopped} `}
          {promotion.status === 'reviewing' ? null : r.failed}
        </p>
      ) : null}

      {review.status === 'done' ? (
        <>
          {review.summary ? <p>{review.summary}</p> : null}
          <p className="text-sm text-muted-foreground">
            {[review.changedFiles !== undefined ? r.files(review.changedFiles) : '', r.counts(counts.blocker, counts.warning, counts.suggestion) || r.noFindings]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {review.findings.length > 0 ? (
            <FilteredFindings findings={review.findings} repositories={(promotion.pullRequests ?? []).map((pr) => pr.repository)}>
              {(shown) => (
                <ul className="flex flex-col gap-2 text-sm" aria-label={r.findingsTitle}>
                  {shown.map((finding, index) => (
                    <li key={index} className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                      <Pill tone={SEVERITY_TONE[finding.severity]}>{r.severity[finding.severity]}</Pill>
                      {finding.repository || finding.path ? (
                        <code className="rounded bg-muted px-1 py-0.5 text-caption [overflow-wrap:anywhere]">
                          {[finding.repository, finding.path].filter(Boolean).join('/')}
                          {finding.line ? `:${finding.line}` : ''}
                        </code>
                      ) : null}
                      <span className="min-w-0 flex-1 basis-60">{finding.text}</span>
                    </li>
                  ))}
                </ul>
              )}
            </FilteredFindings>
          ) : null}
          {review.overriddenAt ? <p className="text-sm text-muted-foreground">{r.overridden}</p> : null}
        </>
      ) : null}

      {blocked ? <p className="rounded-md bg-destructive-soft px-3.5 py-2.5 text-sm">{r.held}</p> : null}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {(promotion.pullRequests ?? []).map((pr) => {
          const branches = promotionBranches(snapshot, task, environment, pr.repository);
          return (
            <span key={pr.repository} className="contents">
              <a href={pr.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
                {r.openPr(pr.repository)}
                <ExternalLink aria-hidden className="size-3.5" />
              </a>
              {branches ? <Explain target={{ kind: 'pull-request', repository: pr.repository, id: pr.id, title: task.title, ...branches }} /> : null}
            </span>
          );
        })}
        <span className="flex-1" />
        {blocked ? (
          <Button size="sm" variant="secondary" busy={busy} onClick={() => void act(() => api.promoteAnyway(task.id, environment), r.wentAnyway)}>
            {r.goAnyway}
          </Button>
        ) : null}
        {review.status !== 'running' && (blocked || promotion.status === 'pr-open') ? (
          <Button
            size="sm"
            variant={blocked ? 'primary' : 'ghost'}
            icon={<ScanSearch aria-hidden className="size-4" />}
            onClick={() => void act(() => api.reviewPromotionAgain(task.id, environment), r.reviewingAgain)}
          >
            {r.reviewAgain}
          </Button>
        ) : null}
      </div>
    </section>
  );
}

export function PrReviewPanel({ task }: { task: Task }): ReactNode {
  const reviewed = reviewedPromotions(task);
  if (reviewed.length === 0) return null;
  return (
    <Panel aria-labelledby="pr-review-title">
      <PanelHeader title={t.prReview.title} id="pr-review-title" />
      <div className="flex flex-col gap-6 px-5 pb-5">
        <p className="text-sm text-muted-foreground">{t.prReview.intro}</p>
        {reviewed.map(({ environment, promotion }) => (
          <OneReview key={environment} task={task} environment={environment} promotion={promotion} />
        ))}
      </div>
    </Panel>
  );
}
