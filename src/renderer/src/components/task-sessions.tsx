import { Bot, Clock, GitBranch, GitCommitHorizontal, MessageSquare, Terminal } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import { sessionHeadline, sessionsOfTask } from '@shared/domain/vscode/sessions';
import { halfHours, realDayFrom } from '@shared/domain/vscode/real-time';
import type { RealPipeline, RealSource } from '@shared/domain/vscode/real-time';
import { workWindow } from '@shared/domain/tasks/work-log';
import { toLocalDateString } from '@shared/kernel/time';
import { dayLabel } from '@shared/presentation/format/dates';
import { Button, Code, Panel, PanelHeader, Pill, cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * As sessões do Copilot no VS Code ligadas a esta tarefa (pelo card citado, pela
 * branch ou porque a pessoa ligou), com os commits de cada uma. Some quando o
 * Maestro não lê as sessões.
 */

const s = t.sessions;
const SHOWN = 5;

export function TaskCodeSessions({ task }: { task: Task }): ReactNode {
  const { snapshot, open } = useApp();
  if (!snapshot.codeSessions) return null;
  const sessions = sessionsOfTask(snapshot.codeSessions, task);
  const now = new Date();
  return (
    <Panel aria-labelledby="task-sessions-title" data-testid="task-sessions">
      <PanelHeader
        title={s.taskTitle}
        id="task-sessions-title"
        action={
          <Button size="sm" variant="ghost" onClick={() => open({ kind: 'code-sessions' })}>
            {s.taskAll}
          </Button>
        }
      />
      <div className="flex flex-col gap-2 px-5 pb-5">
        {sessions.length === 0 ? (
          <p className="text-sm text-muted-foreground">{s.taskEmpty}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {sessions.slice(0, SHOWN).map((session) => {
              const Icon = session.source === 'cli' ? Terminal : session.mode === 'agent' ? Bot : MessageSquare;
              return (
                <li key={session.id} className="flex flex-col gap-1 py-2 first:pt-0 last:pb-0">
                  <p className="flex items-start gap-2 text-sm font-medium">
                    <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-kind-agent" />
                    <span className="min-w-0 break-words">{sessionHeadline(session)}</span>
                  </p>
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 pl-6 text-caption text-muted-foreground">
                    <span>
                      {dayLabel(new Date(session.startedAt), now)} {s.span(session)}
                    </span>
                    <span aria-hidden>·</span>
                    <span>{s.turns(session.turns)}</span>
                    {session.branchSeen ? (
                      <span className="inline-flex items-center gap-1">
                        <GitBranch aria-hidden className="size-3" />
                        <Code>{session.branchSeen}</Code>
                      </span>
                    ) : null}
                    {session.commits.length > 0 ? (
                      <span className="inline-flex items-center gap-1">
                        <GitCommitHorizontal aria-hidden className="size-3" />
                        {s.commits(session.commits.length)}
                      </span>
                    ) : null}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
        {sessions.length > SHOWN ? (
          <button type="button" className="self-start text-caption font-medium text-primary hover:underline" onClick={() => open({ kind: 'code-sessions' })}>
            {s.more}
          </button>
        ) : null}
      </div>
    </Panel>
  );
}

/* ------------------------------------------------------------ tempo real */

const r = t.realTime;
const clock = (at: string): string => new Date(at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const hoursOf = (minutes: number): number => halfHours(minutes);
const BLOCK_COLOR: Record<RealSource, string> = { session: 'bg-kind-agent', commit: 'bg-kind-pr', teams: 'bg-kind-request' };
const SOURCE_ORDER: RealSource[] = ['session', 'commit', 'teams'];
const PIPE_COLOR: Record<RealPipeline['status'], string> = { ok: 'bg-success', failed: 'bg-destructive', running: 'bg-warning' };

/**
 * O tempo real desta tarefa hoje (16/12): a linha do dia de trabalho com os
 * blocos (sessões, commits, Teams) e as pipelines, a lista dos blocos, e as
 * horas já lançadas no card contra a estimativa. "Lançar as horas de hoje"
 * só monta o lote em "Para aprovar": nada vai ao card sem a aprovação.
 */
export function TaskRealTime({ task }: { task: Task }): ReactNode {
  const { api, snapshot, notify } = useApp();
  const [busy, setBusy] = useState(false);
  if (!snapshot.codeSessions) return null;
  const now = new Date();
  const day = toLocalDateString(now);
  const real = realDayFrom(snapshot, day, now);
  const mine = real.tasks.find((entry) => entry.taskId === task.id);
  const [from, to] = workWindow(day, snapshot.settings.workday);
  const span = Math.max(1, to - from);
  const at = (iso: string): number => Math.min(100, Math.max(0, ((Date.parse(iso) - from) / span) * 100));
  const sent = (task.hours?.sent ?? []).reduce((sum, each) => sum + each.hours, 0);
  const estimate = task.card?.estimate;

  const propose = async (): Promise<void> => {
    setBusy(true);
    try {
      const { count } = await api.proposeRealTime();
      notify(count > 0 ? r.proposed(count) : r.nothing);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel aria-labelledby="task-real-title" data-testid="task-real-time">
      <PanelHeader
        title={r.title}
        id="task-real-title"
        action={
          task.cardId !== undefined && mine ? (
            <Button size="sm" variant="ghost" busy={busy} onClick={() => void propose()}>
              {busy ? r.proposing : r.propose}
            </Button>
          ) : null
        }
      />
      <div className="flex flex-col gap-3 px-5 pb-5">
        <p className="text-caption text-muted-foreground">{r.lead}</p>
        {mine ? (
          <>
            <p className="text-sm font-medium">{r.totalToday(hoursOf(mine.minutes))}</p>
            <div className="flex flex-col gap-1">
              <div className="relative h-3 w-full overflow-hidden rounded-full bg-muted" role="img" aria-label={r.timeline(clock(new Date(from).toISOString()), clock(new Date(to).toISOString()), hoursOf(mine.minutes))}>
                {mine.blocks.map((block) => (
                  <span
                    key={block.start}
                    className={cx('absolute inset-y-0 rounded-sm', block.fixing ? 'bg-warning' : BLOCK_COLOR[SOURCE_ORDER.find((source) => block.sources.includes(source)) ?? 'session'])}
                    style={{ left: `${at(block.start)}%`, width: `${Math.max(0.8, at(block.end) - at(block.start))}%` }}
                  />
                ))}
                {mine.pipelines.map((run) => (
                  <span key={run.runId} className={cx('absolute inset-y-0 w-1 ring-1 ring-background', PIPE_COLOR[run.status])} style={{ left: `${at(run.at)}%` }} />
                ))}
              </div>
              <div className="flex justify-between text-caption text-muted-foreground" aria-hidden>
                <span>{clock(new Date(from).toISOString())}</span>
                <span>{clock(new Date(to).toISOString())}</span>
              </div>
            </div>
            <ul className="flex flex-col gap-1 text-sm">
              {mine.blocks.map((block) => (
                <li key={block.start} className="flex flex-wrap items-center gap-x-2">
                  <Clock aria-hidden className="size-3.5 text-muted-foreground" />
                  <span>{r.block(clock(block.start), clock(block.end), SOURCE_ORDER.filter((source) => block.sources.includes(source)).map((source) => r.source[source]).join(', '))}</span>
                  {block.fixing ? <Pill tone="warn">{r.fixing}</Pill> : null}
                </li>
              ))}
              {mine.pipelines.map((run) => (
                <li key={run.runId} className="flex flex-wrap items-center gap-x-2 text-muted-foreground">
                  <span aria-hidden className={cx('inline-block size-2 rounded-full', PIPE_COLOR[run.status])} />
                  <span>
                    {clock(run.at)} · {r.pipeline[run.status]}
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{r.none}</p>
        )}
        {task.cardId !== undefined ? (
          <p className={cx('text-caption', estimate && sent > estimate ? 'text-warning font-medium' : 'text-muted-foreground')}>
            {r.sentAndEstimate(sent, estimate)}
            {estimate && sent > estimate ? ` ${r.over}` : null}
          </p>
        ) : null}
      </div>
    </Panel>
  );
}
