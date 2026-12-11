import { ExternalLink, Play } from 'lucide-react';
import { TeamBranchPeek } from '@/components/team';
import { NoticePeek } from './team';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { RoomTarget } from '@shared/domain/control/room';
import { agentBusy } from '@shared/domain/control/room';
import { buildOverview } from '@shared/domain/tasks/overview';
import { waitingReviews } from '@shared/domain/review/review-requests';
import { dayAndTime, timeAgo } from '@shared/presentation/format/dates';
import { taskRoute } from '@shared/contracts/routes';
import type { Route } from '@shared/contracts/routes';
import { attentionLine, attentionTone } from '@/components/attention';
import { Button, CancelButton, Code, EmptyNote, Modal, Pill, ToneIcon, closeDialogThen } from '@/components/kit';
import { RouteLine } from '@/components/journey';
import { RunFailure, RunStatusPill, StageBar } from '@/components/pipeline';
import { ReleaseHealthView } from '@/components/release-health';
import { RequestCard } from '@/components/requests';
import { ReviewVoteButtons, ReviewVotePill } from '@/components/review-vote';
import { useApp } from '@/lib/app';
import { navigate } from '@/lib/router';
import { t } from '@/textos';

/**
 * As janelas da Sala de controle: escolher a pipeline para rodar, e o detalhe
 * de qualquer coisa da tela (uma tarefa, uma execução, uma Subida, um pedido,
 * um commit fora do lugar), por cima, sem sair da Sala.
 */

const p = t.control.peek;

/** Fecha a janela e vai para outra tela do app. */
function GoButton({ to, children }: { to: Route; children: ReactNode }): ReactNode {
  return (
    <Button variant="primary" onClick={(event) => closeDialogThen(event.currentTarget, () => navigate(to))}>
      {children}
    </Button>
  );
}

function OutLink({ href, children }: { href: string; children: ReactNode }): ReactNode {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
      {children}
      <ExternalLink aria-hidden className="size-3.5" />
    </a>
  );
}

/* ------------------------------------------------------------ rodar pipeline */

export function PickPipelineDialog(): ReactNode {
  const { snapshot, close, open, systemId } = useApp();
  const pipelines = snapshot.pipelines.filter((pipeline) => systemId === null || pipeline.systemId === systemId);
  const focus = snapshot.tasks.find((task) => task.id === snapshot.focus?.taskId);
  return (
    <Modal title={t.control.pipelines.title} onClose={close} footer={<CancelButton />}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">{t.control.pipelines.intro}</p>
        {pipelines.length === 0 ? (
          <p>{t.control.pipelines.empty}</p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border">
            {pipelines.map((pipeline) => {
              const system = snapshot.systems.find((each) => each.id === pipeline.systemId);
              const last = snapshot.runs.filter((run) => run.pipelineId === pipeline.id).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
              return (
                <li key={pipeline.id} className="flex items-center gap-3 px-3 py-2.5">
                  <span aria-hidden className="size-2 shrink-0 rounded-full bg-kind-pipeline" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{pipeline.name}</span>
                    <span className="block truncate text-caption text-muted-foreground">{[system?.name, last ? `${t.pipelines.status[last.status]} · ${last.branch}` : null].filter(Boolean).join(' · ')}</span>
                  </span>
                  <Button
                    size="sm"
                    icon={<Play aria-hidden className="size-3.5" />}
                    aria-label={`${t.control.actions.run}: ${pipeline.name}`}
                    onClick={() => open({ kind: 'run', pipelineId: pipeline.id, ...(focus && focus.systemId === pipeline.systemId ? { taskId: focus.id } : {}) })}
                  >
                    {t.control.actions.run}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
}

/* --------------------------------------------------------------- o detalhe */

function TaskPeek({ taskId }: { taskId: string }): ReactNode {
  const { snapshot, now } = useApp();
  const task = snapshot.tasks.find((each) => each.id === taskId);
  if (!task) return null;
  const system = snapshot.systems.find((each) => each.id === task.systemId);
  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="font-heading text-lg font-semibold">
          {task.cardId === undefined ? '' : `#${task.cardId} · `}
          {task.title}
        </p>
        <p className="text-caption text-muted-foreground">{[system?.name, task.requestedBy, timeAgo(task.lastActivityAt, now)].filter(Boolean).join(' · ')}</p>
      </div>
      <RouteLine task={task} now={now} />
      {task.summary ? <p className="text-sm">{task.summary}</p> : null}
      {task.stoppedAt ? (
        <p className="rounded-md border-l-2 border-kind-card bg-muted px-3 py-2 text-sm">
          <strong className="font-semibold">{t.control.tasks.stopped}</strong> {task.stoppedAt.note}
        </p>
      ) : null}
      {task.history.length > 0 ? (
        <ul className="flex flex-col gap-1 text-caption text-muted-foreground">
          {task.history.slice(0, 4).map((entry) => (
            <li key={`${entry.at}-${entry.text}`}>
              <span className="font-mono">{dayAndTime(entry.at, now)}</span> · {entry.text}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function RunPeek({ pipelineId, runId }: { pipelineId: string; runId: string }): ReactNode {
  const { snapshot, now } = useApp();
  const pipeline = snapshot.pipelines.find((each) => each.id === pipelineId);
  const run = snapshot.runs.find((each) => each.id === runId);
  if (!pipeline || !run) return null;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-heading text-lg font-semibold">{pipeline.name}</p>
        <RunStatusPill status={run.status} />
      </div>
      <p className="text-caption text-muted-foreground">
        <Code>{run.branch}</Code> · {run.startedBy} · {timeAgo(run.startedAt, now)}
      </p>
      <StageBar pipeline={pipeline} run={run} />
      <RunFailure run={run} />
      {run.url ? <OutLink href={run.url}>{p.openAzure}</OutLink> : null}
    </div>
  );
}

function ReleasePeek({ releaseId }: { releaseId: string }): ReactNode {
  const { snapshot, now } = useApp();
  const release = (snapshot.releases ?? []).find((each) => each.id === releaseId);
  if (!release) return null;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Code className="text-base font-semibold">{release.name}</Code>
        <Pill tone={release.status === 'live' ? 'ok' : release.status === 'failed' || release.status === 'pipeline-failed' || release.status === 'conflict' ? 'danger' : 'info'}>{t.release.status[release.status]}</Pill>
      </div>
      {release.scheduledFor ? <p className="text-sm">{dayAndTime(release.scheduledFor, now)}</p> : null}
      <section className="flex flex-col gap-1.5">
        <h3 className="text-sm font-semibold">{p.tasks}</h3>
        <ul className="flex flex-col gap-1 text-sm">
          {release.taskIds.map((id) => {
            const task = snapshot.tasks.find((each) => each.id === id);
            return <li key={id}>{task ? `${task.cardId === undefined ? '' : `#${task.cardId} `}${task.title}` : id}</li>;
          })}
        </ul>
      </section>
      {release.problem ? <p className="text-sm text-destructive">{release.problem}</p> : null}
      {release.health ? <ReleaseHealthView health={release.health} /> : null}
      {release.branches
        .map((branch) => branch.pullRequest?.url)
        .filter((url): url is string => Boolean(url))
        .map((url) => (
          <OutLink key={url} href={url}>
            {t.control.tasks.viewPr}
          </OutLink>
        ))}
    </div>
  );
}

function DriftPeek({ repositoryId, sha }: { repositoryId: string; sha: string }): ReactNode {
  const { api, snapshot, notify, close } = useApp();
  const [busy, setBusy] = useState(false);
  const repository = snapshot.repositories.find((each) => each.id === repositoryId);
  const drift = (snapshot.drift ?? []).find((each) => each.repositoryId === repositoryId);
  const commit = drift?.commits.find((each) => each.sha === sha);
  if (!repository || !commit) return null;
  return (
    <div className="flex flex-col gap-4">
      <p className="font-heading text-lg font-semibold">{commit.subject}</p>
      <p className="text-caption text-muted-foreground">
        <Code>{commit.sha.slice(0, 8)}</Code> · {commit.author} · {repository.name}
      </p>
      <p className="text-sm">{t.control.feed.drift(commit.foundIn.map((each) => t.environment[each]).join(', '))}</p>
      {commit.missingIn.includes('dev') ? (
        <Button
          variant="primary"
          className="self-start"
          busy={busy}
          onClick={() => {
            setBusy(true);
            void api
              .bringBackDrift({ repositoryId, sha })
              .then(() => {
                notify(t.control.approvals.done);
                close();
              })
              .catch(() => notify(t.control.approvals.failed))
              .finally(() => setBusy(false));
          }}
        >
          {t.control.feed.bringBack}
        </Button>
      ) : null}
    </div>
  );
}

function ReviewPeek({ reviewId }: { reviewId: string }): ReactNode {
  const { snapshot, now } = useApp();
  const review = (snapshot.reviewRequests ?? []).find((each) => each.id === reviewId);
  if (!review) return null;
  return (
    <div className="flex flex-col gap-3">
      <p className="font-heading text-lg font-semibold">{review.title}</p>
      <p className="text-caption text-muted-foreground">
        {review.author} · {review.repository} · {timeAgo(review.createdAt, now)} · {t.reviewRequests.branches(review.source, review.target)}
      </p>
      {review.vote !== 'none' || review.required ? (
        <p className="flex flex-wrap items-center gap-2">
          <ReviewVotePill vote={review.vote} />
          {review.required ? <Pill tone="info">{t.reviewRequests.vote.required}</Pill> : null}
        </p>
      ) : null}
      {review.ai?.summary ? <p className="text-sm">{review.ai.summary}</p> : null}
      <ReviewVoteButtons request={review} size="md" />
      <OutLink href={review.url}>{t.reviewRequests.open}</OutLink>
    </div>
  );
}

function peekTitle(target: RoomTarget): string {
  switch (target.kind) {
    case 'task':
      return t.search.tasks;
    case 'run':
      return t.nav.pipelines;
    case 'release':
      return t.nav.promotions;
    case 'inbox':
      return t.control.tasks.loose;
    case 'review':
      return t.control.peek.reviewsTitle;
    case 'drift':
      return t.nav.environments;
    case 'team-branch':
      return t.team.title;
    case 'notice':
      return t.team.notice.tag;
  }
}

export function PeekDialog({ target }: { target: RoomTarget }): ReactNode {
  const { snapshot, close } = useApp();
  const task = target.kind === 'task' ? snapshot.tasks.find((each) => each.id === target.taskId) : undefined;
  const go: { to: Route; label: string } | null =
    target.kind === 'task' && task
      ? { to: taskRoute(task), label: p.openTask }
      : target.kind === 'run'
        ? { to: { screen: 'pipelines', pipelineId: target.pipelineId }, label: p.openPipelines }
        : target.kind === 'release'
          ? { to: { screen: 'promotions' }, label: p.openReleases }
          : target.kind === 'drift'
            ? { to: { screen: 'environments' }, label: t.nav.environments }
            : null;
  return (
    <Modal
      title={peekTitle(target)}
      onClose={close}
      width="lg"
      footer={
        <>
          <CancelButton />
          {go ? <GoButton to={go.to}>{go.label}</GoButton> : null}
        </>
      }
    >
      {target.kind === 'task' ? <TaskPeek taskId={target.taskId} /> : null}
      {target.kind === 'run' ? <RunPeek pipelineId={target.pipelineId} runId={target.runId} /> : null}
      {target.kind === 'release' ? <ReleasePeek releaseId={target.releaseId} /> : null}
      {target.kind === 'drift' ? <DriftPeek repositoryId={target.repositoryId} sha={target.sha} /> : null}
      {target.kind === 'review' ? <ReviewPeek reviewId={target.reviewId} /> : null}
      {target.kind === 'inbox' ? <InboxPeek inboxId={target.inboxId} /> : null}
      {target.kind === 'team-branch' ? <TeamBranchPeek branchId={target.branchId} /> : null}
      {target.kind === 'notice' ? <NoticePeek noticeId={target.noticeId} /> : null}
    </Modal>
  );
}

function InboxPeek({ inboxId }: { inboxId: string }): ReactNode {
  const { snapshot } = useApp();
  const item = snapshot.inbox.find((each) => each.id === inboxId);
  return item ? <RequestCard item={item} /> : null;
}

/* ------------------------------------------------- a lista atrás de um número */

export function PeekListDialog({ list }: { list: 'attention' | 'reviews' | 'agents' }): ReactNode {
  const { snapshot, now, systemId, close } = useApp();
  const attention = useMemo(() => (list === 'attention' ? buildOverview(snapshot, now, systemId).attention : []), [list, snapshot, now, systemId]);
  const title = list === 'attention' ? p.attention : list === 'reviews' ? p.reviewsTitle : p.agentsTitle;

  let body: ReactNode;
  if (list === 'attention') {
    const lines = attention.flatMap((item) => {
      const line = attentionLine(item, snapshot, now);
      return line ? [{ item, line }] : [];
    });
    body =
      lines.length === 0 ? (
        <EmptyNote>{p.attentionEmpty}</EmptyNote>
      ) : (
        <ul className="divide-y divide-border">
          {lines.map(({ item, line }, index) => (
            <li key={`${item.kind}-${index}`} className="flex items-start gap-3 py-2.5">
              <ToneIcon tone={attentionTone(item)} className="mt-0.5" />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{line.title}</span>
                <span className="block text-sm text-muted-foreground">{line.reason}</span>
              </span>
              <Button size="sm" onClick={(event) => closeDialogThen(event.currentTarget, () => navigate(line.to))}>
                {t.control.feed.open}
              </Button>
            </li>
          ))}
        </ul>
      );
  } else if (list === 'reviews') {
    const reviews = waitingReviews(snapshot, systemId);
    body =
      reviews.length === 0 ? (
        <EmptyNote>{p.reviewsEmpty}</EmptyNote>
      ) : (
        <ul className="divide-y divide-border">
          {reviews.map((review) => (
            <li key={review.id} className="flex flex-col gap-2 py-3">
              <span className="flex items-start gap-3">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{review.title}</span>
                  <span className="block text-sm text-muted-foreground">
                    {review.author} · {review.repository} · {timeAgo(review.createdAt, now)}
                  </span>
                </span>
                <OutLink href={review.url}>{t.control.feed.review_}</OutLink>
              </span>
              <ReviewVoteButtons request={review} />
            </li>
          ))}
        </ul>
      );
  } else {
    const busy = snapshot.tasks.filter((task) => (systemId === null || task.systemId === systemId) && agentBusy(task));
    body =
      busy.length === 0 ? (
        <EmptyNote>{p.agentsEmpty}</EmptyNote>
      ) : (
        <ul className="divide-y divide-border">
          {busy.map((task) => (
            <li key={task.id} className="flex items-start gap-3 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{task.title}</span>
                <span className="block text-sm text-muted-foreground">
                  {[task.fix, task.reproduction, task.testPlan, task.prReplies, task.prevalidation].find((work) => work?.status === 'running')?.progress ?? ''}
                </span>
              </span>
              <Button size="sm" onClick={(event) => closeDialogThen(event.currentTarget, () => navigate(taskRoute(task)))}>
                {t.control.feed.open}
              </Button>
            </li>
          ))}
        </ul>
      );
  }

  return (
    <Modal title={title} onClose={close} width="lg" footer={<CancelButton />}>
      {body}
    </Modal>
  );
}
