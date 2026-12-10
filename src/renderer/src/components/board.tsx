import { ArrowUpRight, CalendarClock, ExternalLink, Flag, GitMerge, LoaderCircle, RefreshCw } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { InboxItem, Task, TaskStage } from '@shared/domain/model';
import { dueInfo } from '@shared/presentation/format/dates';
import type { DueInfo } from '@shared/presentation/format/dates';
import { boardStages } from '@shared/domain/connections/features';
import { byUrgency } from '@shared/domain/tasks/order';
import { buildOverview } from '@shared/domain/tasks/overview';
import { openPendingCount } from '@shared/domain/tasks/pending';
import { taskRoute } from '@shared/contracts/routes';
import type { Route } from '@shared/contracts/routes';
import { isUnder, workTasks } from '@shared/domain/tasks/card-tree';
import { CardTrail } from '@/components/card-tree';
import { CardPending } from '@/components/pending';
import { RouteDots, whereItIs } from '@/components/journey';
import { attentionLine, attentionTone, showsOnCard } from '@/components/attention';
import { Avatar, Button, Code, Pill, Tag, ToneIcon, cx } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { RequestCard } from '@/components/requests';
import { useApp, useStartTask, useSystemFilter } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { CardChangedPill } from '@/components/card-change';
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

interface Alert {
  reason: string;
  tone: Tone;
  /** Um link para fora, como o pull request da correção da IA. */
  url?: string;
  /** A branch da tarefa está atrás desta e dá para juntar sem conflito: o cartão oferece "Atualizar com a dev". */
  updateFrom?: string;
  /** Pronta para homologação: o cartão oferece subir, com a janela de sempre. */
  promoteHml?: boolean;
  /** Um lugar do app que explica o alerta, como a execução que quebrou. */
  to?: Route;
}

/** O que um agente está fazendo agora nesta tarefa, se algum está. */
function agentNow(task: Task): string | null {
  const n = t.overview.agentNow;
  if (task.fix?.status === 'running') return n.fixing;
  if (task.reproduction?.status === 'running') return n.reproducing;
  if (task.prevalidation?.status === 'running' || task.prevalidation?.status === 'queued') return n.prevalidating;
  if (Object.values(task.promotions).some((promotion) => promotion.aiReview?.status === 'running')) return n.reviewing;
  return null;
}

function TaskCard({ task, now, showSystem, alerts }: { task: Task; now: Date; showSystem: boolean; alerts: Alert[] }): ReactNode {
  const { snapshot, features, notify, open } = useApp();
  const start = useStartTask();
  const system = snapshot.systems.find((candidate) => candidate.id === task.systemId);
  const waiting = task.stage === 'todo';
  const pending = openPendingCount(snapshot, task.id);
  const labelled = task.cardId !== undefined || (showSystem && system !== undefined);
  // Uma tarefa que acompanha um card anda no Azure, até o app conseguir mover cards sozinho.
  const followsAzure = task.card !== undefined && !features.cardsMove;

  const finished = (): void => notify(pending > 0 ? t.local.finishedWithPending(pending) : t.local.finished);
  const on = snapshot.focus?.taskId === task.id;
  const working = agentNow(task);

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

      {/* Onde o card fica no Azure: a Feature em que a pessoa atua, e acima dela o Épico e a Iniciativa. */}
      <CardTrail task={task} />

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

      {/* Um agente trabalhando nesta tarefa agora: a pessoa vê sem abrir a tarefa. */}
      {working ? (
        <p className="flex items-center gap-1.5 text-caption text-primary" aria-live="polite">
          <LoaderCircle aria-hidden className="size-3.5 shrink-0 animate-spin" />
          {working}
        </p>
      ) : null}

      {/* O que precisa da pessoa nesta tarefa, no próprio cartão, por inteiro: a coluna é estreita para uma etiqueta. */}
      {alerts.length > 0 ? (
        <ul className="flex flex-col gap-1">
          {alerts.map((alert) => (
            <li key={alert.reason} className="flex items-start gap-1.5 text-caption leading-snug">
              <ToneIcon tone={alert.tone} className="mt-px size-3.5 shrink-0" />
              <span className="flex min-w-0 flex-col items-start gap-0.5 [overflow-wrap:anywhere]">
                {alert.reason}
                {alert.url ? (
                  <a href={alert.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
                    {t.overview.agentNow.openFix}
                    <ExternalLink aria-hidden className="size-3" />
                  </a>
                ) : null}
                {alert.to ? (
                  <a href={hrefFor(alert.to)} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
                    {t.overview.whyBroke}
                  </a>
                ) : null}
                {alert.updateFrom ? <UpdateBranch taskId={task.id} base={alert.updateFrom} /> : null}
                {alert.promoteHml ? (
                  <span>
                    <Button size="sm" variant="ghost" className="-ml-2" icon={<ArrowUpRight aria-hidden className="size-3.5" />} onClick={() => open({ kind: 'promote', taskId: task.id, environment: 'hml' })}>
                      {t.tasks.action.promote(t.environment.hml)}
                    </Button>
                  </span>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {task.priority === 1 || task.dueOn || task.cardChange ? (
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <CardChangedPill task={task} />
          {task.priority === 1 ? <UrgentMark /> : null}
          {task.dueOn ? <DuePill dueOn={task.dueOn} now={now} /> : null}
        </p>
      ) : null}

      {/* As pendências da tarefa, no próprio cartão: marcar uma leva um clique, sem sair do quadro. */}
      <CardPending taskId={task.id} />

      {/* Um card que acabou de chegar do Azure diz isso no cartão, sem uma lista à parte. */}
      {task.card?.arrivedAt ? (
        <p>
          <Pill tone="info">{t.cards.arrived}</Pill>
        </p>
      ) : null}

      {followsAzure ? null : waiting ? (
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
  id,
  title,
  dot,
  count,
  note,
  empty,
  children,
  footer,
}: {
  id: string;
  title: string;
  dot: string;
  count: number;
  note?: ReactNode;
  empty: string;
  children: ReactNode[];
  footer?: ReactNode;
}): ReactNode {
  const headingId = `column-${id}`;
  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-muted/60 p-3">
      <header className="flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1 px-1">
        <span aria-hidden className={cx('size-2.5 shrink-0 rounded-full', dot)} />
        <h2 id={headingId} className="font-heading text-[0.9375rem] font-semibold">
          {title}
        </h2>
        <span className="inline-grid h-5 min-w-5 place-items-center rounded-md bg-card px-1.5 text-xs font-semibold text-muted-foreground tabular-nums">{count}</span>
        {note}
      </header>
      {children.length === 0 ? (
        <p className="px-1 pb-1 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="flex flex-col gap-2.5">{children}</ul>
      )}
      {footer}
    </section>
  );
}

/** "Atualizar com a dev": traz a branch de desenvolvimento para a da tarefa, só neste computador. */
function UpdateBranch({ taskId, base }: { taskId: string; base: string }): ReactNode {
  const { api, notify } = useApp();
  const [busy, setBusy] = useState(false);
  const u = t.overview.branchUpdate;

  async function update(): Promise<void> {
    setBusy(true);
    try {
      const results = await api.updateTaskBranch(taskId);
      for (const done of results) {
        if (done.result === 'merged') notify(u.merged(done.repository, base));
        else if (done.result === 'up-to-date') notify(u.upToDate(done.repository));
        else if (done.result === 'conflict') notify(u.conflict(done.repository, done.conflicts.join(', ')));
        else notify(u.dirty(done.repository));
      }
    } catch {
      notify(u.failed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="max-w-full">
      <Button size="sm" variant="ghost" busy={busy} icon={<GitMerge aria-hidden className="size-3.5" />} onClick={() => void update()} className="-ml-2 h-auto min-h-7 justify-start py-1 text-left whitespace-normal">
        {busy ? u.working : u.action(base)}
      </Button>
    </span>
  );
}

/** "Atualizar cards": lê agora os cards da pessoa no Azure, em vez de esperar a próxima verificação. */
export function RefreshCards(): ReactNode {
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

/**
 * O caminho inteiro do trabalho, numa linha: os pedidos que ainda não viraram
 * tarefa, e as tarefas de "A fazer" até "Pronta". Cada cartão mostra o que
 * precisa da pessoa nele.
 */
export function Board({ front = null }: { front?: number | null }): ReactNode {
  const { snapshot, features, now, systemId } = useApp();
  const inSystem = useSystemFilter();
  // Um card que só agrupa outros (a Iniciativa ou Feature acima das histórias da pessoa) aparece na trilha deles, não como cartão.
  const tasks = workTasks(snapshot.tasks.filter((task) => inSystem(task.systemId))).filter((task) => front === null || isUnder(task, front));
  const limit = snapshot.settings.maxTasksInProgress;
  const stages = boardStages(features);
  // Uma tarefa em algum ponto do caminho da subida, vista enquanto esse caminho não pode ser mostrado, ainda está sendo feita.
  const columnOf = (task: Task): TaskStage =>
    task.stage === 'done' || stages.includes(task.stage) ? task.stage : 'doing';
  const inStage = (stage: TaskStage): Task[] => tasks.filter((task) => columnOf(task) === stage).sort(byUrgency);
  const doing = inStage('doing');
  const done = inStage('done');
  const requests: InboxItem[] = snapshot.inbox.filter((item) => item.systemId === undefined || inSystem(item.systemId));

  const alerts = useMemo(() => {
    const byTask = new Map<string, Alert[]>();
    for (const item of buildOverview(snapshot, now, systemId).attention) {
      // A execução que quebrou numa tarefa vai para o cartão dela, explicada; as que não são de uma tarefa ficam na faixa de ambientes.
      if (item.kind === 'pipeline-failed') {
        const taskId = snapshot.runs.find((run) => run.id === item.runId)?.taskId;
        const line = attentionLine(item, snapshot, now);
        if (!taskId || !line) continue;
        byTask.set(taskId, [...(byTask.get(taskId) ?? []), { reason: `${line.title}: ${line.reason}`, tone: attentionTone(item), to: line.to }]);
        continue;
      }
      if (item.kind === 'environment-drift' || !showsOnCard(item)) continue;
      const line = attentionLine(item, snapshot, now);
      if (!line) continue;
      const alert: Alert = { reason: line.reason, tone: attentionTone(item) };
      if (item.kind === 'fix-ready' && item.url) alert.url = item.url;
      if (item.kind === 'branch-behind' && item.conflicts.length === 0) alert.updateFrom = item.base;
      if (item.kind === 'homologation-ready') alert.promoteHml = true;
      byTask.set(item.taskId, [...(byTask.get(item.taskId) ?? []), alert]);
    }
    return byTask;
  }, [snapshot, now, systemId]);

  return (
    <>
      <div className={cx('grid items-start gap-4 md:grid-cols-2', stages.length > 2 ? 'xl:grid-cols-5' : 'xl:grid-cols-3')}>
        <Column id="requests" title={t.inbox.title} dot="border-[1.5px] border-dashed border-input" count={requests.length} empty={t.inbox.empty}>
          {requests.map((item) => (
            <li key={item.id}>
              <RequestCard item={item} compact />
            </li>
          ))}
        </Column>
        {stages.map((stage) => {
          const list = stage === 'doing' ? doing : inStage(stage);
          return (
            <Column
              key={stage}
              id={stage}
              title={t.stage[stage]}
              dot={STAGE_DOT[stage]}
              count={list.length}
              empty={t.tasks.emptyColumn}
              note={
                stage === 'doing' && doing.length > limit ? (
                  <span className="inline-flex items-center gap-1 text-caption text-muted-foreground">
                    <ToneIcon tone="warn" className="size-3.5" />
                    {t.overview.overLimit(limit)}
                  </span>
                ) : undefined
              }
            >
              {list.map((task) => (
                <li key={task.id}>
                  <TaskCard task={task} now={now} showSystem={systemId === null} alerts={alerts.get(task.id) ?? []} />
                </li>
              ))}
            </Column>
          );
        })}
      </div>

      {done.length > 0 ? (
        <details className="group flex flex-col gap-3">
          <summary className="cursor-pointer text-[0.9375rem] font-semibold">
            <h2 id="column-done" className="inline">
              {t.stage.done} <span className="font-normal text-muted-foreground">{done.length}</span>
            </h2>
          </summary>
          <ul className="mt-3 flex flex-col divide-y divide-border rounded-lg border border-border bg-card">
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
        </details>
      ) : null}
    </>
  );
}
