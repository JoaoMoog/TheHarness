import { ArrowUpFromLine, ChevronRight, FlaskConical, FolderOpen, Hammer, Inbox } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useMemo } from 'react';
import type { ReactNode } from 'react';
import type { Snapshot } from '@shared/api';
import { dayAndTime, dueInfo, longDate, timeAgo } from '@shared/format/dates';
import { buildOverview } from '@shared/rules/overview';
import type { AttentionItem, Overview } from '@shared/rules/overview';
import type { Route } from '@shared/routes';
import { QuickCapture } from '@/components/capture';
import { RunRow } from '@/components/pipeline';
import { Button, EmptyNote, Panel, PanelHeader, ScreenHeader, ToneIcon, cx } from '@/components/ui';
import type { Tone } from '@/components/ui';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { UrgentMark, dueText } from '@/screens/tasks';
import { t } from '@/textos';

interface Figure {
  label: string;
  value: number;
  icon: LucideIcon;
  to: Route;
  note?: { text: string; tone?: Tone };
}

/** The four numbers that open the screen, each a door to its own list. */
function Figures({ overview, snapshot, now }: { overview: Overview; snapshot: Snapshot; now: Date }): ReactNode {
  const limit = snapshot.settings.maxTasksInProgress;
  const overLimit = overview.counts.doing > limit;
  const waitingClient = snapshot.tasks.filter(
    (task) => task.stage === 'homologation' && task.clientValidation === 'waiting',
  ).length;
  const [next] = overview.upcoming;

  const figures: Figure[] = [
    {
      label: t.overview.kpi.doing,
      value: overview.counts.doing,
      icon: Hammer,
      to: { screen: 'tasks' },
      note: overLimit
        ? { text: t.overview.overLimit(limit), tone: 'warn' }
        : { text: t.overview.withinLimit(limit) },
    },
    {
      label: t.overview.kpi.homologation,
      value: overview.counts.homologation,
      icon: FlaskConical,
      to: { screen: 'tasks' },
      note: waitingClient > 0 ? { text: t.overview.waitingClient(waitingClient) } : undefined,
    },
    {
      label: t.overview.kpi.promotionsToday,
      value: overview.counts.promotionsToday,
      icon: ArrowUpFromLine,
      to: { screen: 'promotions' },
      note: next ? { text: t.overview.nextPromotion(dayAndTime(next.at, now).toLowerCase()) } : undefined,
    },
    {
      label: t.overview.kpi.newRequests,
      value: overview.counts.newRequests,
      icon: Inbox,
      to: { screen: 'inbox' },
      note: overview.counts.newRequests > 0 ? { text: t.overview.inInbox } : undefined,
    },
  ];

  return (
    <ul className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line shadow-panel lg:grid-cols-4">
      {figures.map((figure) => (
        <li key={figure.label} className="bg-surface">
          <a href={hrefFor(figure.to)} className="group flex h-full flex-col gap-1 px-5 py-4 hover:bg-surface-2">
            <span className="flex items-center justify-between gap-2 text-sm text-muted">
              {figure.label}
              <span className="grid size-7 place-items-center rounded-lg bg-surface-2 text-subtle group-hover:bg-surface">
                <figure.icon aria-hidden className="size-4" />
              </span>
            </span>
            <span className="text-[2rem] leading-none font-semibold">{figure.value}</span>
            <span className="flex min-h-5 items-center gap-1.5 text-[0.8125rem] text-muted">
              {figure.note?.tone ? <ToneIcon tone={figure.note.tone} className="size-3.5" /> : null}
              {figure.note?.text}
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}

function attentionLine(item: AttentionItem, snapshot: Snapshot): { title: string; reason: string; to: Route } | null {
  if (item.kind === 'pipeline-failed') {
    const pipeline = snapshot.pipelines.find((candidate) => candidate.id === item.pipelineId);
    if (!pipeline) return null;
    return {
      title: pipeline.name,
      reason: t.overview.attention.pipelineFailed,
      to: { screen: 'pipelines', pipelineId: pipeline.id },
    };
  }
  const task = snapshot.tasks.find((candidate) => candidate.id === item.taskId);
  if (!task) return null;
  const to: Route = { screen: 'task', cardId: task.cardId };
  const a = t.overview.attention;
  switch (item.kind) {
    case 'overdue':
      return { title: task.title, reason: a.overdue(item.days), to };
    case 'due-soon':
      return { title: task.title, reason: a.dueSoon(item.days), to };
    case 'stalled':
      return { title: task.title, reason: a.stalled(item.days), to };
    case 'client-waiting':
      return { title: task.title, reason: a.clientWaiting(item.days), to };
    case 'client-rejected':
      return { title: task.title, reason: a.clientRejected, to };
    case 'review-outdated':
      return { title: task.title, reason: a.reviewOutdated, to };
    case 'mixed-changes':
      return { title: task.title, reason: a.mixedChanges(item.count), to };
  }
}

const ROW = 'flex items-center gap-3 px-5 py-3 hover:bg-surface-2';

function Attention({ overview, snapshot }: { overview: Overview; snapshot: Snapshot }): ReactNode {
  const lines = overview.attention.flatMap((item) => {
    const line = attentionLine(item, snapshot);
    return line ? [{ ...line, severity: item.severity }] : [];
  });
  return (
    <Panel>
      <PanelHeader title={t.overview.attention.title} />
      {lines.length === 0 ? (
        <EmptyNote>{t.overview.attention.empty}</EmptyNote>
      ) : (
        <ul className="divide-y divide-line pb-2">
          {lines.map((line) => (
            <li key={`${line.title}-${line.reason}`}>
              <a href={hrefFor(line.to)} className={ROW}>
                <ToneIcon tone={line.severity === 'danger' ? 'danger' : 'warn'} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium">{line.title}</span>
                  <span className="text-sm text-muted">{line.reason}</span>
                </span>
                <ChevronRight aria-hidden className="size-4 shrink-0 text-subtle" />
              </a>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function Upcoming({ overview, snapshot, now }: { overview: Overview; snapshot: Snapshot; now: Date }): ReactNode {
  return (
    <Panel>
      <PanelHeader
        title={t.overview.upcoming.title}
        action={
          <a href={hrefFor({ screen: 'promotions' })} className="text-sm font-medium text-accent hover:underline">
            {t.overview.upcoming.seeAll}
          </a>
        }
      />
      {overview.upcoming.length === 0 ? (
        <EmptyNote>{t.overview.upcoming.empty}</EmptyNote>
      ) : (
        <ul className="divide-y divide-line pb-2">
          {overview.upcoming.map((item) => {
            const task = snapshot.tasks.find((candidate) => candidate.id === item.taskId);
            if (!task) return null;
            return (
              <li key={`${item.taskId}-${item.environment}`}>
                <a href={hrefFor({ screen: 'task', cardId: task.cardId })} className={ROW}>
                  <span className="w-[6.5rem] shrink-0 text-sm font-semibold">{dayAndTime(item.at, now)}</span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium">{task.title}</span>
                    <span className="text-sm text-muted">→ {t.environment[item.environment]}</span>
                  </span>
                  <ChevronRight aria-hidden className="size-4 shrink-0 text-subtle" />
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function Resume({ overview, snapshot, now }: { overview: Overview; snapshot: Snapshot; now: Date }): ReactNode {
  const { notify } = useApp();
  return (
    <Panel>
      <PanelHeader title={t.overview.resume.title} />
      {overview.resume.length === 0 ? (
        <EmptyNote>{t.overview.resume.empty}</EmptyNote>
      ) : (
        <ul className="divide-y divide-line pb-2">
          {overview.resume.map((item) => {
            const task = snapshot.tasks.find((candidate) => candidate.id === item.taskId);
            if (!task) return null;
            return (
              <li key={item.taskId} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
                <a href={hrefFor({ screen: 'task', cardId: task.cardId })} className="group flex min-w-0 flex-1 basis-64 flex-col">
                  <span className="truncate font-medium group-hover:underline">{task.title}</span>
                  <span className="text-sm text-muted">“{item.note}”</span>
                </a>
                <span className="text-[0.8125rem] text-muted">{timeAgo(item.at, now)}</span>
                <Button
                  size="sm"
                  icon={<FolderOpen aria-hidden className="size-4" />}
                  onClick={() => notify(t.common.openInEditorHint)}
                >
                  {t.common.openInEditor}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

/** What is waiting to be picked up, most urgent first, one click away from starting. */
function ToStart({ overview, snapshot, now }: { overview: Overview; snapshot: Snapshot; now: Date }): ReactNode {
  const { open, systemId } = useApp();
  return (
    <Panel>
      <PanelHeader
        title={t.overview.toStart.title}
        action={
          <a href={hrefFor({ screen: 'tasks' })} className="text-sm font-medium text-accent hover:underline">
            {t.overview.toStart.seeAll}
          </a>
        }
      />
      {overview.toStart.length === 0 ? (
        <EmptyNote>{t.overview.toStart.empty}</EmptyNote>
      ) : (
        <ul className="divide-y divide-line pb-2">
          {overview.toStart.map((taskId) => {
            const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
            if (!task) return null;
            const system = snapshot.systems.find((candidate) => candidate.id === task.systemId);
            const details = [
              systemId === null ? system?.name : undefined,
              task.dueOn ? dueText(dueInfo(task.dueOn, now)) : t.tasks.detail.noDue,
            ].filter(Boolean);
            return (
              <li key={task.id}>
                <article className="card flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 has-[.card-link:hover]:bg-surface-2">
                  <div className="flex min-w-0 flex-1 basis-56 flex-col">
                    <h3 className="truncate font-sans font-medium">
                      <a href={hrefFor({ screen: 'task', cardId: task.cardId })} className="card-link">
                        {task.title}
                      </a>
                    </h3>
                    <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted">
                      {task.priority === 1 ? <UrgentMark /> : null}
                      <span>{details.join(' · ')}</span>
                    </p>
                  </div>
                  <Button
                    size="sm"
                    aria-label={t.tasks.startNamed(task.title)}
                    onClick={() => open({ kind: 'start', taskId: task.id })}
                  >
                    {t.tasks.start}
                  </Button>
                </article>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function RecentRuns({ overview, snapshot, now }: { overview: Overview; snapshot: Snapshot; now: Date }): ReactNode {
  if (overview.recentRuns.length === 0) return null;
  return (
    <Panel>
      <PanelHeader
        title={t.overview.runs.title}
        action={
          <a href={hrefFor({ screen: 'pipelines' })} className="text-sm font-medium text-accent hover:underline">
            {t.overview.runs.seeAll}
          </a>
        }
      />
      <ul className={cx('grid divide-line pb-2 md:grid-cols-2', 'max-md:divide-y')}>
        {overview.recentRuns.map((run) => {
          const pipeline = snapshot.pipelines.find((candidate) => candidate.id === run.pipelineId);
          return pipeline ? (
            <li key={run.id}>
              <RunRow run={run} pipeline={pipeline} now={now} showName />
            </li>
          ) : null;
        })}
      </ul>
    </Panel>
  );
}

export function OverviewScreen(): ReactNode {
  const { snapshot, now, systemId } = useApp();
  const overview = useMemo(() => buildOverview(snapshot, now, systemId), [snapshot, now, systemId]);

  return (
    <>
      <ScreenHeader title={t.overview.title} intro={longDate(now)} />
      <QuickCapture />
      <Figures overview={overview} snapshot={snapshot} now={now} />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Attention overview={overview} snapshot={snapshot} />
        <div className="flex min-w-0 flex-col gap-6">
          <ToStart overview={overview} snapshot={snapshot} now={now} />
          <Upcoming overview={overview} snapshot={snapshot} now={now} />
        </div>
      </div>
      <Resume overview={overview} snapshot={snapshot} now={now} />
      <RecentRuns overview={overview} snapshot={snapshot} now={now} />
    </>
  );
}
