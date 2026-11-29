import { ChevronRight, FolderOpen, Inbox } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Snapshot } from '@shared/api';
import { dayAndTime, longDate, timeAgo, whenWas } from '@shared/format/dates';
import { parseLocalDate } from '@shared/rules/time';
import { buildOverview } from '@shared/rules/overview';
import type { AttentionItem, Overview } from '@shared/rules/overview';
import { openPendingCount } from '@shared/rules/pending';
import { taskRoute } from '@shared/routes';
import type { Route } from '@shared/routes';
import { QuickCapture } from '@/components/capture';
import { NowCard } from '@/components/now';
import { OpenPendingList } from '@/components/pending';
import { Button, EmptyNote, Panel, ScreenHeader, ToneIcon } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';

/**
 * A primeira tela, só com o que cabe numa olhada: anotar alguma coisa, o que
 * precisa de mim agora, o que ainda está pendente, o que estou no meio de fazer.
 * Todo o resto tem a sua própria tela.
 */

/** Quantas linhas o "Precisa de você agora" mostra antes de oferecer ver o resto: poucas, para as primeiras contarem. */
const ATTENTION_AT_A_GLANCE = 3;

function SectionHeader({ id, title, count, note }: { id: string; title: string; count?: number; note?: ReactNode }): ReactNode {
  return (
    <header className="flex min-h-14 flex-wrap items-center gap-x-2.5 gap-y-1 px-5 pt-1">
      <h2 id={id} className="font-heading text-base font-semibold">
        {title}
      </h2>
      {count === undefined ? null : <span className="inline-grid h-5 min-w-5 place-items-center rounded-md bg-muted px-1.5 text-xs font-semibold text-muted-foreground tabular-nums">{count}</span>}
      {note}
    </header>
  );
}

function attentionLine(
  item: AttentionItem,
  snapshot: Snapshot,
  now: Date,
): { title: string; reason: string; to: Route } | null {
  const a = t.overview.attention;
  if (item.kind === 'pipeline-failed') {
    const pipeline = snapshot.pipelines.find((candidate) => candidate.id === item.pipelineId);
    return pipeline
      ? { title: pipeline.name, reason: a.pipelineFailed, to: { screen: 'pipelines', pipelineId: pipeline.id } }
      : null;
  }
  const task = snapshot.tasks.find((candidate) => candidate.id === item.taskId);
  if (!task) return null;
  const to = taskRoute(task);
  switch (item.kind) {
    case 'promotion-today': {
      const time = dayAndTime(item.at, now).split(' ').at(-1) ?? '';
      return { title: task.title, reason: a.promotionToday(t.environment[item.environment], time), to };
    }
    case 'overdue':
      return { title: task.title, reason: a.overdue(task.dueOn ? whenWas(parseLocalDate(task.dueOn), now) : ''), to };
    case 'due-soon':
      return { title: task.title, reason: a.dueSoon(item.days), to };
    case 'stalled':
      return { title: task.title, reason: a.stalled(whenWas(new Date(task.lastActivityAt), now)), to };
    case 'client-waiting':
      return { title: task.title, reason: a.clientWaiting(item.days), to };
    case 'client-rejected':
      return { title: task.title, reason: a.clientRejected, to };
    case 'review-outdated':
      return { title: task.title, reason: a.reviewOutdated, to };
    case 'mixed-changes':
      return { title: task.title, reason: a.mixedChanges(item.count), to };
    case 'new-card':
      return { title: task.title, reason: a.newCard, to };
    case 'prevalidation-questions':
      return { title: task.title, reason: a.prevalidationQuestions(item.count, task.requestedBy), to };
  }
}

const SEVERITY_TONE: Record<AttentionItem['severity'], Tone> = { danger: 'danger', today: 'info', warning: 'warn' };

function Attention({ overview, snapshot, now }: { overview: Overview; snapshot: Snapshot; now: Date }): ReactNode {
  const [showAll, setShowAll] = useState(false);
  const lines = overview.attention.flatMap((item) => {
    const line = attentionLine(item, snapshot, now);
    // Atraso é algo para resolver, não um alarme: vermelho é para o que quebrou.
    return line ? [{ ...line, tone: item.kind === 'overdue' ? 'warn' : SEVERITY_TONE[item.severity] }] : [];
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

function Doing({ overview, snapshot, now }: { overview: Overview; snapshot: Snapshot; now: Date }): ReactNode {
  const { features, notify } = useApp();
  const limit = snapshot.settings.maxTasksInProgress;
  return (
    <Panel aria-labelledby="doing-title">
      <SectionHeader
        id="doing-title"
        title={t.overview.doing.title}
        count={overview.doing.length}
        note={
          overview.overLimit ? (
            <span className="inline-flex items-center gap-1 text-caption text-muted-foreground">
              <ToneIcon tone="warn" className="size-3.5" />
              {t.overview.overLimit(limit)}
            </span>
          ) : undefined
        }
      />
      {overview.doing.length === 0 ? (
        <EmptyNote>{t.overview.doing.empty}</EmptyNote>
      ) : (
        <ul className="divide-y divide-border">
          {overview.doing.map((item) => {
            const task = snapshot.tasks.find((candidate) => candidate.id === item.taskId);
            if (!task) return null;
            const pending = openPendingCount(snapshot, task.id);
            return (
              <li key={item.taskId}>
                <article className="card flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 has-[.card-link:hover]:bg-muted">
                  <div className="flex min-w-0 flex-1 basis-60 flex-col">
                    <h3 className="truncate font-sans font-medium">
                      <a href={hrefFor(taskRoute(task))} className="card-link">
                        {task.title}
                      </a>
                    </h3>
                    <p className="text-sm text-muted-foreground">{item.note ? `“${item.note}”` : t.overview.doing.noNote}</p>
                    <p className="text-caption text-muted-foreground">
                      {[timeAgo(item.at, now), pending > 0 ? t.pending.count(pending) : null].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  {features.branches ? (
                    <Button
                      size="sm"
                      icon={<FolderOpen aria-hidden className="size-4" />}
                      onClick={() => notify(t.common.openInEditorHint)}
                    >
                      {t.common.openInEditor}
                    </Button>
                  ) : (
                    <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  )}
                </article>
              </li>
            );
          })}
        </ul>
      )}
      {overview.toStart > 0 ? (
        <p className="border-t border-border">
          <a
            href={hrefFor({ screen: 'tasks' })}
            className="flex items-center gap-2 rounded-b-2xl px-5 py-3 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <span className="min-w-0 flex-1">{t.overview.doing.toStart(overview.toStart)}</span>
            <ChevronRight aria-hidden className="size-4 shrink-0" />
          </a>
        </p>
      ) : (
        <div className="pb-2" />
      )}
    </Panel>
  );
}

export function OverviewScreen(): ReactNode {
  const { snapshot, now, systemId } = useApp();
  const overview = useMemo(() => buildOverview(snapshot, now, systemId), [snapshot, now, systemId]);

  return (
    <>
      <ScreenHeader title={t.overview.title} intro={longDate(now)} />
      <NowCard />
      <div className="flex flex-col gap-2.5">
        <QuickCapture />
        {overview.newRequests > 0 ? (
          <a
            href={hrefFor({ screen: 'inbox' })}
            className="inline-flex items-center gap-2 self-start rounded-md px-1 text-sm text-muted-foreground hover:text-foreground hover:underline"
          >
            <Inbox aria-hidden className="size-4 shrink-0" />
            {t.tasks.inboxWaiting(overview.newRequests)}
            <ChevronRight aria-hidden className="size-4 shrink-0" />
          </a>
        ) : null}
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-6">
          <Attention overview={overview} snapshot={snapshot} now={now} />
          <Pending overview={overview} systemId={systemId} />
        </div>
        <Doing overview={overview} snapshot={snapshot} now={now} />
      </div>
    </>
  );
}
