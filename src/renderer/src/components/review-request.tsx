import { FilteredFindings } from '@/components/review-findings';
import { ExternalLink, LoaderCircle, Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import type { AiReviewVerdict, ReviewRequest } from '@shared/domain/model';
import { timeAgo } from '@shared/presentation/format/dates';
import { Explain } from '@/components/explain';
import { ReviewVoteButtons } from '@/components/review-vote';
import { Button, Disclosure, Pill, ToneIcon } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * Um pull request de um colega que espera a pessoa: o que muda, o que a IA
 * achou (com "Revisar com IA"), o voto e "Explica pra mim". Aparece na lista
 * "PRs para revisar" da Sala, atrás do número.
 */

const VERDICT_TONE: Record<AiReviewVerdict, Tone> = { approve: 'ok', attention: 'warn', blocking: 'danger' };

/** Um pull request de um colega: o que muda, o que a IA achou, e os botões para revisar. */
export function ReviewItem({ request }: { request: ReviewRequest }): ReactNode {
  const { api, features, now } = useApp();
  const r = t.reviewRequests;
  const ai = request.ai;
  const outdated = ai?.status === 'done' && ai.commit !== undefined && request.commit !== undefined && ai.commit !== request.commit;
  const canAsk = features.ai && ai?.status !== 'running';
  return (
    <article className="flex flex-col gap-2 py-3">
      <header className="flex min-w-0 flex-col">
        <h3 className="font-sans font-medium">
          <a href={request.url} target="_blank" rel="noreferrer" className="hover:underline">
            {request.title}
          </a>
        </h3>
        <p className="text-caption text-muted-foreground">
          {request.repository} · {r.by(request.author, timeAgo(request.createdAt, now))} · {r.branches(request.source, request.target)}
        </p>
      </header>
      {request.vote === 'waiting' ? <p className="text-caption text-muted-foreground">{r.waitingAuthor}</p> : null}
      {request.vote === 'suggestions' ? <p className="text-caption text-muted-foreground">{r.suggestions}</p> : null}
      <div aria-live="polite" className="flex flex-col gap-1.5">
        {ai?.status === 'running' ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle aria-hidden className="size-4 animate-spin text-primary" />
            {ai.progress ?? r.reading}
          </p>
        ) : ai?.status === 'done' && ai.verdict ? (
          <>
            <p>
              <Pill tone={VERDICT_TONE[ai.verdict]}>{r.verdict[ai.verdict]}</Pill>
            </p>
            {ai.summary ? <p className="text-sm">{ai.summary}</p> : null}
            {ai.findings && ai.findings.length > 0 ? (
              <Disclosure summary={r.findings(ai.findings.length)}>
                <FilteredFindings findings={ai.findings} repositories={[request.repository]}>
                  {(shown) => (
                    <ul className="flex flex-col gap-1.5">
                      {shown.map((finding) => (
                        <li key={`${finding.path ?? ''}-${finding.text}`} className="flex items-start gap-1.5">
                          <ToneIcon tone={finding.severity === 'blocker' ? 'danger' : finding.severity === 'warning' ? 'warn' : 'info'} className="mt-0.5 size-3.5 shrink-0" />
                          <span>
                            {finding.text}
                            {finding.path ? <span className="block font-mono text-caption text-muted-foreground">{`${finding.path}${finding.line ? `:${finding.line}` : ''}`}</span> : null}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </FilteredFindings>
              </Disclosure>
            ) : null}
            {outdated ? <p className="text-caption text-muted-foreground">{r.outdated}</p> : null}
          </>
        ) : ai?.status === 'failed' && ai.problem ? (
          <p className="text-sm text-muted-foreground">{ai.problem}</p>
        ) : null}
      </div>
      <ReviewVoteButtons request={request} />
      <footer className="flex flex-wrap items-center gap-2">
        {canAsk && (!ai || ai.status === 'failed' || outdated) ? (
          <Button size="sm" variant="primary" icon={<Sparkles aria-hidden className="size-4" />} aria-label={r.reviewNamed(request.title)} onClick={() => void api.reviewWithAi(request.id)}>
            {r.review}
          </Button>
        ) : null}
        {canAsk && ai?.status === 'done' && !outdated ? (
          <Button size="sm" variant="ghost" onClick={() => void api.reviewWithAi(request.id)}>
            {r.again}
          </Button>
        ) : null}
        <a
          href={request.url}
          target="_blank"
          rel="noreferrer"
          aria-label={r.openNamed(request.title)}
          className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
        >
          {r.open}
          <ExternalLink aria-hidden className="size-3.5" />
        </a>
        <Explain
          target={{
            kind: 'pull-request',
            repository: request.repository,
            id: request.pullRequestId,
            title: request.title,
            source: request.source,
            target: request.target,
            ...(request.description ? { description: request.description } : {}),
          }}
        />
      </footer>
    </article>
  );
}
