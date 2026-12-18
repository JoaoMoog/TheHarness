import { LooseLinksNotice } from '@/components/trail';
import { canSolve } from '@/components/agent-solve';
import { CertaintyChip } from '@/components/certainty';
import { ArrowUpFromLine, Bot, ChevronDown, ChevronsDownUp, ChevronsUpDown, Code2, Compass, Ellipsis, GitPullRequest, ListChecks, ListTree, Lock, Maximize2, MessageSquare, NotebookPen, Send, SquareKanban, Trash2, TriangleAlert, ListTodo, Wand2, X } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { CardAncestor, InboxItem, Task } from '@shared/domain/model';
import { groupKeys, isUnder, taskTree, visibleRows } from '@shared/domain/tasks/card-tree';
import type { TreeRow } from '@shared/domain/tasks/card-tree';
import { ENVIRONMENT_ORDER } from '@shared/domain/model';
import { daysToDue } from '@shared/domain/control/room';
import { calendarDaysBetween } from '@shared/kernel/time';
import { RELEASE_ACTIVE } from '@shared/domain/delivery/release';
import { openPendingCount } from '@shared/domain/tasks/pending';
import { dueInfo, timeAgo } from '@shared/presentation/format/dates';
import { taskRoute } from '@shared/contracts/routes';
import { nextAction, routeOptionsOf } from '@shared/domain/tasks/route';
import type { NextAction } from '@shared/domain/tasks/route';
import { NextStep } from '@/components/next-step';
import { RouteTrail, routeApplies } from '@/components/journey';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button, Code, Panel, Pill, cx } from '@/components/kit';
import { Pager } from '@/components/pager';
import { pageOf } from '@shared/kernel/page';
import { ConcludeButton, NextSuggestion, useNow } from '@/components/now';
import { Today } from '@/components/day';
import { FromTeams, TaskKind } from '@/components/task-kind';
import { CardTypeBadge, levelRow } from '@/components/card-tree';
import { useApp, useStartTask } from '@/lib/app';
import { useCardFirst } from '@/lib/card-first';
import { tasksWithoutCard, withoutCard } from '@shared/domain/tasks/card-required';
import { bigWithoutCard } from '@shared/domain/vscode/sessions';
import { useCollapsed } from '@/lib/collapsed';
import type { Collapsed } from '@/lib/collapsed';
import { GuessedDue, WaitingChip, WaitingPanel } from '@/components/follow-ups';
import { hrefFor, navigate } from '@/lib/router';
import { EmptyState } from '@/components/help';
import { AgentCrew } from '@/components/agent-crew';
import { AgentWorking, TaskAlerts, UrgentMark, useTaskAlerts } from '@/components/task-signals';
import type { Alert } from '@/components/task-signals';
import { CardChangedPill } from '@/components/card-change';
import { askData } from '@/components/chat/ask-about';
import { t } from '@/textos';
import { TASK_ROW_ATTRIBUTE } from '@/components/shortcuts';
import { RoomHeader, c } from './shared';
import { LaterButton, MeetingSoon, NextStepBox, StillAsk, TimeBar, useOneThing } from '@/components/thread';

/* ------------------------------------------------------------- minhas tarefas */

/** O endereço do pull request mais recente da tarefa: da subida mais adiante, ou da correção do agente. */
export function pullRequestOf(task: Task): string | undefined {
  for (const environment of [...ENVIRONMENT_ORDER].reverse()) {
    const url = task.promotions[environment].pullRequests?.find((each) => !each.done)?.url;
    if (url) return url;
  }
  return task.fix?.branches.find((branch) => branch.pullRequest)?.pullRequest?.url;
}

export function CommentBox({ task }: { task: Task }): ReactNode {
  const { api, notify } = useApp();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const id = useId();
  const hasCard = task.cardId !== undefined;

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    try {
      const where = await api.commentOnCard(task.id, text);
      notify(where === 'card' ? c.tasks.commented : c.tasks.noted);
      setText('');
    } catch {
      notify(c.tasks.commentFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex items-center gap-2 rounded-md border border-border bg-background px-3 has-[input:focus-visible]:border-primary">
      <MessageSquare aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <label htmlFor={id} className="sr-only">
        {c.tasks.commentLabel}
      </label>
      <input
        id={id}
        autoFocus
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder={hasCard ? c.tasks.commentPlaceholder : c.tasks.commentNoCardPlaceholder}
        className="h-9 min-w-0 flex-1 bg-transparent text-sm placeholder:text-muted-foreground focus-visible:outline-none"
      />
      <Button size="sm" type="submit" busy={busy} disabled={!text.trim()} icon={<Send aria-hidden className="size-3.5" />}>
        {c.tasks.commentSend}
      </Button>
    </form>
  );
}

function StoppedEditor({ task, onDone }: { task: Task; onDone: () => void }): ReactNode {
  const { api, notify } = useApp();
  const [note, setNote] = useState(task.stoppedAt?.note ?? '');
  const id = useId();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!note.trim()) return;
        void api.saveStoppedNote(task.id, note.trim()).then(() => {
          notify(c.tasks.stoppedSaved);
          onDone();
        });
      }}
      className="flex flex-col gap-2"
    >
      <label htmlFor={id} className="text-caption font-medium">
        {c.tasks.stoppedLabel}
      </label>
      <textarea
        id={id}
        autoFocus
        value={note}
        onChange={(event) => setNote(event.target.value)}
        className="field-sizing-content min-h-[3lh] rounded-md border border-input bg-background px-3 py-2 text-sm"
      />
      <span className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onDone}>
          {t.common.cancel}
        </Button>
        <Button size="sm" variant="primary" type="submit" disabled={!note.trim()}>
          {c.tasks.stoppedSave}
        </Button>
      </span>
    </form>
  );
}

/** `single`: a Sala de uma coisa por vez, que troca a linha do dia pela barra do tempo que falta. */
export function CurrentTask({ task, single = false }: { task: Task; single?: boolean }): ReactNode {
  const { api, open, features, notify } = useApp();
  const [editing, setEditing] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [more, setMore] = useState(false);
  const [commenting, setCommenting] = useState(false);
  const action = nextAction(task, routeOptionsOf(features));
  // Sem o caminho até a produção (nada conectado), o próximo passo é concluir.
  const routed = routeApplies(task, features);
  const conclude = <ConcludeButton task={task} size="sm" onDone={() => notify(pendingNow > 0 ? t.local.finishedWithPending(pendingNow) : t.local.finished)} />;
  const pr = pullRequestOf(task);
  const branch = task.repositories.find((entry) => entry.branch)?.branch;
  const system = useApp().snapshot.systems.find((each) => each.id === task.systemId);
  const alerts = useTaskAlerts();
  const pendingNow = openPendingCount(useApp().snapshot, task.id);
  const cardFirst = useCardFirst();
  const noCard = cardFirst.required && withoutCard(task);
  const oneThing = useOneThing();
  return (
    <section aria-label={`${c.tasks.youAreIn}: ${task.title}`} data-tour="startTask" className="flex flex-col gap-3 rounded-lg border border-kind-card/50 bg-kind-card/[0.07] p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="rounded-sm bg-kind-card px-1.5 py-0.5 text-[0.6875rem] font-bold tracking-[0.06em] text-background uppercase">{c.tasks.youAreIn}</span>
        {branch ? <Code className="truncate text-muted-foreground">{branch}</Code> : null}
      </div>
      <div>
        <a href={hrefFor(taskRoute(task))} className="font-heading text-base font-semibold hover:underline">
          {task.cardId === undefined ? '' : `#${task.cardId} · `}
          {task.title}
        </a>
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-caption text-muted-foreground">
          {noCard ? (
            <span title={t.cardRequired.badgeHint} className="inline-flex shrink-0 items-center gap-1 rounded bg-warning-soft px-1.5 text-[0.6875rem] font-medium text-warning">
              <TriangleAlert aria-hidden className="size-3" />
              {t.cardRequired.badge}
            </span>
          ) : null}
          {task.card?.type ?? task.cardType ? <CardTypeBadge type={(task.card?.type ?? task.cardType)!} /> : null}
          <span>{[system?.name, task.dueOn ? c.tasks.detail.due(dueInfo(task.dueOn, new Date()).day) : null].filter(Boolean).join(' · ')}</span>
          {task.priority === 1 ? <UrgentMark /> : null}
          <PendingChip task={task} />
          <CardChangedPill task={task} />
        </p>
        {routed ? <RouteTrail task={task} now={new Date()} className="mt-1.5" /> : null}
      </div>
      {editing ? (
        <StoppedEditor task={task} onDone={() => setEditing(false)} />
      ) : (
        <p className="rounded-md border-l-2 border-kind-card bg-background/60 px-3 py-2 text-sm">
          {task.stoppedAt ? (
            <>
              <strong className="font-semibold text-kind-card">{c.tasks.stopped}</strong> {task.stoppedAt.note}
            </>
          ) : (
            <span className="text-muted-foreground">{c.tasks.noStopped}</span>
          )}
        </p>
      )}
      {/* O próximo passo pequeno (uma coisa por vez): o que fazer nos próximos 15 minutos. */}
      <NextStepBox task={task} />
      {oneThing ? <MeetingSoon task={task} /> : null}
      <StillAsk task={task} />
      {/* Uma coisa por vez: o tempo que sobra numa barra. Sem ele, livre até quando, numa linha. */}
      {single ? <TimeBar /> : <Today compact />}
      {/* Depois de "Fazer agora": os agentes aparecem aqui embaixo, trabalhando (os mascotes, 18/12). */}
      <AgentCrew task={task} />
      <AgentWorking task={task} besideCrew />
      {/* A Subida de hoje já está no caminho da tarefa: o aviso não repete. */}
      <TaskAlerts task={task} alerts={(alerts.get(task.id) ?? []).filter((alert) => !(routed && alert.promotionToday))} />
      <WaitingPanel task={task} compact />
      {/* Comentar no card fica em "Mais": a caixa aberta o tempo todo pesava na Sala (0.61.0). */}
      {commenting ? <CommentBox task={task} /> : null}
      {/* O caminho até a produção e só o próximo passo como botão; o resto fica em "Mais". */}
      <div className="flex flex-wrap items-center gap-2" data-next-step>
        {routed ? <NextStep task={task} action={action} compact /> : conclude}
        <LaterButton task={task} />
        <Popover open={more} onOpenChange={setMore}>
          <PopoverTrigger asChild>
            <Button size="sm" variant="ghost" icon={<Ellipsis aria-hidden className="size-3.5" />} aria-label={t.sala.trail.moreFor(task.title)}>
              {t.sala.trail.more}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-[min(18rem,calc(100vw-1.5rem))] p-1.5" aria-label={t.sala.trail.moreFor(task.title)}>
            <ul className="flex flex-col" onClick={(event) => (event.target as HTMLElement).closest('button,a') && setMore(false)}>
              {features.branches && task.repositories.length > 0 ? (
                <li>
                  <button type="button" className={MENU_ITEM} onClick={() => void api.openTaskInEditor(task.id).then(() => notify(c.tasks.openedEditor))}>
                    <Code2 aria-hidden className="size-4 text-muted-foreground" />
                    {c.tasks.openEditor}
                  </button>
                </li>
              ) : null}
              {canSolve(task, features.ai) && task.solve?.status !== 'waiting' ? (
                <li>
                  <button type="button" className={MENU_ITEM} aria-label={t.resolver.openFor(task.title)} onClick={() => open({ kind: 'agent-flow', taskId: task.id, fromButton: true })}>
                    <Bot aria-hidden className="size-4 text-muted-foreground" />
                    {t.resolver.open}
                  </button>
                </li>
              ) : null}
              <li>
                <button type="button" className={MENU_ITEM} aria-expanded={commenting} onClick={() => setCommenting(!commenting)}>
                  <MessageSquare aria-hidden className="size-4 text-muted-foreground" />
                  {c.tasks.commentOnCard}
                </button>
              </li>
              <li>
                <button type="button" className={MENU_ITEM} onClick={() => setEditing(true)}>
                  <NotebookPen aria-hidden className="size-4 text-muted-foreground" />
                  {c.tasks.noteStopped}
                </button>
              </li>
              {pr ? (
                <li>
                  <a href={pr} target="_blank" rel="noreferrer" className={MENU_ITEM}>
                    <GitPullRequest aria-hidden className="size-4 text-muted-foreground" />
                    {c.tasks.viewPr}
                  </a>
                </li>
              ) : null}
              {features.pipelines && task.promotions.hml.status === 'not-started' && action.kind !== 'promote' ? (
                <li>
                  <button type="button" className={MENU_ITEM} onClick={() => open({ kind: 'promote', taskId: task.id, environment: 'hml' })}>
                    <ArrowUpFromLine aria-hidden className="size-4 text-muted-foreground" />
                    {c.tasks.toHomolog}
                  </button>
                </li>
              ) : null}
              {task.waitingOn ? null : (
                <li>
                  <button type="button" className={MENU_ITEM} aria-label={t.followUp.dialog.openFor(task.title)} onClick={() => open({ kind: 'waiting-on', taskId: task.id })}>
                    <Lock aria-hidden className="size-4 text-muted-foreground" />
                    {t.followUp.dialog.open}
                  </button>
                </li>
              )}
              <li>
                <button type="button" className={MENU_ITEM} aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>
                  <Compass aria-hidden className="size-4 text-muted-foreground" />
                  {t.now.suggestTitle}
                </button>
              </li>
              {noCard ? (
                <li>
                  <button type="button" className={MENU_ITEM} onClick={() => cardFirst.forTask(task)}>
                    <SquareKanban aria-hidden className="size-4 text-muted-foreground" />
                    {t.cardRequired.makeCard}
                  </button>
                </li>
              ) : null}
              <li>
                <button type="button" className={cx(MENU_ITEM, 'text-destructive')} onClick={() => open({ kind: 'delete-task', taskId: task.id })}>
                  <Trash2 aria-hidden className="size-4" />
                  {t.deleteTask.action}
                </button>
              </li>
            </ul>
            {routed ? <div className="border-t border-border px-1.5 pt-1.5">{conclude}</div> : null}
          </PopoverContent>
        </Popover>
      </div>
      {/* Numa tarefa, "Por onde começo?" só mostra uma sugestão; a tarefa atual só muda com "Começar". */}
      {choosing ? (
        <div className="rounded-md border border-border bg-background/60 p-3">
          <NextSuggestion onStarted={() => setChoosing(false)} showDay={false} />
        </div>
      ) : null}
    </section>
  );
}

/** As pendências abertas de uma tarefa: marcar uma é na tela dela, a um clique daqui. */
export function PendingChip({ task }: { task: Task }): ReactNode {
  const { snapshot } = useApp();
  const pending = openPendingCount(snapshot, task.id);
  if (pending === 0) return null;
  return (
    <a href={hrefFor(taskRoute(task))} className="inline-flex shrink-0 items-center gap-1 rounded bg-muted px-1.5 text-[0.6875rem] font-medium text-foreground hover:underline">
      <ListChecks aria-hidden className="size-3" />
      {c.tasks.pending(pending)}
    </a>
  );
}

function nextDetail(task: Task, now: Date): string {
  const d = c.tasks.detail;
  const parts: string[] = [];
  if (task.dueOn) parts.push(d.due(dueInfo(task.dueOn, now).day));
  const idle = calendarDaysBetween(new Date(task.lastActivityAt), now);
  if (idle >= 3 && task.stage !== 'done') parts.push(d.stalled(idle));
  parts.push(task.stage === 'homologation' ? d.homologation : task.stage === 'ready' ? d.ready : task.stage === 'doing' ? d.doing : d.todo);
  if (task.requestedBy) parts.push(d.from(task.requestedBy));
  return parts.join(' · ');
}

/** O caminho na árvore com os tipos do jeito que o Azure chama: "Initiative RTB › Epic Cobrança". */
const rawPath = (path: readonly CardAncestor[]): string => path.map((each) => `${each.type} ${each.title}`).join(' › ');

/** O recuo de cada nível da árvore: o bastante para ver quem está dentro de quem, sem empurrar o título para fora. */
/** Uma linha dos menus "Mais": o mesmo jeito do "Mais ações" do alto. */
/** Passos em que não há nada a apertar: a tarefa espera a pipeline, o PR ou acabou. */
const PASSIVE_STEPS: ReadonlySet<NextAction['kind']> = new Set(['wait', 'none']);

export const MENU_ITEM = 'flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted';

export const indentOf = (depth: number, toggles = false): { paddingLeft: string } => ({ paddingLeft: `${(toggles ? 0.5 : 1) + depth * (toggles ? 1.25 : 0.875)}rem` });

/** As guias da árvore à esquerda da linha: uma por nível acima dela. */
export function TreeGuides({ depth, toggles = false }: { depth: number; toggles?: boolean }): ReactNode {
  if (depth === 0) return null;
  return (
    <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0">
      {Array.from({ length: depth }, (_, level) => (
        // Com a setinha, a guia desce do meio da setinha do nível de cima.
        <span key={level} className="absolute inset-y-0 w-px bg-border" style={{ left: toggles ? `${1.25 + level * 1.25}rem` : `${1.25 + level * 0.875}rem` }} />
      ))}
    </span>
  );
}

/**
 * A setinha de recolher e expandir uma linha com algo dentro. Uma linha sem
 * nada dentro ganha o mesmo espaço vazio, para os títulos ficarem alinhados.
 */
export function TreeToggle({ rowKey, title, inside, collapsed }: { rowKey: string; title: string; inside: number; collapsed?: Collapsed }): ReactNode {
  if (!collapsed) return null;
  if (inside === 0) return <span aria-hidden className="size-6 shrink-0" />;
  const closed = collapsed.keys.has(rowKey);
  return (
    <button
      type="button"
      aria-expanded={!closed}
      aria-label={closed ? c.tasks.tree.expand(title) : c.tasks.tree.collapse(title)}
      title={closed ? c.tasks.tree.expand(title) : c.tasks.tree.collapse(title)}
      onClick={() => collapsed.toggle(rowKey)}
      className="grid size-6 shrink-0 cursor-pointer place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
    >
      <ChevronDown aria-hidden className={cx('size-4 transition-transform', closed && '-rotate-90')} />
    </button>
  );
}

/** Os níveis escondidos acima da linha (um Épico com uma Feature só), numa linha curta e apagada. */
export function Skipped({ skipped }: { skipped: readonly CardAncestor[] }): ReactNode {
  if (skipped.length === 0) return null;
  return (
    <span className="block truncate text-[0.6875rem] leading-tight text-muted-foreground" title={rawPath(skipped)}>
      {rawPath(skipped)} ›
    </span>
  );
}

/**
 * Um card de cima que não é da pessoa (a Iniciativa, uma Feature com várias tarefas dela): só agrupa.
 * Clicar nele abre o card no app, numa janela com o que ele é e faz, o estado e os filhos: nunca leva ao Azure.
 */
export function TreeCardRow({ row, systemName, collapsed }: { row: TreeRow<Task>; systemName?: string; collapsed?: Collapsed }): ReactNode {
  const { open } = useApp();
  const card = row.card!;
  // Do board (18/12): a coluna em que está ("Backlog", "0.4", "Done"); sem coluna, o estado.
  const column = card.column ?? card.state;
  const inside = row.inside > 0 ? c.tasks.tree.inside(row.inside) : row.below ? c.tasks.tree.below(row.below) : undefined;
  return (
    <li
      className={cx('relative flex items-center gap-2 py-2 pr-4', levelRow(card.type))}
      data-level-row={card.type}
      style={indentOf(row.depth, collapsed !== undefined)}
      aria-label={[`${card.type} ${card.title}`, column, inside].filter(Boolean).join(', ')}
      data-board-card={card.state !== undefined ? card.id : undefined}
    >
      <TreeGuides depth={row.depth} toggles={collapsed !== undefined} />
      <TreeToggle rowKey={row.key} title={card.title} inside={Math.max(row.inside, row.below ?? 0)} collapsed={collapsed} />
      <ListTree aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">
        <Skipped skipped={row.skipped} />
        <button
          type="button"
          data-card-open={card.id}
          title={t.cardStatus.seeFor(card.title)}
          onClick={() => open({ kind: 'card-status', cardId: card.id, title: card.title })}
          className={cx(
            'line-clamp-2 cursor-pointer text-left text-sm font-semibold hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
            card.closed && 'font-medium text-muted-foreground',
          )}
        >
          {card.title}
        </button>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-caption text-muted-foreground">
          <CardTypeBadge type={card.type} />
          {column ? (
            <span title={c.tasks.tree.column(column)} data-board-column className={cx('rounded border px-1.5 leading-4', card.closed ? 'border-success/40 text-success' : 'border-border text-foreground')}>
              {column}
            </span>
          ) : null}
          <span>{[card.assignedTo, systemName, inside].filter(Boolean).join(' · ')}</span>
        </span>
      </span>
    </li>
  );
}

function TaskRow({
  task,
  depth = 0,
  inside = 0,
  skipped = [],
  rowKey,
  collapsed,
  alerts = [],
}: {
  task: Task;
  depth?: number;
  inside?: number;
  skipped?: readonly CardAncestor[];
  rowKey?: string;
  collapsed?: Collapsed;
  alerts?: readonly Alert[];
}): ReactNode {
  const { api, now, snapshot, features, open } = useApp();
  const start = useStartTask();
  const cardFirst = useCardFirst();
  // Uma tarefa só do Maestro, com o Azure ligado: o que falta é o card (ou excluir).
  const noCard = cardFirst.required && withoutCard(task);
  const n = c.tasks.next;
  const days = daysToDue(task, now);
  const system = snapshot.systems.find((each) => each.id === task.systemId);
  const type = task.card?.type ?? task.cardType;
  // Um card que ainda tem filhos abertos (dela ou de outra pessoa) não fecha: o trabalho é lá dentro.
  const blocked = Math.max(task.card?.openChildren ?? 0, inside);
  // Já numa Subida marcada: não há o que agendar de novo.
  const inRelease = (snapshot.releases ?? []).some((release) => RELEASE_ACTIVE.includes(release.status) && release.taskIds.includes(task.id));
  // Só o próximo passo como botão. Um card que agrupa outros, ou já numa Subida, abre; a tarefa ainda não começada começa;
  // uma em andamento que não é a de agora vira a de agora; as outras mostram o próximo passo do caminho até a produção.
  const step = nextAction(task, routeOptionsOf(features));
  const current = snapshot.focus?.taskId === task.id;
  const simple = noCard
    ? { label: t.cardRequired.makeCard, run: () => cardFirst.forTask(task) }
    : inside > 0 || (task.stage === 'ready' && inRelease)
      ? { label: n.open, run: () => navigate(taskRoute(task)) }
      : task.stage === 'todo'
        ? { label: n.start, run: () => start(task) }
        : task.stage === 'doing' && !current
          ? { label: n.focus, run: () => void api.focusTask(task.id) }
          : !routeApplies(task, features) || PASSIVE_STEPS.has(step.kind)
            ? { label: n.open, run: () => navigate(taskRoute(task)) }
            : null;
  return (
    <li
      className={cx('relative flex items-center gap-3 py-2.5 pr-4', levelRow(type))}
      style={indentOf(depth, collapsed !== undefined)}
      data-ask={askData({ kind: 'task', id: task.id, label: `${task.cardId === undefined ? '' : `#${task.cardId} `}${task.title}` })}
    >
      <TreeGuides depth={depth} toggles={collapsed !== undefined} />
      <TreeToggle rowKey={rowKey ?? task.id} title={task.title} inside={inside} collapsed={collapsed} />
      <span aria-hidden className={cx('size-2 shrink-0 rounded-full', days !== undefined && days <= 1 ? 'bg-destructive' : task.stage === 'doing' ? 'bg-kind-card' : 'bg-border-strong')} />
      <span className="min-w-0 flex-1">
        <Skipped skipped={skipped} />
        <a href={hrefFor(taskRoute(task))} {...{ [TASK_ROW_ATTRIBUTE]: '' }} className={cx('line-clamp-2 text-sm hover:underline', inside > 0 ? 'font-semibold' : 'font-medium')}>
          {task.cardId === undefined ? '' : `#${task.cardId} `}
          {task.title}
        </a>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-caption text-muted-foreground">
          {noCard ? (
            <span title={t.cardRequired.badgeHint} className="inline-flex shrink-0 items-center gap-1 rounded bg-warning-soft px-1.5 text-[0.6875rem] font-medium text-warning" data-testid="no-card-badge">
              <TriangleAlert aria-hidden className="size-3" />
              {t.cardRequired.badge}
            </span>
          ) : null}
          {type ? <CardTypeBadge type={type} /> : null}
          <TaskKind effort={task.effort} />
          <span>
            <span className="font-medium text-foreground/80">{system?.name ?? c.tasks.tree.noSystem}</span> · {nextDetail(task, now)}
          </span>
          <GuessedDue task={task} />
          <WaitingChip task={task} />
          {blocked > 0 ? (
            <span title={c.tasks.tree.blockedHint} className="inline-flex shrink-0 items-center gap-1 rounded bg-warning-soft px-1.5 text-[0.6875rem] font-medium text-warning">
              <Lock aria-hidden className="size-3" />
              {c.tasks.tree.blocked(blocked)}
            </span>
          ) : null}
          {task.priority === 1 ? <UrgentMark /> : null}
          <PendingChip task={task} />
          {task.card?.arrivedAt ? <Pill tone="info">{t.cards.arrived}</Pill> : null}
          <CardChangedPill task={task} />
        </span>
        {/* O agente trabalhando agora e o que precisa da pessoa, com o botão que resolve. */}
        {task.stage !== 'todo' && inside === 0 && routeApplies(task, features) ? <RouteTrail task={task} now={now} className="mt-1" /> : null}
        <AgentWorking task={task} className="mt-1" />
        <TaskAlerts task={task} alerts={alerts} className="mt-1.5" />
      </span>
      {noCard ? (
        <span className="flex shrink-0 items-center gap-1">
          <Button size="sm" className="border-kind-card/70 text-kind-card" onClick={simple!.run} aria-label={`${simple!.label}: ${task.title}`}>
            {simple!.label}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon={<Trash2 aria-hidden className="size-4" />}
            aria-label={`${t.deleteTask.action}: ${task.title}`}
            title={t.deleteTask.action}
            onClick={() => open({ kind: 'delete-task', taskId: task.id })}
          />
        </span>
      ) : simple ? (
        <Button size="sm" variant={inside > 0 ? 'ghost' : undefined} onClick={simple.run} aria-label={`${simple.label}: ${task.title}`}>
          {simple.label}
        </Button>
      ) : (
        <span className="flex shrink-0 flex-wrap justify-end gap-1.5">
          <NextStep task={task} action={step} compact />
        </span>
      )}
    </li>
  );
}

/** Quantos pedidos soltos cabem numa página: o resto fica nas setas. */
const LOOSE_PAGE = 5;

/**
 * Os pedidos soltos (do Teams, do microfone, anotados) em páginas de 5, cada
 * um com "Criar card" e o X de desconsiderar (18/12, pedido do João).
 */
export function LooseRequests({ items }: { items: readonly InboxItem[] }): ReactNode {
  const [page, setPage] = useState(0);
  const shown = pageOf(items, page, LOOSE_PAGE);
  return (
    <>
      {shown.items.map((item) => (
        <LooseRequest key={item.id} item={item} />
      ))}
      {shown.pages > 1 ? (
        <li className="px-4 py-1.5">
          <Pager label={t.inbox.loosePages} page={shown} onPage={setPage} />
        </li>
      ) : null}
    </>
  );
}

export function LooseRequest({ item }: { item: InboxItem }): ReactNode {
  const { api, setPicked, now, open, notify } = useApp();
  const cardFirst = useCardFirst();
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5">
      <span aria-hidden className="size-2 shrink-0 rounded-full bg-kind-request" />
      {/* Na tela estreita, o título fica numa linha e os botões descem para a de baixo. */}
      <span className="min-w-[14rem] flex-1">
        <span className="flex min-w-0 items-center gap-1.5">
          {/* O pedido inteiro, com "Virar tarefa", "Criar sem a IA", juntar como pendência e descartar, numa janela. */}
          <button
            type="button"
            onClick={() => open({ kind: 'peek', target: { kind: 'inbox', inboxId: item.id } })}
            className="block min-h-6 min-w-0 cursor-pointer truncate text-left text-sm font-medium hover:underline"
          >
            {item.suggestion?.title ?? item.text}
          </button>
          <TaskKind cardType={item.suggestion?.cardType} effort={item.suggestion?.effort} />
        </span>
        <span className="flex min-w-0 items-center gap-1.5 truncate text-caption text-muted-foreground">
          {/* A certeza fica na linha de baixo: na coluna estreita, o título não some. */}
          <CertaintyChip item={item} />
          {item.chat ? <FromTeams chat={item.chat} source={item.source} /> : null}
          <span className="truncate">{[item.chat ? undefined : item.from, timeAgo(item.receivedAt, now)].filter(Boolean).join(' · ')}</span>
        </span>
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-1">
      <Button
        size="sm"
        className="border-kind-card/70 text-kind-card"
        aria-label={`${cardFirst.required ? t.cardRequired.makeCard : c.tasks.makeCard}: ${item.text}`}
        onClick={() => {
          // Com o Azure ligado, o pedido vira card, conferido antes de criar; sem ele, tarefa neste computador.
          if (cardFirst.required) {
            cardFirst.fromRequest(item);
            return;
          }
          setPicked(item.id);
          void api.makeTask(item.id);
        }}
      >
        {cardFirst.required ? t.cardRequired.makeCard : c.tasks.makeCard}
      </Button>
      {/* Não é pedido, ou não é para mim: sai da lista, e nada vai para o Azure nem para o Teams. */}
      <button
        type="button"
        title={t.inbox.ignore}
        aria-label={`${t.inbox.ignore}: ${item.suggestion?.title ?? item.text}`}
        onClick={() => void api.discardInboxItem(item.id).then(() => notify(t.inbox.ignored))}
        className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
        data-loose-ignore
      >
        <X aria-hidden className="size-4" />
      </button>
      </span>
    </li>
  );
}

/** Rápidas, demoradas ou todas: o tamanho que a IA deu a cada pedido. */
export type EffortFilter = 'all' | 'quick' | 'long';
const EFFORT_FILTERS: readonly EffortFilter[] = ['all', 'quick', 'long'];

/**
 * A árvore de "Minhas tarefas" e os pedidos soltos, do jeito que estão agora:
 * o filtro de tamanho e a tarefa atual de fora (ela já aparece em cima).
 */
function useMyTaskTree(effort: EffortFilter): { rows: TreeRow<Task>[]; loose: InboxItem[] } {
  const { snapshot, systemId } = useApp();
  const { task } = useNow();
  // A árvore usa todas as tarefas abertas, até os cards que só agrupam outros: eles viram o cabeçalho dos filhos.
  const rows = useMemo(
    () =>
      taskTree(
        snapshot.tasks.filter((each) => each.id !== task?.id && (systemId === null || each.systemId === systemId)),
        (each) => effort === 'all' || each.effort === effort,
      ),
    [snapshot.tasks, systemId, task?.id, effort],
  );
  const loose = snapshot.inbox
    .filter((item) => item.auto?.step !== 'organizing' && (systemId === null || item.systemId === undefined || item.systemId === systemId))
    .filter((item) => effort === 'all' || item.suggestion?.effort === effort);
  return { rows, loose };
}

export function EffortFilterButtons({ value, onChange }: { value: EffortFilter; onChange: (value: EffortFilter) => void }): ReactNode {
  const { snapshot } = useApp();
  // O filtro só aparece quando a IA já deu tamanho a alguma coisa.
  const sized = snapshot.tasks.some((each) => each.effort) || snapshot.inbox.some((item) => item.suggestion?.effort);
  if (!sized) return null;
  return (
    <div role="group" aria-label={t.teamsKind.filterLabel} className="flex gap-1">
      {EFFORT_FILTERS.map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={value === option}
          onClick={() => onChange(option)}
          className={cx(
            'rounded-md border px-2 py-0.5 text-caption',
            value === option ? 'border-primary bg-accent text-foreground' : 'border-border text-muted-foreground hover:border-border-strong',
          )}
        >
          {t.teamsKind.filter[option]}
        </button>
      ))}
    </div>
  );
}

/** "Expandir tudo" e "Recolher tudo": um botão só, que faz o que ainda dá para fazer. */
export function ExpandAllButton({ rows, collapsed }: { rows: readonly TreeRow<Task>[]; collapsed: Collapsed }): ReactNode {
  const groups = groupKeys(rows);
  if (groups.length === 0) return null;
  const anyOpen = groups.some((key) => !collapsed.keys.has(key));
  return (
    <button
      type="button"
      onClick={() => collapsed.setAll(groups, anyOpen)}
      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-caption text-muted-foreground hover:bg-muted hover:text-foreground"
    >
      {anyOpen ? <ChevronsDownUp aria-hidden className="size-3.5" /> : <ChevronsUpDown aria-hidden className="size-3.5" />}
      {anyOpen ? c.tasks.tree.collapseAll : c.tasks.tree.expandAll}
    </button>
  );
}

/** As linhas da árvore (o que estiver recolhido some) e os pedidos soltos, numa lista só. */
function TaskTreeList({ rows, loose, collapsed, className }: { rows: readonly TreeRow<Task>[]; loose: readonly InboxItem[]; collapsed: Collapsed; className?: string }): ReactNode {
  const { snapshot } = useApp();
  const alerts = useTaskAlerts();
  const systemName = (id: string | undefined): string | undefined => snapshot.systems.find((each) => each.id === id)?.name;
  if (rows.length === 0 && loose.length === 0)
    return <EmptyState compact needs={['azure']} connectText={t.help.empty.blocks.tasks} quietText={t.help.empty.quiet.tasks} className={className} />;
  return (
    <ul aria-label={c.tasks.others} className={cx('divide-y divide-border', className)}>
      {visibleRows(rows, collapsed.keys).map((row) =>
        row.task ? (
          <TaskRow key={row.key} task={row.task} depth={row.depth} inside={row.inside} skipped={row.skipped} rowKey={row.key} collapsed={collapsed} alerts={alerts.get(row.task.id)} />
        ) : (
          <TreeCardRow
            key={row.key}
            row={row}
            collapsed={collapsed}
            systemName={systemName(rows.find((other) => other.task && isUnder(other.task, row.card!.id))?.task?.systemId)}
          />
        ),
      )}
      <LooseRequests items={loose} />
    </ul>
  );
}

/**
 * As tarefas que ficaram só no Maestro (de antes de "tarefa sempre no Azure",
 * ou do Teams): uma linha que explica a marca "Só no Maestro" das linhas e o
 * que fazer com elas. Nada é criado sozinho.
 */
export function NoCardNotice({ className }: { className?: string }): ReactNode {
  const { snapshot, systemId } = useApp();
  const count = tasksWithoutCard(snapshot).filter((task) => systemId === null || task.systemId === systemId).length;
  if (count === 0) return null;
  return (
    <div role="note" className={cx('flex items-start gap-2 bg-warning-soft px-4 py-2.5 text-sm', className)} data-testid="no-card-notice">
      <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
      <p className="min-w-0">
        <span className="font-medium">{t.cardRequired.oldTitle(count)}.</span> <span className="text-muted-foreground">{t.cardRequired.oldHint}</span>
      </p>
    </div>
  );
}

/**
 * As sessões grandes do Copilot no VS Code sem card: uma faixa calma que abre
 * as "Sessões do VS Code" já nas que pedem resposta. Some quando cada uma foi
 * ligada, virou card ou a pessoa disse que não precisa.
 */
export function SessionsNotice({ className }: { className?: string }): ReactNode {
  const { snapshot, open } = useApp();
  const count = bigWithoutCard(snapshot.codeSessions).length;
  if (count === 0) return null;
  return (
    <div role="note" className={cx('flex flex-wrap items-center gap-x-2 gap-y-1 bg-muted/60 px-4 py-2.5 text-sm', className)} data-testid="sessions-notice">
      <Code2 aria-hidden className="size-4 shrink-0 text-kind-agent" />
      <p className="min-w-0 flex-1">
        <span className="font-medium">{t.sessions.notice(count)}.</span> <span className="text-muted-foreground">{t.sessions.noticeHint}</span>
      </p>
      <Button size="sm" variant="ghost" onClick={() => open({ kind: 'code-sessions', only: 'big' })}>
        {t.sessions.noticeOpen}
      </Button>
    </div>
  );
}

/** Abre as "Sessões do VS Code" (só quando o Maestro as lê). */
export function CodeSessionsButton(): ReactNode {
  const { snapshot, open } = useApp();
  if (!snapshot.codeSessions) return null;
  return (
    <Button size="sm" variant="ghost" data-testid="code-sessions-open" icon={<Code2 aria-hidden className="size-3.5" />} title={t.sessions.openHint} onClick={() => open({ kind: 'code-sessions' })}>
      {t.sessions.open}
    </Button>
  );
}

/** Quantos pedidos soltos cabem no painel; os outros estão na tela Tarefas ("Ver todas"). */
const LOOSE_SHOWN = 4;

/**
 * "Reorganizar": abre a conversa com o Maestro como PO, que revisa os cards da
 * pessoa no Azure e propõe o que mudar. Só aparece com o Azure ligado: sem ele
 * não há board para reorganizar.
 */
export function ReorganizeButton(): ReactNode {
  const { open, features } = useApp();
  if (!features.cardsMove) return null;
  return (
    <Button size="sm" variant="ghost" data-testid="reorganize-open" icon={<Wand2 aria-hidden className="size-3.5" />} title={t.reorganize.openHint} onClick={() => open({ kind: 'reorganize' })}>
      {t.reorganize.open}
    </Button>
  );
}

export function MyTasks(): ReactNode {
  const { task } = useNow();
  const id = useId();
  const collapsed = useCollapsed();
  const { rows, loose } = useMyTaskTree('all');
  // Na Sala, só a tarefa atual e a árvore. Filtrar, recolher, atualizar do Azure e o aviso do limite
  // ficam na tela Tarefas (0.77.0; antes no "Ver maior"): menos botões à vista para quem só quer achar a próxima tarefa.
  return (
    <Panel aria-labelledby={id} data-tour="tasks" className="gap-0 py-0">
      <RoomHeader
        id={id}
        icon={<ListTodo aria-hidden className="size-3.5 text-kind-card" />}
        title={c.tasks.title}
        help="tasks"
        action={
          <span className="flex items-center gap-1">
            <ReorganizeButton />
            <a href={hrefFor({ screen: 'tasks' })} title={c.tasks.expandHint} className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium hover:bg-muted">
              <Maximize2 aria-hidden className="size-3.5" />
              {c.tasks.expand}
            </a>
          </span>
        }
      />
      {/* Com a largura toda (a Sala simples), a tarefa atual fica à esquerda e a lista à direita. */}
      <div className="@container">
        <div className="grid grid-cols-1 @4xl:grid-cols-[minmax(0,28rem)_minmax(0,1fr)] @4xl:items-start">
          <div className="flex flex-col gap-3 px-4 pb-3">
            {/* Anotar um pedido mora num lugar só: o botão "Novo pedido ou card" no alto da Sala. */}
            {task ? (
              <CurrentTask task={task} />
            ) : (
              <div data-tour="startTask" className="flex flex-col gap-2 rounded-lg border border-dashed border-border-strong p-3.5 text-sm">
                <p className="font-medium">{c.tasks.noCurrent}</p>
                <NextSuggestion />
              </div>
            )}
          </div>
          <div className="min-w-0 border-t border-border @4xl:border-t-0 @4xl:border-l">
            <NoCardNotice className="border-b border-border" />
            <SessionsNotice className="border-b border-border" />
            <LooseLinksNotice className="border-b border-border" />
            <TaskTreeList rows={rows} loose={loose.slice(0, LOOSE_SHOWN)} collapsed={collapsed} className="max-h-[26rem] overflow-y-auto @4xl:max-h-[32rem]" />
            {loose.length > LOOSE_SHOWN ? (
              <a href={hrefFor({ screen: 'tasks' })} className="block w-full cursor-pointer border-t border-border px-4 py-2 text-left text-caption font-medium text-primary hover:underline">
                {c.tasks.moreLoose(loose.length - LOOSE_SHOWN)}
              </a>
            ) : null}
          </div>
        </div>
      </div>
    </Panel>
  );
}
