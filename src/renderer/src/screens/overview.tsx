import { ExternalLink, LoaderCircle, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { AiReviewVerdict, ReviewRequest } from '@shared/domain/model';
import { longDate, timeAgo } from '@shared/presentation/format/dates';
import { isUnder, workTasks } from '@shared/domain/tasks/card-tree';
import { waitingReviews } from '@shared/domain/review/review-requests';
import { Board, RefreshCards } from '@/components/board';
import { EnvironmentStrip } from '@/components/environment-strip';
import { Explain } from '@/components/explain';
import { QuickCapture } from '@/components/capture';
import { ReviewVoteButtons } from '@/components/review-vote';
import { News } from '@/components/news';
import { NowCard } from '@/components/now';
import { FrontsBar } from '@/components/card-tree';
import { Button, Disclosure, EmptyNote, Panel, Pill, ScreenHeader, ToneIcon } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { useApp, useSystemFilter } from '@/lib/app';
import { HelpTip } from '@/components/help';
import { t } from '@/textos';

/**
 * Hoje: a única tela do dia a dia. No alto, a tarefa atual e onde anotar um
 * pedido; embaixo, o quadro inteiro, dos pedidos soltos até o que está pronto
 * para produção, e depois os pull requests de colegas para revisar. O que precisa da pessoa (alertas, pendências, prazos) fica no
 * próprio cartão, e não numa lista à parte; o que é dos ambientes fica na faixa
 * do alto. Acima do quadro, as frentes do Azure (Iniciativa › Épico › Feature)
 * filtram o que aparece.
 */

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

/** "Para revisar": os pull requests de colegas que esperam você, o mais antigo primeiro. */
function Reviews({ requests }: { requests: ReviewRequest[] }): ReactNode {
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
  const inSystem = useSystemFilter();
  const [front, setFront] = useState<number | null>(null);
  const readAt = snapshot.connections.find((connection) => connection.id === 'azure')?.cardsReadAt;
  const reviews = features.azure ? waitingReviews(snapshot, systemId) : [];
  const tasks = useMemo(() => workTasks(snapshot.tasks.filter((task) => inSystem(task.systemId))), [snapshot.tasks, inSystem]);
  // Uma frente que sumiu (o card foi concluído, ou outro sistema foi escolhido) deixa de filtrar.
  const shownFront = front !== null && tasks.some((task) => task.stage !== 'done' && isUnder(task, front)) ? front : null;

  return (
    <>
      <ScreenHeader
        title={t.overview.title}
        help={<HelpTip topic="overview" />}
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
      <FrontsBar tasks={tasks} value={shownFront} onChange={setFront} />
      <Board front={shownFront} />
      {/* Os pull requests de colegas só existem com o Azure conectado. O quadro vem antes: é o trabalho da própria pessoa. */}
      {features.azure ? <Reviews requests={reviews} /> : null}
    </>
  );
}
