import {
  ArrowUpFromLine,
  BellRing,
  Bot,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleCheck,
  ClipboardCheck,
  Code2,
  Compass,
  GitPullRequest,
  ListChecks,
  ListTree,
  LoaderCircle,
  Lock,
  Maximize2,
  MessageSquare,
  NotebookPen,
  Play,
  RotateCcw,
  Search,
  Send,
  SlidersHorizontal,
  Sparkles,
  TriangleAlert,
  X,
  Ellipsis,
  Keyboard,
} from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { CardAncestor, InboxItem, Task } from '@shared/domain/model';
import { groupKeys, isUnder, pathOf, taskTree, visibleRows, workTasks } from '@shared/domain/tasks/card-tree';
import type { TreeRow } from '@shared/domain/tasks/card-tree';
import { ENVIRONMENT_ORDER } from '@shared/domain/model';
import {
  LANES,
  buildTimeline,
  bundleByDay,
  daysToDue,
  filterRows,
  forApproval,
  forecasts,
  healthGrid,
  liveFeed,
  roomStats,
} from '@shared/domain/control/room';
import type { Approval, CellState, DayBundle, FeedEvent, Forecast, HealthCell, LaneId, MarkState, RoomTarget, TimelineMark, TimelinePeriod } from '@shared/domain/control/room';
import { calendarDaysBetween, isSameDay } from '@shared/kernel/time';
import { RELEASE_ACTIVE } from '@shared/domain/delivery/release';
import { dayLogStatus, dayLogWaiting } from '@shared/domain/checkin/day-log';
import { dollarsOf } from '@shared/domain/tasks/cost';
import { openPendingCount } from '@shared/domain/tasks/pending';
import { clock, dayAndTime, dayLabel, dueInfo, longDate, shortDate, shortWeekday, timeAgo } from '@shared/presentation/format/dates';
import { taskRoute } from '@shared/contracts/routes';
import { DEFAULT_LAYOUT, ROOM_COLUMNS, blocksIn, canCollapse, hiddenCount, moveBlock, setMode, toggleBlock, visibleBlocks } from '@shared/domain/control/layout';
import type { RoomBlockId, RoomMode } from '@shared/domain/control/layout';
import { ConvertButton, RecognizedNote, useCapture } from '@/components/capture';
import { Button, Code, Modal, Panel, Pill, Segmented, Switch, cx, useDismiss } from '@/components/kit';
import { Kbd } from '@/components/ui/kbd';
import { ListSearch, Pager } from '@/components/pager';
import { pageOf } from '@shared/kernel/page';
import { ConcludeButton, NextSuggestion, useNow } from '@/components/now';
import { Today } from '@/components/day';
import { FromTeams, TaskKind } from '@/components/task-kind';
import { CardTypeBadge } from '@/components/card-tree';
import { useApp, useStartTask } from '@/lib/app';
import { useRoomLayout } from '@/lib/room-layout';
import { MyDayPanel } from '@/components/my-day';
import { useCollapsed } from '@/lib/collapsed';
import type { Collapsed } from '@/lib/collapsed';
import { NoticeBanner, TeamPanel } from '@/components/team';
import { FollowUpsPanel, GuessedDue, WaitingChip, WaitingPanel } from '@/components/follow-ups';
import { FocusModeButton, FocusRoom, FocusSummary, useFocusMode } from '@/components/focus-mode';
import { hrefFor, navigate } from '@/lib/router';
import { EmptyState, HelpTip, SetupBanner } from '@/components/help';
import type { HelpTopicId } from '@shared/domain/help/help';
import { ProductionIncidents } from '@/components/production-incidents';
import { DatadogServices } from '@/components/datadog-services';
import { AwsCostPanel } from '@/components/aws-cost';
import { AgentWorking, RefreshCards, TaskAlerts, UrgentMark, useTaskAlerts } from '@/components/task-signals';
import type { Alert } from '@/components/task-signals';
import { CardChangedPill } from '@/components/card-change';
import { News } from '@/components/news';
import { t } from '@/textos';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TASK_ROW_ATTRIBUTE, openShortcuts, useOpenCheckIn } from '@/components/shortcuts';
import { useRemembered, useRememberedFlag } from '@/lib/remembered';

/**
 * A Sala de controle: todas as funções do app numa tela só. No alto, as ações
 * diretas e os números de agora; à esquerda, as tarefas da pessoa (anotar,
 * comentar no card, onde parei) e o check-in; à direita, a linha do tempo do
 * dia, o fluxo ao vivo, a saúde de cada repositório por ambiente, o que a IA
 * deixou pronto para aprovar e a previsão de prazo de cada sistema. O detalhe
 * de qualquer coisa abre numa janela por cima, sem sair daqui.
 */

const c = t.control;

/* ------------------------------------------------------------ cores por tipo */

type Kind = 'pipeline' | 'release' | 'pr' | 'card' | 'request' | 'agent' | 'danger' | 'ok';

const KIND_TEXT: Record<Kind, string> = {
  pipeline: 'text-kind-pipeline',
  release: 'text-kind-release',
  pr: 'text-kind-pr',
  card: 'text-kind-card',
  request: 'text-kind-request',
  agent: 'text-kind-agent',
  danger: 'text-destructive',
  ok: 'text-success',
};

const KIND_DOT: Record<Kind, string> = {
  pipeline: 'bg-kind-pipeline',
  release: 'bg-kind-release',
  pr: 'bg-kind-pr',
  card: 'bg-kind-card',
  request: 'bg-kind-request',
  agent: 'bg-kind-agent',
  danger: 'bg-destructive',
  ok: 'bg-success',
};

const KIND_EDGE: Record<Kind, string> = {
  pipeline: 'border-b-kind-pipeline',
  release: 'border-b-kind-release',
  pr: 'border-b-kind-pr',
  card: 'border-b-kind-card',
  request: 'border-b-kind-request',
  agent: 'border-b-kind-agent',
  danger: 'border-b-destructive',
  ok: 'border-b-success',
};

const LANE_KIND: Record<LaneId, Kind> = { notices: 'danger', pipelines: 'pipeline', releases: 'release', pullRequests: 'pr', cards: 'card', requests: 'request', agents: 'agent' };

const LANE_BLOCK: Record<LaneId, string> = {
  notices: 'bg-warning/20 text-foreground border-warning/60',
  pipelines: 'bg-kind-pipeline/25 text-foreground border-kind-pipeline/60',
  releases: 'bg-kind-release/25 text-foreground border-kind-release/60',
  pullRequests: 'bg-kind-pr/25 text-foreground border-kind-pr/60',
  cards: 'bg-kind-card/25 text-foreground border-kind-card/60',
  requests: 'bg-kind-request/25 text-foreground border-kind-request/60',
  agents: 'bg-kind-agent/25 text-foreground border-kind-agent/60',
};

/** Um título de seção da Sala: em letras pequenas, com uma nota à direita. */
function RoomHeader({ id, title, hint, action, help }: { id: string; title: string; hint?: ReactNode; action?: ReactNode; help?: HelpTopicId }): ReactNode {
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 pt-3.5 pb-2">
      <span className="flex min-w-0 items-center gap-1">
        <h2 id={id} className="text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">
          {title}
        </h2>
        {help ? <HelpTip topic={help} /> : null}
      </span>
      {hint || action ? (
        <span className="flex items-center gap-2">
          {hint ? <span className="text-xs font-medium text-muted-foreground">{hint}</span> : null}
          {action}
        </span>
      ) : null}
    </header>
  );
}

const cardRef = (task: Pick<Task, 'cardId' | 'title'>): string => (task.cardId === undefined ? task.title : `#${task.cardId}`);

/* --------------------------------------------------------------- ações do alto */

/** Abre o detalhe de algo da Sala: uma janela por cima, ou o endereço de fora (um PR de colega). */
function usePeek(): (target: RoomTarget) => void {
  const { open } = useApp();
  return (target) => open({ kind: 'peek', target });
}

/**
 * As ações do alto da Sala: a busca (Ctrl K), três ações à vista (Anotar
 * pedido, Check-in, Agendar Subida) e o resto em "Mais ações". Todas estão no
 * Ctrl K, com a tecla de cada uma.
 */
function ActionBar(): ReactNode {
  const { open, features } = useApp();
  const checkIn = useOpenCheckIn();
  return (
    <div role="group" aria-label={c.actions.label} data-tour="actions" className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => open({ kind: 'search' })}
        aria-keyshortcuts="Control+K"
        className="inline-flex h-9 min-w-0 cursor-pointer items-center gap-2 rounded-md border border-border bg-background px-3 text-sm text-muted-foreground hover:border-border-strong hover:text-foreground xl:w-[22rem]"
      >
        <Search aria-hidden className="size-4 shrink-0" />
        <span className="truncate max-xl:sr-only">{c.actions.command}</span>
        <Kbd className="ml-auto whitespace-nowrap max-xl:hidden">Ctrl K</Kbd>
      </button>
      <Button icon={<NotebookPen aria-hidden className="size-4" />} aria-keyshortcuts="N" onClick={() => open({ kind: 'capture' })}>
        {c.actions.capture}
      </Button>
      <Button icon={<ClipboardCheck aria-hidden className="size-4" />} aria-keyshortcuts="C" onClick={checkIn}>
        {c.actions.checkin}
      </Button>
      {features.pipelines ? (
        <Button
          icon={<CalendarClock aria-hidden className="size-4" />}
          onClick={() => open({ kind: 'schedule-release' })}
          className="border-kind-release bg-kind-release text-background hover:bg-kind-release/85 hover:text-background"
        >
          {c.actions.schedule}
        </Button>
      ) : null}
      <MoreActions />
    </div>
  );
}

/** "Mais ações": o que não cabe à vista no alto da Sala, num balão, com a tecla ao lado quando há uma. */
function MoreActions(): ReactNode {
  const { open, features } = useApp();
  const { task } = useNow();
  const { on: focusing } = useFocusMode();
  const [shown, setShown] = useState(false);
  const r = t.organize.room;
  const item = 'flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted disabled:cursor-not-allowed disabled:opacity-50';
  const pick = (action: () => void) => () => {
    setShown(false);
    action();
  };
  return (
    <Popover open={shown} onOpenChange={setShown}>
      <PopoverTrigger asChild>
        <Button icon={<Ellipsis aria-hidden className="size-4" />} aria-label={r.more} title={r.moreHint}>
          <span className="max-sm:sr-only">{r.more}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(20rem,calc(100vw-1.5rem))] p-1.5" aria-label={r.more}>
        <p className="px-2.5 pt-1.5 pb-2 text-caption text-muted-foreground">{r.moreHint}</p>
        {/* O foco com a duração para escolher: o mesmo botão de antes, aqui dentro. */}
        {focusing ? null : (
          // Começar o foco fecha o balão; trocar a duração, não.
          <div className="px-1.5 pb-1.5" onClick={(event) => (event.target as HTMLElement).closest('button') && setShown(false)}>
            <FocusModeButton />
          </div>
        )}
        <ul className="flex flex-col">
          {features.pipelines ? (
            <li>
              <button type="button" className={item} onClick={pick(() => open({ kind: 'pick-pipeline' }))}>
                <Play aria-hidden className="size-4 text-muted-foreground" />
                {c.actions.run}
              </button>
            </li>
          ) : null}
          {features.pipelines ? (
            <li>
              <button
                type="button"
                className={item}
                disabled={!task}
                title={task ? c.actions.toHomologNamed(task.title) : c.actions.toHomologNone}
                onClick={pick(() => task && open({ kind: 'promote', taskId: task.id, environment: 'hml' }))}
              >
                <ArrowUpFromLine aria-hidden className="size-4 text-muted-foreground" />
                {c.actions.toHomolog}
              </button>
            </li>
          ) : null}
          {features.pipelines ? (
            <li>
              <button type="button" className={item} onClick={pick(() => open({ kind: 'homolog-notice' }))}>
                <Lock aria-hidden className="size-4 text-muted-foreground" />
                {t.team.notice.create}
              </button>
            </li>
          ) : null}
          <li>
            <button type="button" className={item} onClick={pick(openShortcuts)}>
              <Keyboard aria-hidden className="size-4 text-muted-foreground" />
              {t.organize.keys.open}
              <Kbd className="ml-auto">?</Kbd>
            </button>
          </li>
        </ul>
      </PopoverContent>
    </Popover>
  );
}

/** "AO VIVO" e o relógio: a tela é o que está acontecendo agora. */
function LiveClock(): ReactNode {
  const [time, setTime] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setTime(new Date()), 15_000);
    return () => clearInterval(timer);
  }, []);
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-[0.08em] text-success uppercase" title={c.liveHint}>
        <span aria-hidden className="size-2 animate-pulse rounded-full bg-success" />
        {c.live}
      </span>
      <time dateTime={time.toISOString()} className="font-mono text-base font-semibold text-foreground tabular-nums">
        {clock(time)}
      </time>
      <span>{longDate(time)}</span>
    </span>
  );
}

/* ----------------------------------------------------------------- os números */

function Stat({ label, value, sub, kind, onOpen }: { label: string; value: ReactNode; sub: string; kind: Kind; onOpen: () => void }): ReactNode {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        aria-label={`${label}: ${typeof value === 'string' || typeof value === 'number' ? value : ''}, ${sub}. ${c.stats.open(label)}`}
        className={cx(
          'flex h-full w-full cursor-pointer flex-col items-start gap-0.5 rounded-lg border border-b-[3px] border-border bg-card px-4 py-3 text-left shadow-xs hover:border-border-strong',
          KIND_EDGE[kind],
        )}
      >
        <span className="text-[0.6875rem] font-semibold tracking-[0.08em] text-muted-foreground uppercase">{label}</span>
        <span className={cx('font-mono text-[1.75rem] leading-9 font-semibold tabular-nums', KIND_TEXT[kind])}>{value}</span>
        <span className="text-caption text-muted-foreground">{sub}</span>
      </button>
    </li>
  );
}

function Stats(): ReactNode {
  const { snapshot, now, systemId, open } = useApp();
  const stats = useMemo(() => roomStats(snapshot, now, systemId), [snapshot, now, systemId]);
  const s = c.stats;
  const next = stats.nextRelease;
  const left = next ? Math.max(0, new Date(next.at).getTime() - now.getTime()) : 0;
  const hours = Math.floor(left / 3_600_000);
  const nextValue = next ? (hours < 24 ? s.releaseSoon(hours, Math.floor((left % 3_600_000) / 60_000)) : dayAndTime(next.at, now).split(' ')[0]!) : '—';
  return (
    <ul aria-label={s.label} data-tour="stats" className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
      <Stat label={s.attention} value={stats.attention.count} sub={s.attentionSub(stats.attention.urgent)} kind="danger" onOpen={() => open({ kind: 'peek-list', list: 'attention' })} />
      <Stat label={s.tasks} value={stats.tasks.count} sub={s.tasksSub(stats.tasks.dueSoon)} kind="card" onOpen={() => open({ kind: 'my-tasks' })} />
      <Stat label={s.pipelines} value={stats.pipelines.running} sub={s.pipelinesSub(stats.pipelines.failedToday)} kind="pipeline" onOpen={() => navigate({ screen: 'pipelines' })} />
      <Stat
        label={s.release}
        value={nextValue}
        sub={next ? s.releaseSub(dayAndTime(next.at, now).toLowerCase(), next.tasks) : s.releaseNone}
        kind="release"
        onOpen={() => (next ? open({ kind: 'peek', target: { kind: 'release', releaseId: next.releaseId } }) : open({ kind: 'schedule-release' }))}
      />
      <Stat label={s.reviews} value={stats.reviews.count} sub={s.reviewsSub(stats.reviews.oldest ? timeAgo(stats.reviews.oldest, now).replace(/^há /, '') : null)} kind="pr" onOpen={() => open({ kind: 'peek-list', list: 'reviews' })} />
      <Stat label={s.agents} value={stats.agents.busy} sub={s.agentsSub(t.cost.money(dollarsOf(stats.agents.creditsToday)))} kind="agent" onOpen={() => open({ kind: 'peek-list', list: 'agents' })} />
    </ul>
  );
}

/* ------------------------------------------------------------- minhas tarefas */

function QuickNote(): ReactNode {
  const capture = useCapture();
  const id = useId();
  const formId = useId();
  return (
    <form id={formId} onSubmit={capture.onSubmit} className="flex flex-col gap-1">
      <div className="flex items-center gap-2 rounded-md border border-border bg-background px-3 has-[textarea:focus-visible]:border-primary">
        <NotebookPen aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <label htmlFor={id} className="sr-only">
          {c.tasks.captureLabel}
        </label>
        <textarea
          id={id}
          ref={capture.field}
          rows={1}
          required
          placeholder={c.tasks.capturePlaceholder}
          value={capture.text}
          onChange={(event) => capture.setText(event.target.value)}
          onKeyDown={capture.onKeyDown}
          onPaste={capture.onPaste}
          className="field-sizing-content max-h-[6lh] min-h-9 flex-1 resize-none bg-transparent py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none"
        />
        <span className="flex shrink-0 items-center">
          <ConvertButton formId={formId} variant="ghost" />
          <Button size="sm" variant="ghost" type="submit">
            {c.tasks.captureSave}
          </Button>
        </span>
      </div>
      <RecognizedNote capture={capture} className="px-1" />
    </form>
  );
}

/** O endereço do pull request mais recente da tarefa: da subida mais adiante, ou da correção do agente. */
function pullRequestOf(task: Task): string | undefined {
  for (const environment of [...ENVIRONMENT_ORDER].reverse()) {
    const url = task.promotions[environment].pullRequests?.find((each) => !each.done)?.url;
    if (url) return url;
  }
  return task.fix?.branches.find((branch) => branch.pullRequest)?.pullRequest?.url;
}

function CommentBox({ task }: { task: Task }): ReactNode {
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

function CurrentTask({ task }: { task: Task }): ReactNode {
  const { api, open, features, notify } = useApp();
  const [editing, setEditing] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const pr = pullRequestOf(task);
  const branch = task.repositories.find((entry) => entry.branch)?.branch;
  const system = useApp().snapshot.systems.find((each) => each.id === task.systemId);
  const alerts = useTaskAlerts();
  const pendingNow = openPendingCount(useApp().snapshot, task.id);
  return (
    <section aria-label={`${c.tasks.youAreIn}: ${task.title}`} className="flex flex-col gap-3 rounded-lg border border-kind-card/50 bg-kind-card/[0.07] p-3.5">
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
          {task.card?.type ?? task.cardType ? <CardTypeBadge type={(task.card?.type ?? task.cardType)!} /> : null}
          <span>{[system?.name, task.dueOn ? c.tasks.detail.due(dueInfo(task.dueOn, new Date()).day) : null].filter(Boolean).join(' · ')}</span>
          {task.priority === 1 ? <UrgentMark /> : null}
          <PendingChip task={task} />
          <CardChangedPill task={task} />
        </p>
        {pathOf(task).length > 0 ? (
          <p className="truncate text-[0.6875rem] text-muted-foreground" title={rawPath(pathOf(task))}>
            {rawPath(pathOf(task))}
          </p>
        ) : null}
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
      {/* Com o calendário: livre até quando, a próxima reunião e as de hoje. */}
      <Today />
      <AgentWorking task={task} />
      <TaskAlerts task={task} alerts={alerts.get(task.id) ?? []} />
      <WaitingPanel task={task} compact />
      <CommentBox task={task} />
      <div className="flex flex-wrap gap-2">
        {features.branches && task.repositories.length > 0 ? (
          <Button size="sm" icon={<Code2 aria-hidden className="size-3.5" />} onClick={() => void api.openTaskInEditor(task.id).then(() => notify(c.tasks.openedEditor))}>
            {c.tasks.openEditor}
          </Button>
        ) : null}
        <Button size="sm" icon={<NotebookPen aria-hidden className="size-3.5" />} onClick={() => setEditing(true)} aria-expanded={editing}>
          {c.tasks.noteStopped}
        </Button>
        {pr ? (
          <a href={pr} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-md border border-kind-pr/60 px-3 text-sm font-medium text-kind-pr hover:bg-kind-pr/10">
            <GitPullRequest aria-hidden className="size-3.5" />
            {c.tasks.viewPr}
          </a>
        ) : null}
        {features.pipelines && task.promotions.hml.status === 'not-started' ? (
          <Button size="sm" icon={<ArrowUpFromLine aria-hidden className="size-3.5" />} onClick={() => open({ kind: 'promote', taskId: task.id, environment: 'hml' })}>
            {c.tasks.toHomolog}
          </Button>
        ) : null}
        {task.waitingOn ? null : (
          <Button size="sm" icon={<Lock aria-hidden className="size-3.5" />} aria-label={t.followUp.dialog.openFor(task.title)} onClick={() => open({ kind: 'waiting-on', taskId: task.id })}>
            {t.followUp.dialog.open}
          </Button>
        )}
        <ConcludeButton task={task} size="sm" onDone={() => notify(pendingNow > 0 ? t.local.finishedWithPending(pendingNow) : t.local.finished)} />
        <Button size="sm" variant="ghost" icon={<Compass aria-hidden className="size-3.5" />} aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>
          {t.now.suggestTitle}
        </Button>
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
function PendingChip({ task }: { task: Task }): ReactNode {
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
const indentOf = (depth: number, toggles = false): { paddingLeft: string } => ({ paddingLeft: `${(toggles ? 0.5 : 1) + depth * (toggles ? 1.25 : 0.875)}rem` });

/** As guias da árvore à esquerda da linha: uma por nível acima dela. */
function TreeGuides({ depth, toggles = false }: { depth: number; toggles?: boolean }): ReactNode {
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
function TreeToggle({ rowKey, title, inside, collapsed }: { rowKey: string; title: string; inside: number; collapsed?: Collapsed }): ReactNode {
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
function Skipped({ skipped }: { skipped: readonly CardAncestor[] }): ReactNode {
  if (skipped.length === 0) return null;
  return (
    <span className="block truncate text-[0.6875rem] leading-tight text-muted-foreground" title={rawPath(skipped)}>
      {rawPath(skipped)} ›
    </span>
  );
}

/** Um card de cima que não é da pessoa (a Iniciativa, uma Feature com várias tarefas dela): só agrupa. */
function TreeCardRow({ row, systemName, collapsed }: { row: TreeRow<Task>; systemName?: string; collapsed?: Collapsed }): ReactNode {
  const { open } = useApp();
  const card = row.card!;
  return (
    <li className="relative flex items-center gap-2 py-2 pr-4" style={indentOf(row.depth, collapsed !== undefined)} aria-label={`${card.type} ${card.title}, ${c.tasks.tree.inside(row.inside)}`}>
      <TreeGuides depth={row.depth} toggles={collapsed !== undefined} />
      <TreeToggle rowKey={row.key} title={card.title} inside={row.inside} collapsed={collapsed} />
      <ListTree aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">
        <Skipped skipped={row.skipped} />
        <a href={card.url} target="_blank" rel="noreferrer" title={c.tasks.tree.openInAzure(card.title)} className="line-clamp-2 text-sm font-semibold hover:underline">
          {card.title}
        </a>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-caption text-muted-foreground">
          <CardTypeBadge type={card.type} />
          <span>{[systemName, c.tasks.tree.inside(row.inside)].filter(Boolean).join(' · ')}</span>
        </span>
      </span>
      {/* Um card de cima: o estado dele e de cada filho, numa janela, e dali dá para concluir. */}
      <Button size="sm" variant="ghost" aria-label={t.cardStatus.seeFor(card.title)} onClick={() => open({ kind: 'card-status', cardId: card.id, title: card.title })}>
        {t.cardStatus.see}
      </Button>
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
  const { api, open, now, snapshot } = useApp();
  const start = useStartTask();
  const n = c.tasks.next;
  const days = daysToDue(task, now);
  const system = snapshot.systems.find((each) => each.id === task.systemId);
  const type = task.card?.type ?? task.cardType;
  // Um card que ainda tem filhos abertos (dela ou de outra pessoa) não fecha: o trabalho é lá dentro.
  const blocked = Math.max(task.card?.openChildren ?? 0, inside);
  // Já numa Subida marcada: não há o que agendar de novo.
  const inRelease = (snapshot.releases ?? []).some((release) => RELEASE_ACTIVE.includes(release.status) && release.taskIds.includes(task.id));
  const action =
    inside > 0 || (task.stage === 'ready' && inRelease)
      ? { label: n.open, run: () => navigate(taskRoute(task)) }
      : task.stage === 'todo'
      ? { label: n.start, run: () => start(task) }
      : task.stage === 'doing'
        ? { label: n.focus, run: () => void api.focusTask(task.id) }
        : task.stage === 'ready'
          ? { label: n.schedule, run: () => open({ kind: 'schedule-release', taskIds: [task.id] }) }
          : { label: n.open, run: () => navigate(taskRoute(task)) };
  return (
    <li className="relative flex items-center gap-3 py-2.5 pr-4" style={indentOf(depth, collapsed !== undefined)}>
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
        <AgentWorking task={task} className="mt-1" />
        <TaskAlerts task={task} alerts={alerts} className="mt-1.5" />
      </span>
      <Button size="sm" variant={inside > 0 ? 'ghost' : undefined} onClick={action.run} aria-label={`${action.label}: ${task.title}`}>
        {action.label}
      </Button>
    </li>
  );
}

function LooseRequest({ item }: { item: InboxItem }): ReactNode {
  const { api, setPicked, now, open } = useApp();
  return (
    <li className="flex items-center gap-3 px-4 py-2.5">
      <span aria-hidden className="size-2 shrink-0 rounded-full bg-kind-request" />
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1.5">
          {/* O pedido inteiro, com "Virar tarefa", "Criar sem a IA", juntar como pendência e descartar, numa janela. */}
          <button
            type="button"
            onClick={() => open({ kind: 'peek', target: { kind: 'inbox', inboxId: item.id } })}
            className="block min-w-0 cursor-pointer truncate text-left text-sm font-medium hover:underline"
          >
            {item.suggestion?.title ?? item.text}
          </button>
          <TaskKind cardType={item.suggestion?.cardType} effort={item.suggestion?.effort} />
        </span>
        <span className="flex min-w-0 items-center gap-1.5 truncate text-caption text-muted-foreground">
          {item.chat ? <FromTeams chat={item.chat} /> : null}
          <span className="truncate">{[item.chat ? undefined : item.from, timeAgo(item.receivedAt, now)].filter(Boolean).join(' · ')}</span>
        </span>
      </span>
      <Button
        size="sm"
        className="border-kind-card/70 text-kind-card"
        aria-label={`${c.tasks.makeCard}: ${item.text}`}
        onClick={() => {
          setPicked(item.id);
          void api.makeTask(item.id);
        }}
      >
        {c.tasks.makeCard}
      </Button>
    </li>
  );
}

/** Rápidas, demoradas ou todas: o tamanho que a IA deu a cada pedido. */
type EffortFilter = 'all' | 'quick' | 'long';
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

function EffortFilterButtons({ value, onChange }: { value: EffortFilter; onChange: (value: EffortFilter) => void }): ReactNode {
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
function ExpandAllButton({ rows, collapsed }: { rows: readonly TreeRow<Task>[]; collapsed: Collapsed }): ReactNode {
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
      {loose.map((item) => (
        <LooseRequest key={item.id} item={item} />
      ))}
    </ul>
  );
}

/** Quantos pedidos soltos cabem no painel; os outros estão em "Ver maior". */
const LOOSE_SHOWN = 4;

function MyTasks(): ReactNode {
  const { snapshot, open, features, systemId } = useApp();
  const { task } = useNow();
  const id = useId();
  const [effort, setEffort] = useState<EffortFilter>('all');
  const collapsed = useCollapsed();
  const { rows, loose } = useMyTaskTree(effort);
  // Mais tarefas sendo feitas do que o limite dos Ajustes: o aviso fica no título, onde a pessoa olha.
  const limit = snapshot.settings.maxTasksInProgress;
  const overLimit = workTasks(snapshot.tasks.filter((each) => systemId === null || each.systemId === systemId)).filter((each) => each.stage === 'doing').length > limit;
  return (
    <Panel aria-labelledby={id} data-tour="tasks" className="gap-0 py-0">
      <RoomHeader
        id={id}
        title={c.tasks.title}
        help="tasks"
        hint={snapshot.settings.automatic ? c.tasks.organized : undefined}
        action={
          <>
            {features.cards ? <RefreshCards size="sm" /> : null}
            <Button size="sm" variant="ghost" icon={<Maximize2 aria-hidden className="size-3.5" />} title={c.tasks.expandHint} onClick={() => open({ kind: 'my-tasks' })}>
              {c.tasks.expand}
            </Button>
          </>
        }
      />
      <div className="flex flex-col gap-3 px-4 pb-3">
        {overLimit ? (
          <p className="flex items-center gap-1.5 text-caption font-medium text-warning">
            <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
            {c.tasks.overLimit(limit)}
          </p>
        ) : null}
        <QuickNote />
        {task ? (
          <CurrentTask task={task} />
        ) : (
          <div className="flex flex-col gap-2 rounded-lg border border-dashed border-border-strong p-3.5 text-sm">
            <p className="font-medium">{c.tasks.noCurrent}</p>
            <NextSuggestion />
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <EffortFilterButtons value={effort} onChange={setEffort} />
          <ExpandAllButton rows={rows} collapsed={collapsed} />
        </div>
      </div>
      <TaskTreeList rows={rows} loose={loose.slice(0, LOOSE_SHOWN)} collapsed={collapsed} className="max-h-[26rem] overflow-y-auto border-t border-border" />
      {loose.length > LOOSE_SHOWN ? (
        <button type="button" onClick={() => open({ kind: 'my-tasks' })} className="cursor-pointer border-t border-border px-4 py-2 text-left text-caption font-medium text-primary hover:underline">
          {c.tasks.moreLoose(loose.length - LOOSE_SHOWN)}
        </button>
      ) : null}
    </Panel>
  );
}

/** Abrir uma tarefa de dentro da janela leva para a tela dela: a janela fecha junto. */
function CloseOnNavigate(): null {
  const dismiss = useDismiss();
  useEffect(() => {
    window.addEventListener('hashchange', dismiss);
    return () => window.removeEventListener('hashchange', dismiss);
  }, [dismiss]);
  return null;
}

/**
 * "Minhas tarefas" numa janela maior: a mesma árvore, com espaço para ver a
 * Iniciativa, os Épicos e os filhos de uma vez. O que for recolhido aqui fica
 * recolhido no painel da Sala também.
 */
export function MyTasksDialog(): ReactNode {
  const { close } = useApp();
  const { task } = useNow();
  const [effort, setEffort] = useState<EffortFilter>('all');
  const collapsed = useCollapsed();
  const { rows, loose } = useMyTaskTree(effort);
  return (
    <Modal title={c.tasks.title} onClose={close} width="xl">
      <CloseOnNavigate />
      <div className="flex flex-col gap-3">
        {task ? (
          <p className="text-sm">
            <span className="text-muted-foreground">{c.tasks.youAreIn} </span>
            <a href={hrefFor(taskRoute(task))} className="font-medium hover:underline">
              {task.cardId === undefined ? '' : `#${task.cardId} `}
              {task.title}
            </a>
          </p>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <EffortFilterButtons value={effort} onChange={setEffort} />
          <ExpandAllButton rows={rows} collapsed={collapsed} />
        </div>
        <TaskTreeList rows={rows} loose={loose} collapsed={collapsed} className="-mx-6 border-y border-border" />
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ check-in */

function CheckIn(): ReactNode {
  const { api, snapshot } = useApp();
  const conversation = snapshot.conversation;
  const active = conversation && !conversation.endedAt ? conversation : undefined;
  const turn = active?.turns.find((each) => each.id === active.current);
  const last = active?.turns.at(-1);
  const reading = last?.reading === 'waiting' || last?.reading === 'reading';
  const [text, setText] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const id = useId();
  const k = c.checkin;
  // O lembrete de registrar o dia já apareceu (ou ficou para mais tarde): o painel oferece registrar agora.
  const dayStatus = dayLogStatus(snapshot, new Date());
  const dayWaiting = dayLogWaiting(snapshot, new Date());

  function answer(value: string): void {
    if (!value.trim()) return;
    void api.answerConversation(value.trim(), 'typed');
    setText('');
  }

  return (
    <Panel aria-labelledby={id} data-tour="checkin" className="gap-0 py-0">
      <section id="room-checkin" className="flex flex-col gap-3 p-4">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <h2 id={id} className="flex items-center gap-2 text-sm font-semibold">
            <ClipboardCheck aria-hidden className="size-4 text-kind-request" />
            {k.title}
          </h2>
          <HelpTip topic="checkin" className="mr-auto -ml-1.5" />
          <span className="text-caption text-muted-foreground">{k.hint}</span>
        </header>
        {!active ? (
          <>
            {dayWaiting ? (
              <p data-testid="day-log-waiting" aria-live="polite" className="flex items-start gap-2 rounded-md bg-kind-request/10 px-3 py-2.5 text-sm">
                <BellRing aria-hidden className="mt-0.5 size-4 shrink-0 text-kind-request" />
                {dayStatus === 'snoozed' && snapshot.dayLog?.snoozedUntil
                  ? t.dayLog.snoozed(clock(new Date(snapshot.dayLog.snoozedUntil)))
                  : t.dayLog.waiting}
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">{conversation?.endedAt ? k.done : dayStatus === 'done' ? t.dayLog.done : k.idle}</p>
            )}
            <div className="flex flex-wrap gap-2">
              {dayWaiting ? (
                <>
                  <Button variant="primary" icon={<BellRing aria-hidden className="size-4" />} onClick={() => void api.startConversation({ day: true })}>
                    {t.dayLog.start}
                  </Button>
                  {dayStatus !== 'snoozed' ? (
                    <Button variant="ghost" onClick={() => void api.snoozeDayLog()}>
                      {t.dayLog.later}
                    </Button>
                  ) : null}
                  <Button variant="ghost" icon={<ClipboardCheck aria-hidden className="size-4" />} onClick={() => void api.startConversation()}>
                    {k.start}
                  </Button>
                </>
              ) : (
                <>
                  <Button icon={<ClipboardCheck aria-hidden className="size-4" />} onClick={() => void api.startConversation()}>
                    {k.start}
                  </Button>
                  <Button variant="ghost" icon={<BellRing aria-hidden className="size-4" />} onClick={() => void api.startConversation({ day: true })}>
                    {t.dayLog.start}
                  </Button>
                </>
              )}
            </div>
          </>
        ) : (
          <>
            <p aria-live="polite" className="rounded-md bg-kind-request/10 px-3 py-2.5 text-sm">
              {turn ? turn.question.text : reading ? k.thinking : k.done}
            </p>
            {turn ? (
              <div className="flex flex-wrap gap-2">
                {turn.question.expects === 'yes-no' ? (
                  <>
                    <Button size="sm" onClick={() => answer(k.yes)}>
                      {k.yes}
                    </Button>
                    <Button size="sm" onClick={() => answer(k.no)}>
                      {k.no}
                    </Button>
                  </>
                ) : null}
                <Button size="sm" variant="ghost" onClick={() => void api.skipQuestion()}>
                  {k.skip}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void api.endConversation()}>
                  {k.end}
                </Button>
              </div>
            ) : null}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                answer(text);
              }}
              className="flex items-center gap-2 rounded-md border border-border bg-background px-3 has-[input:focus-visible]:border-primary"
            >
              <label htmlFor={`${id}-reply`} className="sr-only">
                {k.replyLabel}
              </label>
              <input
                id={`${id}-reply`}
                ref={field}
                value={text}
                disabled={!turn}
                onChange={(event) => setText(event.target.value)}
                placeholder={k.reply}
                className="h-9 min-w-0 flex-1 bg-transparent text-sm placeholder:text-muted-foreground focus-visible:outline-none"
              />
              <Button size="sm" type="submit" disabled={!turn || !text.trim()}>
                {k.send}
              </Button>
            </form>
            <a href={hrefFor({ screen: 'conversation' })} className="self-start text-caption font-medium text-primary hover:underline">
              {k.openFull}
            </a>
          </>
        )}
      </section>
    </Panel>
  );
}

/* ----------------------------------------------------------- linha do tempo */

const STATE_ICON: Partial<Record<MarkState, ReactNode>> = {
  ok: <CircleCheck aria-hidden className="size-3 shrink-0" />,
  failed: <X aria-hidden className="size-3 shrink-0" />,
  running: <LoaderCircle aria-hidden className="size-3 shrink-0 animate-spin" />,
  scheduled: <CalendarClock aria-hidden className="size-3 shrink-0" />,
};

const DAY_MS = 86_400_000;

/** Um item da régua: uma marca só, ou (na semana) as marcas de uma raia num dia. */
type Block = { kind: 'mark'; mark: TimelineMark } | { kind: 'bundle'; bundle: DayBundle };

function TimelineView(): ReactNode {
  const { snapshot, now, systemId } = useApp();
  const [period, setPeriod] = useState<TimelinePeriod>('day');
  const [offset, setOffset] = useState(0);
  const timeline = useMemo(() => buildTimeline(snapshot, now, systemId, period, offset), [snapshot, now, systemId, period, offset]);
  const peek = usePeek();
  const id = useId();
  const week = period === 'week';
  const from = new Date(timeline.from).getTime();
  const to = new Date(timeline.to).getTime();
  const span = to - from;
  const at = (iso: string): number => Math.min(100, Math.max(0, ((new Date(iso).getTime() - from) / span) * 100));
  const nowAt = at(now.toISOString());
  const start = new Date(to - (week ? 7 : 1) * DAY_MS);

  const ticks: Array<{ key: string; left: number; label: string }> = week
    ? Array.from({ length: 7 }, (_, index) => {
        const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
        return { key: String(index), left: ((index + 0.5) / 7) * 100, label: `${shortWeekday(day)} ${String(day.getDate()).padStart(2, '0')}` };
      })
    : Array.from({ length: Math.floor((24 - new Date(from).getHours()) / 2) + 1 }, (_, index) => {
        const hour = new Date(from).getHours() + index * 2;
        return { key: String(hour), left: ((hour - new Date(from).getHours()) / (24 - new Date(from).getHours())) * 100, label: `${String(hour).padStart(2, '0')}h` };
      });

  const blocks: Block[] = week
    ? bundleByDay(timeline.marks).map((bundle) => (bundle.marks.length === 1 ? { kind: 'mark', mark: bundle.marks[0]! } : { kind: 'bundle', bundle }))
    : timeline.marks.map((mark) => ({ kind: 'mark', mark }));
  const dayWidth = 100 / 7;
  const startOf = (block: Block): string => (block.kind === 'mark' ? block.mark.start : block.bundle.day);
  const leftOf = (block: Block): number => (week ? Math.floor(at(startOf(block)) / dayWidth) * dayWidth + 0.4 : at(startOf(block)));
  const widthOf = (block: Block): number => (week ? dayWidth - 0.8 : block.kind === 'mark' && block.mark.end ? Math.max(3, at(block.mark.end) - at(block.mark.start)) : 4.5);
  const laneOf = (block: Block): LaneId => (block.kind === 'mark' ? block.mark.lane : block.bundle.lane);

  /** Os itens de uma raia, em linhas: um item que cobriria outro desce para a linha de baixo. */
  function rows(lane: LaneId): Block[][] {
    const placed: Block[][] = [];
    for (const block of blocks.filter((each) => laneOf(each) === lane)) {
      const left = leftOf(block);
      const row = placed.find((line) => line.every((other) => leftOf(other) + widthOf(other) <= left || left + widthOf(block) <= leftOf(other)));
      if (row) row.push(block);
      else placed.push([block]);
    }
    return placed.length > 0 ? placed : [[]];
  }

  /** Da semana, abre o dia de um item. */
  function openDay(day: string): void {
    setPeriod('day');
    setOffset(calendarDaysBetween(now, new Date(day)));
  }

  function Item({ block, row }: { block: Block; row: number }): ReactNode {
    const left = leftOf(block);
    const width = widthOf(block);
    const laneName = c.timeline.lanes[laneOf(block)];
    const state = block.kind === 'mark' ? block.mark.state : block.bundle.state;
    const when = (iso: string): string => (week ? `${shortWeekday(new Date(iso))} ${clock(new Date(iso))}` : clock(new Date(iso)));
    const props =
      block.kind === 'mark'
        ? {
            onClick: () => (block.mark.target ? peek(block.mark.target) : undefined),
            'aria-label': c.timeline.mark(laneName, block.mark.label || laneName, when(block.mark.start)),
            title: `${block.mark.label} · ${when(block.mark.start)}`,
            label: block.mark.label || laneName,
          }
        : {
            onClick: () => openDay(block.bundle.day),
            'aria-label': c.timeline.bundleLabel(laneName, block.bundle.marks.length, dayLabel(new Date(block.bundle.day), now)),
            title: block.bundle.marks.map((mark) => `${clock(new Date(mark.start))} ${mark.label}`).join('\n'),
            label: c.timeline.bundle(block.bundle.marks.length),
          };
    return (
      <button
        type="button"
        onClick={props.onClick}
        aria-label={props['aria-label']}
        title={props.title}
        style={{ left: `${Math.min(left, 100 - width)}%`, width: `${width}%`, top: `${6 + row * 24}px` }}
        className={cx(
          'absolute flex h-5 cursor-pointer items-center gap-1 overflow-hidden rounded-sm border px-1 text-[0.6875rem] leading-none font-semibold whitespace-nowrap hover:brightness-125',
          state === 'failed' ? 'border-destructive/70 bg-destructive/30 text-foreground' : LANE_BLOCK[laneOf(block)],
        )}
      >
        {STATE_ICON[state] ?? null}
        <span className="truncate">{props.label}</span>
      </button>
    );
  }

  const end = new Date(to - DAY_MS);
  const rangeLabel = week
    ? c.timeline.weekRange(offset, shortDate(start), shortDate(end))
    : c.timeline.dayRange(dayLabel(start, now).replace(/^./, (first) => first.toUpperCase()), shortDate(start));

  const controls = (
    <span className="flex flex-wrap items-center gap-2">
      <span className="inline-flex items-center gap-1">
        <button type="button" onClick={() => setOffset(offset - 1)} aria-label={c.timeline.previous(week)} title={c.timeline.previous(week)} className="grid size-7 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground">
          <ChevronLeft aria-hidden className="size-4" />
        </button>
        <span className="min-w-28 text-center text-caption font-semibold text-foreground" aria-live="polite">
          {rangeLabel}
        </span>
        <button type="button" onClick={() => setOffset(offset + 1)} aria-label={c.timeline.next(week)} title={c.timeline.next(week)} className="grid size-7 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground">
          <ChevronRight aria-hidden className="size-4" />
        </button>
        {offset !== 0 ? (
          <button type="button" onClick={() => setOffset(0)} className="cursor-pointer px-1 text-caption font-medium underline underline-offset-2">
            {c.timeline.backToNow}
          </button>
        ) : null}
      </span>
      <Segmented
        size="sm"
        label={c.timeline.period}
        value={period}
        options={[
          { value: 'day', label: c.timeline.periods.day },
          { value: 'week', label: c.timeline.periods.week },
        ]}
        onChange={(value) => {
          setPeriod(value);
          setOffset(0);
        }}
      />
    </span>
  );

  return (
    <Panel aria-labelledby={id} data-tour="timeline" className="gap-0 py-0">
      <RoomHeader id={id} title={c.timeline.title} hint={controls} help="timeline" />
      <div className="overflow-x-auto px-4 pb-3">
        <div className="min-w-[40rem]">
          <div className="relative ml-32 h-5 text-[0.6875rem] text-muted-foreground" aria-hidden>
            {ticks.map((tick) => (
              <span key={tick.key} className="absolute -translate-x-1/2 font-mono" style={{ left: `${tick.left}%` }}>
                {tick.label}
              </span>
            ))}
          </div>
          <ul className="relative">
            {LANES.map((lane) => {
              const lines = rows(lane);
              return (
                <li key={lane} className="flex items-stretch border-b border-border/60 last:border-b-0" style={{ height: `${8 + lines.length * 24}px` }}>
                  <span className="flex w-32 shrink-0 items-center gap-2 text-caption text-muted-foreground">
                    <span aria-hidden className={cx('size-2 rounded-[2px]', KIND_DOT[LANE_KIND[lane]])} />
                    {c.timeline.lanes[lane]}
                  </span>
                  <span className="relative flex-1">
                    {lines.flatMap((line, row) => line.map((block) => <Item key={block.kind === 'mark' ? block.mark.id : block.bundle.id} block={block} row={row} />))}
                  </span>
                </li>
              );
            })}
            <span aria-hidden className="pointer-events-none absolute inset-y-0 left-32 right-0">
              {week
                ? Array.from({ length: 6 }, (_, index) => <span key={index} className="absolute inset-y-0 w-px bg-border/60" style={{ left: `${((index + 1) / 7) * 100}%` }} />)
                : null}
              {timeline.hasNow ? <span className="absolute inset-y-0 w-0.5 rounded-full bg-kind-card shadow-[0_0_8px_var(--kind-card)]" style={{ left: `${nowAt}%` }} /> : null}
            </span>
          </ul>
          {timeline.marks.length === 0 && (period !== 'day' || offset !== 0) ? <p className="mt-2 text-caption text-muted-foreground">{c.timeline.emptyPeriod}</p> : null}
        </div>
      </div>
      {timeline.marks.length === 0 && period === 'day' && offset === 0 ? (
        <EmptyState needs={['azure']} connectText={t.help.empty.blocks.timeline} quietText={t.help.empty.quiet.timeline} />
      ) : null}
    </Panel>
  );
}

/* --------------------------------------------------------------- fluxo ao vivo */

/** A hora de um acontecimento; o dia embaixo, quando não é hoje. */
function When({ iso, now }: { iso: string; now: Date }): ReactNode {
  const at = new Date(iso);
  return (
    <time dateTime={iso} className="flex w-12 shrink-0 flex-col pt-0.5 font-mono text-caption leading-tight text-muted-foreground tabular-nums">
      {clock(at)}
      {isSameDay(at, now) ? null : <span className="text-[0.6875rem]">{dayLabel(at, now)}</span>}
    </time>
  );
}

function feedKind(event: FeedEvent): Kind {
  switch (event.kind) {
    case 'run-failed':
      return 'danger';
    case 'run-ok':
    case 'run-started':
      return 'pipeline';
    case 'request':
      return 'request';
    case 'review':
      return 'pr';
    case 'agent':
      return 'agent';
    case 'release':
      return 'release';
    case 'drift':
      return 'danger';
    case 'card':
      return 'card';
  }
}

function feedLines(event: FeedEvent, now: Date): { title: string; detail?: string; action?: string } {
  const f = c.feed;
  switch (event.kind) {
    case 'run-failed':
      return { title: f.runFailed(event.pipeline, event.run.branch), ...(event.run.failure?.summary ? { detail: event.run.failure.summary } : {}), action: f.viewLog };
    case 'run-ok':
      return { title: f.runOk(event.pipeline, event.run.branch), detail: event.run.startedBy };
    case 'run-started':
      return { title: f.runStarted(event.pipeline, event.run.branch), detail: event.run.startedBy, action: f.viewLog };
    case 'request':
      return { title: f.request(event.from, event.text), detail: timeAgo(event.at, now), action: f.makeCard };
    case 'review':
      return { title: f.review(event.pullRequestId), detail: `${f.reviewDetail(event.author, event.repository)} · ${event.title}`, action: f.review_ };
    case 'agent':
      return { title: event.summary, detail: f.agent };
    case 'release':
      return { title: f.release(event.release.name), detail: t.release.status[event.release.status], action: f.open };
    case 'drift':
      return { title: f.drift(t.environment[event.foundIn]), detail: f.driftDetail(event.author, event.subject, event.repository), action: event.canBringBack ? f.bringBack : f.open };
    case 'card':
      return { title: f.card(cardRef(event.task)), detail: event.task.title, action: f.open };
  }
}

function LiveFeed(): ReactNode {
  const { api, snapshot, now, systemId, setPicked } = useApp();
  const events = useMemo(() => liveFeed(snapshot, now, systemId), [snapshot, now, systemId]);
  const peek = usePeek();
  const id = useId();

  function act(event: FeedEvent): void {
    if (event.kind === 'request' && event.target.kind === 'inbox') {
      setPicked(event.target.inboxId);
      void api.makeTask(event.target.inboxId);
      return;
    }
    if (event.kind === 'review' && event.target.kind === 'review') {
      window.open(event.target.url, '_blank', 'noreferrer');
      return;
    }
    if (event.target) peek(event.target);
  }

  return (
    <Panel aria-labelledby={id} data-tour="feed" className="gap-0 py-0">
      <RoomHeader id={id} title={c.feed.title} hint={c.feed.hint} help="feed" />
      {events.length === 0 ? (
        <EmptyState needs={['azure']} connectText={t.help.empty.blocks.feed} quietText={t.help.empty.quiet.feed} />
      ) : (
        <ul className="divide-y divide-border pb-1" aria-live="polite">
          {events.map((event, index) => {
            const lines = feedLines(event, now);
            const kind = feedKind(event);
            return (
              <li key={`${event.kind}-${event.at}-${index}`} className="flex items-start gap-3 px-4 py-2.5">
                <When iso={event.at} now={now} />
                <span aria-hidden className={cx('mt-1.5 size-2 shrink-0 rounded-full', KIND_DOT[kind])} />
                <button type="button" onClick={() => event.target && peek(event.target)} className="min-w-0 flex-1 cursor-pointer text-left">
                  <span className="block text-sm font-medium [overflow-wrap:anywhere] hover:underline">{lines.title}</span>
                  {lines.detail ? <span className="block truncate text-caption text-muted-foreground">{lines.detail}</span> : null}
                </button>
                {lines.action ? (
                  <Button size="sm" onClick={() => act(event)} aria-label={`${lines.action}: ${lines.title}`}>
                    {lines.action}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

/* ------------------------------------------------------- saúde por ambiente */

const CELL_STYLE: Record<CellState, string> = {
  ok: 'border-success/40 bg-success-soft text-success',
  running: 'border-kind-pipeline/40 bg-kind-pipeline/15 text-kind-pipeline',
  failed: 'border-destructive/50 bg-destructive-soft text-destructive',
  flaky: 'border-warning/50 bg-warning-soft text-warning',
  diverged: 'border-warning/50 bg-warning-soft text-warning',
  release: 'border-kind-release/50 bg-kind-release/15 text-kind-release',
  unknown: 'border-border bg-muted/50 text-muted-foreground',
};

const CELL_ICON: Record<CellState, ReactNode> = {
  ok: <CircleCheck aria-hidden className="size-3.5 shrink-0" />,
  running: <LoaderCircle aria-hidden className="size-3.5 shrink-0 animate-spin" />,
  failed: <X aria-hidden className="size-3.5 shrink-0" />,
  flaky: <TriangleAlert aria-hidden className="size-3.5 shrink-0" />,
  diverged: <TriangleAlert aria-hidden className="size-3.5 shrink-0" />,
  release: <CalendarClock aria-hidden className="size-3.5 shrink-0" />,
  unknown: null,
};

function Cell({ repository, repositoryId, cell }: { repository: string; repositoryId: string; cell: HealthCell }): ReactNode {
  const { now } = useApp();
  const peek = usePeek();
  const h = c.health;
  const detail = [
    cell.release ? h.release(clock(new Date(cell.release.at)), cell.release.tasks) : null,
    cell.diverged > 0 ? h.diverged(cell.diverged) : null,
    cell.moving > 0 ? h.moving(cell.moving) : null,
    cell.live > 0 && !cell.release ? h.live(cell.live) : null,
    cell.run?.failure?.summary && (cell.state === 'failed' || cell.state === 'flaky') ? cell.run.failure.summary : null,
  ].filter(Boolean);
  const link: { label: string; run: () => void } | null = cell.release
    ? { label: h.viewRelease, run: () => peek({ kind: 'release', releaseId: cell.release!.releaseId }) }
    : cell.canBringBack
      ? { label: h.bringBack, run: () => peek({ kind: 'drift', repositoryId, sha: cell.canBringBack!.sha }) }
      : cell.run && (cell.state === 'failed' || cell.state === 'flaky' || cell.state === 'running')
        ? { label: h.viewLog, run: () => peek({ kind: 'run', pipelineId: cell.run!.pipelineId, runId: cell.run!.id }) }
        : null;
  return (
    <td className="p-1 align-top">
      <div
        className={cx('flex min-h-14 flex-col gap-0.5 rounded-md border px-2 py-1.5', CELL_STYLE[cell.state])}
        aria-label={h.cell(repository, t.environment[cell.environment], h.state[cell.state])}
        title={cell.run ? `${cell.branch} · ${timeAgo(cell.run.startedAt, now)}` : cell.branch}
      >
        <span className="flex items-center gap-1 text-caption font-semibold">
          {CELL_ICON[cell.state]}
          {h.state[cell.state]}
        </span>
        {detail.length > 0 ? <span className="line-clamp-2 text-[0.6875rem] leading-tight text-foreground/70">{detail.join(' · ')}</span> : null}
        {link ? (
          <button type="button" onClick={link.run} className="cursor-pointer self-start text-[0.6875rem] font-medium underline underline-offset-2">
            {link.label}
          </button>
        ) : null}
      </div>
    </td>
  );
}

/** Quantos repositórios cabem numa página da saúde. */
const HEALTH_PAGE = 8;

function HealthGrid(): ReactNode {
  const { snapshot, now, systemId } = useApp();
  const all = useMemo(() => healthGrid(snapshot, now, systemId), [snapshot, now, systemId]);
  const [query, setQuery] = useState('');
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [page, setPage] = useState(0);
  const shown = useMemo(() => pageOf(filterRows(all, query, onlyProblems), page, HEALTH_PAGE), [all, query, onlyProblems, page]);
  const id = useId();
  const h = c.health;
  const many = all.length > HEALTH_PAGE;
  return (
    <Panel aria-labelledby={id} data-tour="health" className="gap-0 py-0">
      <RoomHeader id={id} title={h.title} hint={h.hint} help="health" />
      {all.length === 0 ? (
        <EmptyState
          needs={['azure']}
          connectText={t.help.empty.blocks.health}
          quietText={t.help.empty.quiet.health}
          action={{ label: t.help.empty.toConnections, run: () => navigate({ screen: 'connections' }) }}
        />
      ) : (
        <div className="px-3 pb-3">
          {many ? (
            <div className="flex flex-wrap items-center gap-2 px-1 pb-2">
              <ListSearch
                label={h.search}
                value={query}
                onChange={(value) => {
                  setQuery(value);
                  setPage(0);
                }}
              />
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-caption font-medium">
                <input
                  type="checkbox"
                  checked={onlyProblems}
                  onChange={(event) => {
                    setOnlyProblems(event.target.checked);
                    setPage(0);
                  }}
                  className="size-3.5 accent-kind-card"
                />
                {h.onlyProblems}
              </label>
            </div>
          ) : null}
          {shown.total === 0 ? (
            <p className="px-1 pb-1 text-sm text-muted-foreground">{onlyProblems && !query.trim() ? h.noProblems : h.noMatch}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full table-fixed border-separate border-spacing-0 text-sm">
                <thead>
                  <tr className="text-[0.6875rem] tracking-[0.06em] text-muted-foreground uppercase">
                    <th scope="col" className="w-[30%] px-1 pb-1 text-left font-semibold">
                      {h.repository}
                    </th>
                    {ENVIRONMENT_ORDER.map((environment) => (
                      <th key={environment} scope="col" className="px-1 pb-1 text-center font-semibold">
                        {t.environment[environment]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {shown.items.map((row) => (
                    <tr key={row.repository.id}>
                      <th scope="row" className="truncate px-1 text-left font-medium">
                        <span className="block truncate">{row.repository.name}</span>
                        {row.system ? <span className="block truncate text-caption font-normal text-muted-foreground">{row.system.name}</span> : null}
                      </th>
                      {row.cells.map((cell) => (
                        <Cell key={cell.environment} repository={row.repository.name} repositoryId={row.repository.id} cell={cell} />
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pager label={h.title} page={shown} onPage={setPage} className="px-1 pt-2" />
        </div>
      )}
    </Panel>
  );
}

/* ----------------------------------------------------- para aprovar (IA) */

function approvalKind(item: Approval): Kind {
  if (item.kind === 'tell-requester') return 'ok';
  if (item.kind === 'wiki') return 'agent';
  return item.kind === 'request' ? 'request' : item.kind === 'teams-card' ? 'card' : item.kind === 'release-plan' ? 'release' : item.kind === 'fix' ? 'agent' : item.kind === 'pr-replies' ? 'pr' : 'card';
}

/** Quantos pedidos de aprovação cabem de uma vez; o resto fica nas páginas seguintes. */
const APPROVAL_PAGE = 6;

function Approvals(): ReactNode {
  const { api, snapshot, now, systemId, open, notify, setPicked } = useApp();
  const items = useMemo(() => forApproval(snapshot, now, systemId), [snapshot, now, systemId]);
  const [busy, setBusy] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const shown = pageOf(items, page, APPROVAL_PAGE);
  const id = useId();
  const a = c.approvals;

  function lines(item: Approval): { title: string; detail: string; action: string; run: () => Promise<unknown> | void } {
    switch (item.kind) {
      case 'fix':
        return { title: a.fix, detail: a.fixDetail(`${cardRef(item.task)} ${item.task.title}`), action: item.url ? a.view : a.approve, run: () => (item.url ? void window.open(item.url, '_blank', 'noreferrer') : navigate(taskRoute(item.task))) };
      case 'pr-replies':
        return { title: a.prReplies(item.count), detail: `${cardRef(item.task)} ${item.task.title}`, action: a.send, run: () => api.sendReviewReplies(item.task.id) };
      case 'card-message':
        return {
          title: item.action === 'reply' ? a.cardReply(item.by) : a.cardApply(item.by),
          detail: `${cardRef(item.task)} · ${item.summary}`,
          action: item.action === 'reply' ? a.send : a.approve,
          run: () => api.cardMessageAction(item.task.id, item.messageId, item.action),
        };
      case 'test-plan':
        return { title: a.testPlan, detail: `${cardRef(item.task)} ${item.task.title}`, action: a.attach, run: () => api.attachTestPlan(item.task.id) };
      case 'request':
        return {
          title: a.request(item.from),
          detail: item.title,
          action: a.approve,
          run: () => {
            setPicked(item.inboxId);
            return api.makeTask(item.inboxId);
          },
        };
      case 'teams-card':
        return {
          title: a.teamsCard(item.task.cardType),
          detail: a.teamsCardDetail(item.task.title, item.task.requestedBy),
          action: a.createCard,
          run: () => api.createCard(item.task.id),
        };
      case 'release-plan':
        return {
          title: a.releasePlan(item.taskIds.length),
          detail: a.releasePlanDetail(item.scheduledFor ? dayAndTime(item.scheduledFor, now).toLowerCase() : null),
          action: a.schedule,
          run: () => open({ kind: 'schedule-release', taskIds: item.taskIds, ...(item.scheduledFor ? { scheduledFor: item.scheduledFor } : {}) }),
        };
      case 'tell-requester':
        return {
          title: t.people.tell.approvalTitle(item.who),
          detail: `${cardRef(item.task)} ${item.task.cardId === undefined ? '' : item.task.title}`.trim(),
          action: t.people.tell.approvalAction,
          run: () => open({ kind: 'tell-requester', taskId: item.task.id }),
        };
      case 'wiki': {
        const system = snapshot.systems.find((each) => each.id === item.task.systemId)?.name ?? '';
        const ref = item.task.cardId === undefined ? item.task.title : `#${item.task.cardId} ${item.task.title}`;
        return item.ready
          ? { title: t.people.wiki.readyTitle, detail: t.people.wiki.suggestDetail(ref, system), action: t.people.wiki.readyAction, run: () => open({ kind: 'wiki', taskId: item.task.id }) }
          : { title: t.people.wiki.suggestTitle, detail: t.people.wiki.suggestDetail(ref, system), action: t.people.wiki.suggestAction, run: () => api.proposeWiki(item.task.id) };
      }
    }
  }
  /** O que abre uma janela não precisa do "Feito": a janela já diz. */
  const opensDialog = (item: Approval): boolean => item.kind === 'release-plan' || item.kind === 'fix' || item.kind === 'tell-requester' || (item.kind === 'wiki' && item.ready);

  return (
    <Panel aria-labelledby={id} data-tour="approvals" className="gap-0 py-0">
      <RoomHeader id={id} title={a.title} hint={a.hint} help="approvals" />
      {items.length === 0 ? (
        <EmptyState needs={['ai']} connectText={t.help.empty.blocks.approvals} quietText={t.help.empty.quiet.approvals} />
      ) : (
        <>
        <ul className="divide-y divide-border pb-1">
          {shown.items.map((item) => {
            const key = `${item.kind}-${'task' in item ? item.task.id : 'inboxId' in item ? item.inboxId : 'plan'}-${'messageId' in item ? item.messageId : ''}`;
            const line = lines(item);
            return (
              <li key={key} className="flex items-start gap-3 px-4 py-2.5">
                <When iso={item.at} now={now} />
                <span aria-hidden className={cx('mt-1.5 size-2 shrink-0 rounded-full', KIND_DOT[approvalKind(item)])} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{line.title}</span>
                  <span className="block truncate text-caption text-muted-foreground">{line.detail}</span>
                </span>
                <Button
                  size="sm"
                  busy={busy === key}
                  aria-label={`${line.action}: ${line.title}`}
                  onClick={() => {
                    setBusy(key);
                    Promise.resolve(line.run())
                      .then(() => !opensDialog(item) && notify(a.done))
                      .catch(() => notify(a.failed))
                      .finally(() => setBusy(null));
                  }}
                >
                  {line.action}
                </Button>
              </li>
            );
          })}
        </ul>
        <div className="px-4 pb-3">
          <Pager label={a.title} page={shown} onPage={setPage} />
        </div>
        </>
      )}
    </Panel>
  );
}

/* ------------------------------------------------------ previsão de prazo */

const FORECAST_STYLE: Record<Forecast['status'], string> = {
  'on-track': 'bg-success-soft text-success',
  attention: 'bg-warning-soft text-warning',
  risk: 'bg-destructive-soft text-destructive',
};

const FORECAST_BAR: Record<Forecast['status'], string> = { 'on-track': 'bg-success', attention: 'bg-warning', risk: 'bg-destructive' };

function forecastLine(forecast: Forecast, now: Date): string {
  const f = c.forecast;
  const reason = forecast.reason;
  switch (reason.kind) {
    case 'overdue':
      return f.overdue(cardRef(reason.task), reason.days);
    case 'broken':
      return f.broken(reason.pipeline);
    case 'stalled':
      return f.stalled(cardRef(reason.task), reason.days, dueInfo(reason.dueOn, now).day);
    case 'due-soon-not-started':
      return f.notStarted(cardRef(reason.task), reason.days);
    case 'fine':
      return f.fine(reason.doing, reason.lastDue ? dueInfo(reason.lastDue, now).day : null);
  }
}

/** Quantos projetos cabem numa página da previsão. */
const FORECAST_PAGE = 5;

function Forecasts(): ReactNode {
  const { snapshot, now, systemId } = useApp();
  const items = useMemo(() => forecasts(snapshot, now, systemId), [snapshot, now, systemId]);
  const [page, setPage] = useState(0);
  const shown = pageOf(items, page, FORECAST_PAGE);
  const id = useId();
  const f = c.forecast;
  return (
    <Panel aria-labelledby={id} data-tour="forecasts" className="gap-0 py-0">
      <RoomHeader id={id} title={f.title} hint={f.hint} help="forecasts" />
      {items.length === 0 ? (
        <EmptyState needs={['azure']} connectText={t.help.empty.blocks.forecasts} quietText={t.help.empty.quiet.forecasts} />
      ) : (
        <div className="pb-1">
        <ul className="divide-y divide-border">
          {shown.items.map((item) => (
            <li key={item.system.id} className="flex items-center gap-3 px-4 py-2.5">
              <span className={cx('w-24 shrink-0 rounded-sm px-1.5 py-0.5 text-center text-[0.6875rem] font-bold tracking-[0.04em] uppercase', FORECAST_STYLE[item.status])}>{f.status[item.status]}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{item.system.name}</span>
                <span className="block truncate text-caption text-muted-foreground">{forecastLine(item, now)}</span>
              </span>
              <span className="flex w-20 shrink-0 flex-col items-end gap-1" aria-label={f.done(item.percent)}>
                <span className="font-mono text-sm tabular-nums">{item.percent}%</span>
                <span aria-hidden className="h-1 w-full overflow-hidden rounded-full bg-muted">
                  <span className={cx('block h-full rounded-full', FORECAST_BAR[item.status])} style={{ width: `${item.percent}%` }} />
                </span>
              </span>
            </li>
          ))}
        </ul>
        <div className="px-3 pb-2">
          <Pager label={f.title} page={shown} onPage={setPage} className="pt-1" />
        </div>
        </div>
      )}
    </Panel>
  );
}

/* --------------------------------------------------------------------- a tela */

const ROOM_BLOCK_VIEW: Record<RoomBlockId, () => ReactNode> = {
  stats: Stats,
  news: News,
  tasks: MyTasks,
  followUps: FollowUpsPanel,
  team: TeamPanel,
  checkin: CheckIn,
  myDay: MyDayPanel,
  incidents: ProductionIncidents,
  timeline: TimelineView,
  feed: LiveFeed,
  health: HealthGrid,
  services: DatadogServices,
  awsCost: AwsCostPanel,
  approvals: Approvals,
  forecasts: Forecasts,
};

/** Os blocos da área principal que precisam da largura toda. */
const WIDE_BLOCKS: readonly RoomBlockId[] = ['timeline', 'health', 'services'];

const ROOM_MODES: readonly RoomMode[] = ['simple', 'complete', 'custom'];

/** O jeito da Sala, ao lado das ações: Simples, Completa ou Do meu jeito, e o botão para escolher os blocos. */
function RoomModeBar(): ReactNode {
  const { open } = useApp();
  const [layout, change] = useRoomLayout();
  const l = t.roomLayout;
  const hidden = hiddenCount(layout);
  return (
    <div data-tour="roomMode" className="flex flex-wrap items-center gap-2">
      <Segmented
        size="sm"
        label={l.mode}
        value={layout.mode}
        options={ROOM_MODES.map((mode) => ({ value: mode, label: l.modes[mode] }))}
        onChange={(mode) => change((current) => setMode(current, mode))}
      />
      <Button size="sm" variant="ghost" icon={<SlidersHorizontal aria-hidden className="size-3.5" />} onClick={() => open({ kind: 'room-layout' })}>
        {l.open}
      </Button>
      {hidden > 0 ? <span className="text-caption text-muted-foreground">{l.hiddenCount(hidden)}</span> : null}
    </div>
  );
}

/**
 * "Sala do meu jeito": o jeito da Sala e, embaixo, cada bloco com uma chave
 * para mostrar e setas para mudar a ordem, separados pelo lugar da Sala onde
 * ficam. Tudo muda na hora, atrás da janela.
 */
export function RoomLayoutDialog(): ReactNode {
  const { close } = useApp();
  const [layout, change] = useRoomLayout();
  const l = t.roomLayout;
  return (
    <Modal
      title={l.title}
      onClose={close}
      width="lg"
      footer={
        <>
          <Button variant="ghost" icon={<RotateCcw aria-hidden className="size-4" />} onClick={() => change(() => DEFAULT_LAYOUT)}>
            {l.reset}
          </Button>
          <DoneButton />
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <p className="text-sm text-muted-foreground">{l.intro}</p>
        <fieldset className="flex min-w-0 flex-col gap-2">
          <legend className="mb-2 text-sm font-semibold">{l.mode}</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {ROOM_MODES.map((mode) => (
              <label
                key={mode}
                className={cx(
                  'flex cursor-pointer flex-col gap-1 rounded-md border p-3 text-sm',
                  'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring',
                  layout.mode === mode ? 'border-primary bg-accent' : 'border-border hover:border-border-strong',
                )}
              >
                <span className="flex items-center gap-2 font-medium">
                  <input type="radio" name="room-mode" value={mode} checked={layout.mode === mode} onChange={() => change((current) => setMode(current, mode))} className="size-4 accent-primary" />
                  {l.modes[mode]}
                </span>
                <span className="text-caption text-muted-foreground">{l.modeHint[mode]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        {ROOM_COLUMNS.map((column) => {
          const blocks = blocksIn(layout, column);
          const shown = new Set(visibleBlocks(layout, column));
          return (
            <section key={column} aria-labelledby={`room-layout-${column}`} className="flex flex-col gap-2">
              <h3 id={`room-layout-${column}`} className="text-sm font-semibold">
                {l.column[column]}
              </h3>
              <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
                {blocks.map((block, index) => {
                  const name = l.block[block];
                  const id = `room-block-${block}`;
                  return (
                    <li key={block} className="flex items-center gap-3 px-3 py-2">
                      <span id={id} className={cx('min-w-0 flex-1 text-sm', !shown.has(block) && 'text-muted-foreground')}>
                        {name}
                      </span>
                      {/* A ordem só vale no "Do meu jeito"; mexer nela passa para ele. */}
                      <div className="flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="w-8 px-0"
                          aria-label={l.up(name)}
                          title={l.up(name)}
                          disabled={index === 0}
                          onClick={() => change((current) => moveBlock(current, block, -1))}
                          icon={<ChevronUp aria-hidden className="size-4" />}
                        />
                        <Button
                          size="sm"
                          variant="ghost"
                          className="w-8 px-0"
                          aria-label={l.down(name)}
                          title={l.down(name)}
                          disabled={index === blocks.length - 1}
                          onClick={() => change((current) => moveBlock(current, block, 1))}
                          icon={<ChevronDown aria-hidden className="size-4" />}
                        />
                      </div>
                      <Switch checked={shown.has(block)} onChange={(show) => change((current) => toggleBlock(current, block, show))} labelledBy={id} />
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </Modal>
  );
}

/** "Pronto": fecha a janela. Fica dentro dela para achar o jeito de fechar. */
function DoneButton(): ReactNode {
  const dismiss = useDismiss();
  return (
    <Button variant="primary" onClick={dismiss}>
      {t.roomLayout.done}
    </Button>
  );
}

/**
 * Um bloco da Sala. Os da área principal recolhem com um clique (a setinha no
 * canto) e o app lembra; recolhido, vira uma linha com o nome e "Mostrar".
 */
function RoomBlock({ block }: { block: RoomBlockId }): ReactNode {
  const View = ROOM_BLOCK_VIEW[block];
  const [collapsed, setCollapsed] = useRememberedFlag(`sala-recolhido:${block}`);
  const r = t.organize.room;
  const name = t.roomLayout.block[block];
  if (!canCollapse(block)) return <View />;
  if (collapsed) {
    return (
      <section aria-label={name} data-collapsed-block={block} className="flex items-center gap-3 rounded-lg border border-dashed border-border-strong bg-card/40 px-4 py-2">
        <h2 className="min-w-0 flex-1 truncate text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">{name}</h2>
        <span className="text-caption text-muted-foreground max-sm:sr-only">{r.collapsed}</span>
        <Button size="sm" variant="ghost" icon={<ChevronDown aria-hidden className="size-4" />} aria-label={r.expand(name)} aria-expanded={false} onClick={() => setCollapsed(false)}>
          {r.show}
        </Button>
      </section>
    );
  }
  return (
    <div data-room-block={block} className="relative min-w-0">
      <View />
      <button
        type="button"
        data-collapse
        aria-label={r.collapse(name)}
        aria-expanded
        title={r.collapse(name)}
        onClick={() => setCollapsed(true)}
        className="absolute top-2.5 right-2.5 grid size-7 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <ChevronUp aria-hidden className="size-4" />
      </button>
    </div>
  );
}

/**
 * A coluna da esquerda em abas: Minhas tarefas, Parado e prazos e O time, um
 * de cada vez. A aba aberta fica lembrada. Com um bloco só, não há abas.
 */
function SideColumn({ blocks }: { blocks: readonly RoomBlockId[] }): ReactNode {
  const [tab, setTab] = useRemembered('sala-coluna', blocks);
  const r = t.organize.room;
  if (blocks.length === 1) return <RoomBlock block={blocks[0]!} />;
  return (
    <Tabs value={tab} onValueChange={(value) => setTab(value as RoomBlockId)} className="flex min-w-0 flex-col gap-3">
      <TabsList aria-label={r.sideLabel} data-tour="sideTabs" className="overflow-x-auto [scrollbar-width:none]">
        {blocks.map((block) => (
          <TabsTrigger key={block} value={block} data-side-tab={block} className="shrink-0 whitespace-nowrap">
            {r.side[block] ?? t.roomLayout.block[block]}
          </TabsTrigger>
        ))}
      </TabsList>
      {blocks.map((block) => (
        <TabsContent key={block} value={block} className="min-w-0">
          <RoomBlock block={block} />
        </TabsContent>
      ))}
    </Tabs>
  );
}

export function ControlRoomScreen(): ReactNode {
  const [layout] = useRoomLayout();
  const top = visibleBlocks(layout, 'top');
  const side = visibleBlocks(layout, 'side');
  const main = visibleBlocks(layout, 'main');
  const { on: focusing } = useFocusMode();
  const { task } = useNow();
  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div className="min-w-0">
            <h1 data-screen-title tabIndex={-1} className="flex items-center gap-2 font-heading text-title outline-none">
              <Sparkles aria-hidden className="size-5 text-kind-release" />
              {c.title}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              <LiveClock />
            </p>
          </div>
          <RoomModeBar />
        </div>
        <ActionBar />
      </header>
      {focusing ? (
        // No modo foco, só o bloco e a tarefa atual: o resto espera o fim.
        <FocusRoom>{task ? <CurrentTask task={task} /> : undefined}</FocusRoom>
      ) : (
        <>
          <NoticeBanner />
          <SetupBanner />
          <FocusSummary />
          {top.map((block) => (
            <RoomBlock key={block} block={block} />
          ))}
          {side.length > 0 || main.length > 0 ? (
            <div className={cx('grid grid-cols-1 items-start gap-4', side.length > 0 && main.length > 0 && 'xl:grid-cols-[minmax(20rem,26rem)_minmax(0,1fr)]')}>
              {side.length > 0 ? (
                <div className="flex min-w-0 flex-col gap-4">
                  <SideColumn blocks={side} />
                </div>
              ) : null}
              {main.length > 0 ? (
                <div className="grid min-w-0 grid-cols-1 items-start gap-4 xl:grid-flow-row-dense xl:grid-cols-2">
                  {main.map((block) => (
                    // Os blocos largos (a linha do tempo, a saúde, os serviços) ocupam as duas colunas da área principal;
                    // os outros ficam lado a lado, para a direita não ficar muito mais comprida que a esquerda.
                    <div key={block} className={cx('min-w-0', (WIDE_BLOCKS.includes(block) || main.length === 1) && 'xl:col-span-2')}>
                      <RoomBlock block={block} />
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </>
      )}
      <p className="flex items-center gap-2 text-caption text-muted-foreground">
        <Bot aria-hidden className="size-3.5" />
        {c.liveHint}
      </p>
    </div>
  );
}
