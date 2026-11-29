import { CalendarClock, ChevronRight, Flag, Inbox, ListChecks, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { Task, TaskStage } from '@shared/domain';
import { dueInfo, timeAgo } from '@shared/format/dates';
import type { DueInfo } from '@shared/format/dates';
import { boardStages } from '@shared/rules/features';
import { byUrgency } from '@shared/rules/order';
import { openPendingCount } from '@shared/rules/pending';
import { taskRoute } from '@shared/routes';
import { RouteDots, whereItIs } from '@/components/journey';
import { Avatar, Button, Code, Pill, ScreenHeader, Tag, ToneIcon, cx } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { useApp, useStartTask, useSystemFilter } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';
import { ConcludeButton } from '@/components/now';

export function dueText(due: DueInfo): string {
  if (due.days < 0) return t.tasks.due.overdue(due.day);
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
      icon={due.tone === 'neutral' ? <CalendarClock aria-hidden className="size-3.5 text-muted-foreground" /> : undefined}
    >
      {dueText(due)}
    </Pill>
  );
}

/** Marca uma tarefa que deve furar a fila. */
export function UrgentMark(): ReactNode {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-caption font-medium text-foreground">
      <Flag aria-hidden className="size-3.5 text-destructive" fill="currentColor" />
      {t.tasks.urgent}
    </span>
  );
}

/** Quem pediu, como iniciais; o nome completo é lido em voz alta e aparece na tela da própria tarefa. */
function Requester({ name }: { name: string }): ReactNode {
  return (
    <span className="inline-flex shrink-0">
      <Avatar name={name} size="sm" />
      <span className="sr-only">{t.common.requestedBy(name)}</span>
    </span>
  );
}

function TaskCard({ task, now, showSystem }: { task: Task; now: Date; showSystem: boolean }): ReactNode {
  const { snapshot, features, notify } = useApp();
  const start = useStartTask();
  const system = snapshot.systems.find((candidate) => candidate.id === task.systemId);
  const waiting = task.stage === 'todo';
  const pending = openPendingCount(snapshot, task.id);
  const labelled = task.cardId !== undefined || (showSystem && system !== undefined);
  // Uma tarefa que acompanha um card anda no Azure, até o app conseguir mover cards sozinho.
  const followsAzure = task.card !== undefined && !features.cardsMove;

  const finished = (): void => notify(pending > 0 ? t.local.finishedWithPending(pending) : t.local.finished);
  const on = snapshot.focus?.taskId === task.id;

  return (
    <article
      className={cx(
        'card flex flex-col gap-2.5 rounded-md border border-border bg-card p-3.5',
        'has-[.card-link:hover]:border-border-strong has-[.card-link:hover]:shadow-sm',
      )}
    >
      {/* A linha acima do título é para o número do card e o sistema. Sem nenhum dos dois, quem pediu fica ao lado do título. */}
      {labelled ? (
        <header className="flex min-h-6 items-center gap-2">
          {task.cardId === undefined ? null : <Code className="shrink-0 whitespace-nowrap text-muted-foreground">{task.cardId}</Code>}
          <span className="min-w-0 flex-1 truncate text-caption text-muted-foreground">{showSystem ? system?.name : null}</span>
          {task.requestedBy ? <Requester name={task.requestedBy} /> : null}
        </header>
      ) : null}

      <h3 className="flex items-start gap-2 font-sans leading-snug font-medium">
        <a href={hrefFor(taskRoute(task))} className="card-link min-w-0 flex-1">
          {task.title}
        </a>
        {on ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-accent px-1.5 py-0.5 text-xs font-semibold text-accent-foreground">
            <span aria-hidden className="size-1.5 rounded-full bg-success" />
            {t.now.on}
          </span>
        ) : null}
        {!labelled && task.requestedBy ? <Requester name={task.requestedBy} /> : null}
      </h3>

      {waiting ? null : features.pipelines ? (
        <div className="flex flex-col gap-1.5">
          <RouteDots task={task} now={now} />
          <p className="text-caption leading-snug text-muted-foreground">{whereItIs(task, now)}</p>
        </div>
      ) : task.stoppedAt ? (
        // Sem caminho de subida para mostrar, o cartão diz a coisa mais útil que sabe: o "onde parei".
        <p className="line-clamp-3 text-caption leading-snug text-muted-foreground">“{task.stoppedAt.note}”</p>
      ) : null}

      {task.priority === 1 || task.dueOn || pending > 0 ? (
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          {task.priority === 1 ? <UrgentMark /> : null}
          {task.dueOn ? <DuePill dueOn={task.dueOn} now={now} /> : null}
          {pending > 0 ? (
            <Pill tone="neutral" icon={<ListChecks aria-hidden className="size-3.5 text-muted-foreground" />}>
              {t.pending.count(pending)}
            </Pill>
          ) : null}
        </p>
      ) : null}

      {followsAzure ? (
        task.card?.arrivedAt ? (
          <p>
            <Pill tone="info">{t.cards.arrived}</Pill>
          </p>
        ) : null
      ) : waiting ? (
        <Button size="sm" className="w-full" aria-label={t.tasks.startNamed(task.title)} onClick={() => start(task)}>
          {t.tasks.start}
        </Button>
      ) : features.pipelines ? null : (
        // Sem pipelines, nada mais consegue dizer que a tarefa acabou.
        <ConcludeButton task={task} size="sm" className="w-full" onDone={finished} />
      )}
    </article>
  );
}

/** Um ponto que diferencia as colunas numa olhada; o nome continua dizendo qual é qual. */
const STAGE_DOT: Record<Exclude<TaskStage, 'done'>, string> = {
  todo: 'border-[1.5px] border-input',
  doing: 'bg-primary',
  homologation: 'bg-warning',
  ready: 'bg-success',
};

function Column({
  stage,
  tasks,
  now,
  showSystem,
  note,
  footer,
}: {
  stage: Exclude<TaskStage, 'done'>;
  tasks: Task[];
  now: Date;
  showSystem: boolean;
  note?: ReactNode;
  footer?: ReactNode;
}): ReactNode {
  const headingId = `column-${stage}`;
  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-muted/60 p-3">
      <header className="flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1 px-1">
        <span aria-hidden className={cx('size-2.5 shrink-0 rounded-full', STAGE_DOT[stage])} />
        <h2 id={headingId} className="font-heading text-[0.9375rem] font-semibold">
          {t.stage[stage]}
        </h2>
        <span className="inline-grid h-5 min-w-5 place-items-center rounded-md bg-card px-1.5 text-xs font-semibold text-muted-foreground tabular-nums">{tasks.length}</span>
        {note}
      </header>
      {tasks.length === 0 ? (
        <p className="px-1 pb-1 text-sm text-muted-foreground">{t.tasks.emptyColumn}</p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {tasks.map((task) => (
            <li key={task.id}>
              <TaskCard task={task} now={now} showSystem={showSystem} />
            </li>
          ))}
        </ul>
      )}
      {footer}
    </section>
  );
}

/** "Atualizar cards": lê agora os cards da pessoa no Azure, em vez de esperar a próxima verificação. */
function RefreshCards(): ReactNode {
  const { api, notify } = useApp();
  const [busy, setBusy] = useState(false);

  async function refresh(): Promise<void> {
    setBusy(true);
    const before = new Set(api.getSnapshot().tasks.map((task) => task.id));
    try {
      await api.refreshCards();
      const arrived = api.getSnapshot().tasks.filter((task) => !before.has(task.id) && task.card?.arrivedAt).length;
      notify(arrived > 0 ? t.cards.newOnes(arrived) : t.cards.refreshed);
    } catch {
      // O que deu errado aparece na conexão do Azure.
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button busy={busy} icon={<RefreshCw aria-hidden className="size-4" />} onClick={() => void refresh()}>
      {busy ? t.cards.refreshing : t.cards.refresh}
    </Button>
  );
}

export function TasksScreen(): ReactNode {
  const { snapshot, features, now, systemId } = useApp();
  const inSystem = useSystemFilter();
  const tasks = snapshot.tasks.filter((task) => inSystem(task.systemId));
  const open = tasks.filter((task) => task.stage !== 'done');
  const limit = snapshot.settings.maxTasksInProgress;
  const stages = boardStages(features);
  // Uma tarefa em algum ponto do caminho da subida, vista enquanto esse caminho não pode ser mostrado, ainda está sendo feita.
  const columnOf = (task: Task): TaskStage =>
    task.stage === 'done' || stages.includes(task.stage) ? task.stage : 'doing';
  const inStage = (stage: TaskStage): Task[] => tasks.filter((task) => columnOf(task) === stage).sort(byUrgency);
  const doing = inStage('doing');
  const done = inStage('done');
  const requests = snapshot.inbox.filter((item) => item.systemId === undefined || inSystem(item.systemId)).length;
  const readAt = snapshot.connections.find((connection) => connection.id === 'azure')?.cardsReadAt;

  return (
    <>
      <ScreenHeader
        title={t.tasks.title}
        intro={
          <>
            {t.tasks.count(open.length)}
            {/* Quando os cards foram lidos do Azure pela última vez, onde há cards. */}
            {features.cards && readAt ? <span className="block text-caption">{t.cards.checked(timeAgo(readAt, now))}</span> : null}
          </>
        }
        actions={features.cards ? <RefreshCards /> : undefined}
      />
      <div className={cx('grid items-start gap-4 md:grid-cols-2', stages.length > 2 && 'xl:grid-cols-4')}>
        {stages.map((stage) => (
          <Column
            key={stage}
            stage={stage}
            tasks={stage === 'doing' ? doing : inStage(stage)}
            now={now}
            showSystem={systemId === null}
            note={
              stage === 'doing' && doing.length > limit ? (
                <span className="inline-flex items-center gap-1 text-caption text-muted-foreground">
                  <ToneIcon tone="warn" className="size-3.5" />
                  {t.overview.overLimit(limit)}
                </span>
              ) : undefined
            }
            footer={
              // O que ainda é um pedido solto é a próxima coisa a cair nesta coluna.
              stage === 'todo' && requests > 0 ? (
                <a
                  href={hrefFor({ screen: 'inbox' })}
                  className="flex items-center gap-2 rounded-md border border-dashed border-border-strong px-3.5 py-2.5 text-sm text-muted-foreground hover:border-input hover:text-foreground"
                >
                  <Inbox aria-hidden className="size-4 shrink-0" />
                  <span className="min-w-0 flex-1">{t.tasks.inboxWaiting(requests)}</span>
                  <ChevronRight aria-hidden className="size-4 shrink-0" />
                </a>
              ) : undefined
            }
          />
        ))}
      </div>

      {done.length > 0 ? (
        <section aria-labelledby="column-done" className="flex flex-col gap-3">
          <h2 id="column-done" className="text-[0.9375rem] font-semibold">
            {t.stage.done} <span className="font-normal text-muted-foreground">{done.length}</span>
          </h2>
          <ul className="flex flex-col divide-y divide-border rounded-lg border border-border bg-card">
            {done.map((task) => (
              <li key={task.id}>
                <a
                  href={hrefFor(taskRoute(task))}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-muted"
                >
                  {task.cardId === undefined ? null : <Code className="text-muted-foreground">{task.cardId}</Code>}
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
