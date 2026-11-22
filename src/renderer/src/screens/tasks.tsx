import { CalendarClock } from 'lucide-react';
import type { ReactNode } from 'react';
import { TASK_STAGE_ORDER } from '@shared/domain';
import type { Task, TaskStage } from '@shared/domain';
import { dueInfo } from '@shared/format/dates';
import type { DueInfo } from '@shared/format/dates';
import { RouteDots, whereItIs } from '@/components/journey';
import { Code, Pill, ScreenHeader, Tag, ToneIcon, cx } from '@/components/ui';
import type { Tone } from '@/components/ui';
import { useApp, useSystemFilter } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';

export function dueText(due: DueInfo): string {
  if (due.days < 0) return t.tasks.due.overdue(-due.days);
  if (due.days === 0) return t.tasks.due.today;
  if (due.days === 1) return t.tasks.due.tomorrow;
  return t.tasks.due.on(due.day);
}

const DUE_TONE: Record<DueInfo['tone'], Tone> = { danger: 'danger', warning: 'warn', neutral: 'neutral' };

export function DuePill({ dueOn, now }: { dueOn: string; now: Date }): ReactNode {
  const due = dueInfo(dueOn, now);
  return (
    <Pill
      tone={DUE_TONE[due.tone]}
      icon={due.tone === 'neutral' ? <CalendarClock aria-hidden className="size-3.5 text-subtle" /> : undefined}
    >
      {dueText(due)}
    </Pill>
  );
}

function byUrgency(a: Task, b: Task): number {
  return a.priority - b.priority || (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999');
}

function TaskCard({ task, now, showSystem }: { task: Task; now: Date; showSystem: boolean }): ReactNode {
  const { snapshot } = useApp();
  const system = snapshot.systems.find((candidate) => candidate.id === task.systemId);
  return (
    <a
      href={hrefFor({ screen: 'task', cardId: task.cardId })}
      className="flex flex-col gap-2.5 rounded-xl border border-line bg-surface p-3.5 hover:border-line-strong hover:shadow-card"
    >
      <span className="flex items-center justify-between gap-2">
        <Code className="text-subtle">{task.cardId}</Code>
        {showSystem && system ? <span className="truncate text-[0.8125rem] text-muted">{system.name}</span> : null}
      </span>
      <span className="leading-snug font-medium">{task.title}</span>
      {task.stage === 'todo' ? null : (
        <span className="flex flex-col gap-1.5">
          <RouteDots task={task} now={now} />
          <span className="text-[0.8125rem] leading-snug text-muted">{whereItIs(task, now)}</span>
        </span>
      )}
      {task.dueOn && task.stage !== 'done' ? (
        <span>
          <DuePill dueOn={task.dueOn} now={now} />
        </span>
      ) : null}
    </a>
  );
}

function Column({
  stage,
  tasks,
  now,
  showSystem,
  note,
}: {
  stage: TaskStage;
  tasks: Task[];
  now: Date;
  showSystem: boolean;
  note?: ReactNode;
}): ReactNode {
  const headingId = `column-${stage}`;
  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-3 rounded-2xl bg-surface-2 p-3">
      <header className="flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1 px-1">
        <h2 id={headingId} className="text-[0.9375rem] font-semibold">
          {t.stage[stage]}
        </h2>
        <span className="text-sm text-muted">{tasks.length}</span>
        {note}
      </header>
      {tasks.length === 0 ? (
        <p className="px-1 pb-1 text-sm text-muted">{t.tasks.emptyColumn}</p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {tasks.map((task) => (
            <li key={task.id}>
              <TaskCard task={task} now={now} showSystem={showSystem} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function TasksScreen(): ReactNode {
  const { snapshot, now, systemId } = useApp();
  const inSystem = useSystemFilter();
  const tasks = snapshot.tasks.filter((task) => inSystem(task.systemId));
  const open = tasks.filter((task) => task.stage !== 'done');
  const limit = snapshot.settings.maxTasksInProgress;
  const inStage = (stage: TaskStage): Task[] => tasks.filter((task) => task.stage === stage).sort(byUrgency);
  const doing = inStage('doing');

  return (
    <>
      <ScreenHeader title={t.tasks.title} intro={t.tasks.count(open.length)} />
      <div className={cx('grid items-start gap-4', 'md:grid-cols-2 xl:grid-cols-4')}>
        {TASK_STAGE_ORDER.filter((stage) => stage !== 'done').map((stage) => (
          <Column
            key={stage}
            stage={stage}
            tasks={stage === 'doing' ? doing : inStage(stage)}
            now={now}
            showSystem={systemId === null}
            note={
              stage === 'doing' && doing.length > limit ? (
                <span className="inline-flex items-center gap-1 text-[0.8125rem] text-muted">
                  <ToneIcon tone="warn" className="size-3.5" />
                  {t.overview.overLimit(limit)}
                </span>
              ) : undefined
            }
          />
        ))}
      </div>

      {inStage('done').length > 0 ? (
        <section aria-labelledby="column-done" className="flex flex-col gap-3">
          <h2 id="column-done" className="text-[0.9375rem] font-semibold">
            {t.stage.done} <span className="font-normal text-muted">{inStage('done').length}</span>
          </h2>
          <ul className="flex flex-col divide-y divide-line rounded-2xl border border-line bg-surface">
            {inStage('done').map((task) => (
              <li key={task.id}>
                <a
                  href={hrefFor({ screen: 'task', cardId: task.cardId })}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-surface-2"
                >
                  <Code className="text-subtle">{task.cardId}</Code>
                  <span className="min-w-0 flex-1 basis-48 font-medium">{task.title}</span>
                  {systemId === null ? (
                    <Tag>{snapshot.systems.find((system) => system.id === task.systemId)?.name}</Tag>
                  ) : null}
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
