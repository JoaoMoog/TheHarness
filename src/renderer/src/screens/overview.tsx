import { ChevronRight, ExternalLink, LoaderCircle, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Snapshot } from '@shared/contracts/api';
import type { AiReviewVerdict, ReviewRequest } from '@shared/domain/model';
import { longDate, timeAgo } from '@shared/presentation/format/dates';
import { buildOverview } from '@shared/domain/tasks/overview';
import type { Overview } from '@shared/domain/tasks/overview';
import { waitingReviews } from '@shared/domain/review/review-requests';
import { attentionLine, attentionTone } from '@/components/attention';
import { Board, RefreshCards } from '@/components/board';
import { EnvironmentStrip } from '@/components/environment-strip';
import { Explain } from '@/components/explain';
import { QuickCapture } from '@/components/capture';
import { News } from '@/components/news';
import { NowCard } from '@/components/now';
import { OpenPendingList } from '@/components/pending';
import { Button, Disclosure, EmptyNote, Panel, Pill, ScreenHeader, ToneIcon } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';

/**
 * Hoje: a única tela do dia a dia. No alto, a tarefa atual e onde anotar um
 * pedido; logo abaixo, o que precisa da pessoa e as pendências; embaixo, o
 * quadro inteiro, dos pedidos soltos até o que está pronto para produção.
 */

/** Quantas linhas o "Precisa de você" mostra antes de oferecer ver o resto: poucas, para as primeiras contarem. */
const ATTENTION_AT_A_GLANCE = 3;

function SectionHeader({ id, title, count }: { id: string; title: string; count?: number }): ReactNode {
  return (
    <header className="flex min-h-14 flex-wrap items-center gap-x-2.5 gap-y-1 px-5 pt-1">
      <h2 id={id} className="font-heading text-base font-semibold">
        {title}
      </h2>
      {count === undefined ? null : <span className="inline-grid h-5 min-w-5 place-items-center rounded-full bg-muted px-1.5 text-xs font-medium text-muted-foreground tabular-nums">{count}</span>}
    </header>
  );
}

function Attention({ overview, snapshot, now }: { overview: Overview; snapshot: Snapshot; now: Date }): ReactNode {
  const [showAll, setShowAll] = useState(false);
  const lines = overview.attention.flatMap((item) => {
    const line = attentionLine(item, snapshot, now);
    return line ? [{ ...line, tone: attentionTone(item) }] : [];
  });
  const shown = showAll ? lines : lines.slice(0, ATTENTION_AT_A_GLANCE);
  const hidden = lines.length - shown.length;

  return (
    <Panel aria-labelledby="attention-title">
      <SectionHeader id="attention-title" title={t.overview.attention.title} count={lines.length} />
      {lines.length === 0 ? (
        <EmptyNote>{t.overview.attention.empty}</EmptyNote>
      ) : (
        <>
          <ul className="divide-y divide-border">
            {shown.map((line) => (
              <li key={`${line.title}-${line.reason}`}>
                <a href={hrefFor(line.to)} className="flex items-center gap-3 px-5 py-3 hover:bg-muted">
                  <ToneIcon tone={line.tone} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium">{line.title}</span>
                    <span className="text-sm text-muted-foreground">{line.reason}</span>
                  </span>
                  <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                </a>
              </li>
            ))}
          </ul>
          {lines.length > ATTENTION_AT_A_GLANCE ? (
            <p className="border-t border-border px-3 py-2">
              <Button variant="ghost" size="sm" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
                {showAll ? t.overview.attention.less : t.overview.attention.more(hidden)}
              </Button>
            </p>
          ) : (
            <div className="pb-2" />
          )}
        </>
      )}
    </Panel>
  );
}

function Pending({ overview, systemId }: { overview: Overview; systemId: string | null }): ReactNode {
  return (
    <Panel aria-labelledby="pending-title">
      <SectionHeader id="pending-title" title={t.pending.title} count={overview.pending.length} />
      <OpenPendingList systemId={systemId} />
    </Panel>
  );
}

const VERDICT_TONE: Record<AiReviewVerdict, Tone> = { approve: 'ok', attention: 'warn', blocking: 'danger' };

/** Um pull request de um colega: o que muda, o que a IA achou, e os botões para revisar. */
function ReviewItem({ request }: { request: ReviewRequest }): ReactNode {
  const { api, features, now } = useApp();
  const r = t.reviewRequests;
  const ai = request.ai;
  const outdated = ai?.status === 'done' && ai.commit !== undefined && request.commit !== undefined && ai.commit !== request.commit;
  const canAsk = features.ai && ai?.status !== 'running';
  return (
    <article className="flex flex-col gap-2 px-5 py-3.5">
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
                <ul className="flex flex-col gap-1.5">
                  {ai.findings.map((finding) => (
                    <li key={`${finding.path ?? ''}-${finding.text}`} className="flex items-start gap-1.5">
                      <ToneIcon tone={finding.severity === 'blocker' ? 'danger' : finding.severity === 'warning' ? 'warn' : 'info'} className="mt-0.5 size-3.5 shrink-0" />
                      <span>
                        {finding.text}
                        {finding.path ? <span className="block font-mono text-caption text-muted-foreground">{`${finding.path}${finding.line ? `:${finding.line}` : ''}`}</span> : null}
                      </span>
                    </li>
                  ))}
                </ul>
              </Disclosure>
            ) : null}
            {outdated ? <p className="text-caption text-muted-foreground">{r.outdated}</p> : null}
          </>
        ) : ai?.status === 'failed' && ai.problem ? (
          <p className="text-sm text-muted-foreground">{ai.problem}</p>
        ) : null}
      </div>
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

/** "Para revisar": os pull requests de colegas que esperam você, o mais antigo primeiro. */
function Reviews({ snapshot, systemId }: { snapshot: Snapshot; systemId: string | null }): ReactNode {
  const requests = waitingReviews(snapshot, systemId);
  return (
    <Panel aria-labelledby="reviews-title">
      <SectionHeader id="reviews-title" title={t.reviewRequests.title} count={requests.length} />
      {requests.length === 0 ? (
        <EmptyNote>{t.reviewRequests.empty}</EmptyNote>
      ) : (
        <ul className="divide-y divide-border pb-2">
          {requests.map((request) => (
            <li key={request.id}>
              <ReviewItem request={request} />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function OverviewScreen(): ReactNode {
  const { snapshot, features, now, systemId } = useApp();
  const overview = useMemo(() => buildOverview(snapshot, now, systemId), [snapshot, now, systemId]);
  const readAt = snapshot.connections.find((connection) => connection.id === 'azure')?.cardsReadAt;

  return (
    <>
      <ScreenHeader
        title={t.overview.title}
        intro={
          <>
            {longDate(now)}
            {/* Quando os cards foram lidos do Azure pela última vez, onde há cards. */}
            {features.cards && readAt ? <span className="block text-caption">{t.cards.checked(timeAgo(readAt, now))}</span> : null}
          </>
        }
        actions={features.cards ? <RefreshCards /> : undefined}
      />
      <EnvironmentStrip />
      <News />
      <NowCard />
      <QuickCapture />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-6">
          <Attention overview={overview} snapshot={snapshot} now={now} />
          {/* Os pull requests de colegas só existem com o Azure conectado. */}
          {features.azure ? <Reviews snapshot={snapshot} systemId={systemId} /> : null}
        </div>
        <Pending overview={overview} systemId={systemId} />
      </div>
      <Board />
    </>
  );
}
