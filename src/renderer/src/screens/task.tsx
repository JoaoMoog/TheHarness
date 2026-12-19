import { FilteredFindings } from '@/components/review-findings';
import { LaneStrip } from '@/components/esteira';
import { GuessedDue, WaitingPanel } from '@/components/follow-ups';
import { PilotStrip } from '@/components/pilot';
import { BugOriginPanel, TaskJourneyPanel } from '@/components/learning';
import { SecretScanPanel } from '@/components/secret-scan';
import { DossierPanel } from '@/components/dossier';
import { Bot, Bug, Check, Flame, KeyRound, Database, Ellipsis, ExternalLink, FileText, LayoutList, Lock, Loader2, FolderOpen, GitBranch, MessageSquareText, PencilLine, Sparkles, Trash2, Undo2 } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactNode } from 'react';
import type { DocumentKind, Task, TaskStage } from '@shared/domain/model';
import { timeAgo } from '@shared/presentation/format/dates';
import { canUndo } from '@shared/domain/tasks/auto';
import { findTask } from '@shared/domain/tasks/naming';
import { pendingOf } from '@shared/domain/tasks/pending';
import { suggestTitle } from '@shared/domain/tasks/request';
import { nextAction, routeOptionsOf } from '@shared/domain/tasks/route';
import { CardBlock } from '@/components/card-block';
import { NextStep, openEditor } from '@/components/next-step';
import { AutopilotTaskPanels } from '@/components/autopilot-task';
import { SOURCE_ICON } from '@/components/capture';
import { RouteLine, routeApplies } from '@/components/journey';
import { TaskPendingList } from '@/components/pending';
import { PrReviewPanel } from '@/components/pr-review';
import { TaskCostPanel } from '@/components/task-cost';
import { EstimatePill, TaskEstimatePanel } from '@/components/task-estimate';
import { SlicingPanel } from '@/components/card-slicing';
import { TaskFields } from '@/components/task-fields';
import {
  Avatar,
  Button,
  Code,
  EmptyNote,
  Panel,
  PanelHeader,
  Pill,
  ScreenHeader,
  Segmented,
  Tag,
  TextArea,
  ToneIcon,
  cx,
} from '@/components/kit';
import type { Tone } from '@/components/kit';
import { AttachmentChips } from '@/components/attachments';
import { CardTreePath } from '@/components/card-tree';
import { FromTeams, TaskKind } from '@/components/task-kind';
import { useApp, useStartTask } from '@/lib/app';
import { hrefFor, navigate } from '@/lib/router';
import { DuePill, UrgentMark } from '@/components/task-signals';
import { CardChangePanel, CardChangedPill } from '@/components/card-change';
import { DeliveredPanels } from '@/components/people';
import { HotfixPanel, showsHotfix } from '@/components/hotfix-panel';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { HomologGroupPanel } from '@/components/homolog-group';
import { TaskAgentList } from '@/components/task-agent-list';
import { TaskQualityPanels, useDoneMissing } from '@/components/task-quality';
import { TestCommandFix } from '@/components/test-command';
import { HotFilesNotice, useReadHotspots } from '@/components/hotspots';
import { ModalRow } from '@/components/modal-row';
import { confirmedOrigin, isBug, originGuesses } from '@shared/domain/tasks/bug-origin';
import { hotTouches } from '@shared/domain/delivery/hotspots';
import { SpecLine } from '@/components/spec';
import { t } from '@/textos';
import { TaskCodeSessions, TaskRealTime } from '@/components/task-sessions';
import { ScreenTabPanel, ScreenTabs, TabDot } from '@/components/screen-tabs';
import { ArchivedNotice } from '@/components/archived-task';
import { useFold, useRemembered } from '@/lib/remembered';
import { FLOW_AGENTS, workRunning } from '@shared/domain/ai/flows';
import { ConcludeButton, FocusStrip } from '@/components/now';
import { AgentCrew, TeamPeek } from '@/components/agent-crew';
import { withoutCard } from '@shared/domain/tasks/card-required';
import { CardStatusView } from '@/components/card-status';
import { TrailButton } from '@/components/trail';

const REVIEW_TONE: Record<Task['review']['status'], Tone> = {
  none: 'neutral',
  approved: 'ok',
  outdated: 'warn',
  'changes-requested': 'danger',
};

const DOCUMENT_ICON: Record<DocumentKind, typeof FileText> = {
  'test-script': FileText,
  'client-message': MessageSquareText,
  'database-package': Database,
};

/** Os três lugares em que uma tarefa pode estar quando não há nada conectado para dizer mais. */
const PLAIN_STAGES: ReadonlyArray<{ value: TaskStage; label: string }> = [
  { value: 'todo', label: t.stage.todo },
  { value: 'doing', label: t.stage.doing },
  { value: 'done', label: t.stage.done },
];

/**
 * Onde a tarefa está, dito pela pessoa. Faz as vezes do caminho até a produção
 * enquanto não há um Azure para dizer onde a tarefa está de verdade.
 */
function Progress({ task }: { task: Task }): ReactNode {
  const { api, snapshot, notify } = useApp();
  const start = useStartTask();
  // Uma tarefa de quando havia conexão pode estar em algum ponto do caminho da subida; aqui isso ainda é "Fazendo".
  const stage: TaskStage = task.stage === 'todo' || task.stage === 'done' ? task.stage : 'doing';

  function move(next: TaskStage): void {
    if (next === stage) return;
    if (next === 'doing' && stage === 'todo') {
      start(task);
      return;
    }
    const open = pendingOf(snapshot, task.id).filter((item) => item.doneAt === undefined).length;
    void (next === 'done' ? api.concludeTask(task.id) : api.moveTask(task.id, next)).then(() =>
      next === 'done' ? notify(open > 0 ? t.local.finishedWithPending(open) : t.local.finished) : undefined,
    );
  }

  return (
    <Panel aria-labelledby="task-progress-title" className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 px-5 py-4">
      <div className="min-w-0 flex-1 basis-64">
        <h2 id="task-progress-title" className="text-base font-semibold">
          {t.local.progress}
        </h2>
        <p className="text-sm text-muted-foreground">{t.local.progressHint}</p>
      </div>
      <Segmented label={t.local.progress} value={stage} options={PLAIN_STAGES} onChange={move} />
    </Panel>
  );
}

/**
 * Onde está uma tarefa que acompanha um card: o estado do próprio card.
 * Começar a tarefa leva o card para "em andamento"; "Concluir" mostra para onde
 * o card vai e o move com o segundo clique.
 */
function CardProgress({ task }: { task: Task }): ReactNode {
  const { snapshot, features, notify } = useApp();
  const open = pendingOf(snapshot, task.id).filter((item) => item.doneAt === undefined).length;
  return (
    <Panel aria-labelledby="task-progress-title" className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 px-5 py-4">
      <div className="min-w-0 flex-1 basis-64">
        <h2 id="task-progress-title" className="text-base font-semibold">
          {t.local.progress}
        </h2>
        <p className="text-sm text-muted-foreground">{features.cardsMove ? t.cards.movesWithYou : t.cards.followsAzure}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Pill tone={task.card?.category === 'completed' || task.card?.category === 'resolved' ? 'ok' : 'neutral'}>{task.card?.state}</Pill>
        {features.cardsMove && task.stage !== 'done' && task.stage !== 'todo' ? (
          <ConcludeButton task={task} onDone={() => notify(open > 0 ? t.local.finishedWithPending(open) : t.local.finished)} />
        ) : null}
      </div>
    </Panel>
  );
}

function Journey({ task }: { task: Task }): ReactNode {
  const { now } = useApp();
  return (
    <Panel>
      <PanelHeader title={t.route.title} />
      <div className="px-5 pt-2 pb-6">
        <RouteLine task={task} now={now} />
      </div>
      {task.mixedChanges ? (
        <p className="mx-5 mb-4 flex items-start gap-2.5 rounded-md bg-destructive-soft px-4 py-3">
          <ToneIcon tone="danger" className="mt-0.5" />
          <span>{t.tasks.detail.mixedChanges(task.mixedChanges.count, task.mixedChanges.author)}</span>
        </p>
      ) : null}
    </Panel>
  );
}

/**
 * O próximo passo da tarefa, grande, no alto do Resumo: o que fazer agora e o
 * botão que faz. Antes ficava no fim do caminho até a produção, no meio da tela.
 */
function NextStepPanel({ task }: { task: Task }): ReactNode {
  const { features } = useApp();
  return (
    <section aria-labelledby="task-next-step-title" className="flex flex-col gap-2 rounded-lg border-2 border-primary/60 bg-card px-5 py-4 shadow-sm">
      <h2 id="task-next-step-title" className="text-sm font-semibold text-foreground">
        {t.tasks.detail.nextStep}
      </h2>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 text-[1.0625rem] [&_button]:h-10 [&_button]:px-5">
        <NextStep task={task} action={nextAction(task, routeOptionsOf(features))} />
      </div>
    </section>
  );
}

/**
 * A nota que a pessoa deixa para ela mesma no futuro. É o que faz uma tarefa
 * interrompida ser rápida de retomar. A Conversa pede essa nota; aqui ela
 * aparece e é corrigida com um clique quando saiu errada.
 */
function WhereIStopped({ task }: { task: Task }): ReactNode {
  const { api, features, now, notify } = useApp();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const fieldId = useId();
  const s = t.tasks.detail.stopped;

  // O foco acompanha a pessoa: vai para o campo quando ele abre, volta para o botão quando ele fecha.
  useEffect(() => {
    if (editing) {
      const element = field.current;
      element?.focus();
      element?.setSelectionRange(element.value.length, element.value.length);
    } else if (returnFocus.current) {
      returnFocus.current = false;
      opener.current?.focus();
    }
  }, [editing]);

  if (task.stage === 'todo' || task.stage === 'done') return null;

  function edit(): void {
    setDraft(task.stoppedAt?.note ?? '');
    setEditing(true);
  }

  function stop(): void {
    returnFocus.current = true;
    setEditing(false);
  }

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const note = draft.trim();
    if (!note) return;
    await api.saveStoppedNote(task.id, note);
    notify(s.saved);
    stop();
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      stop();
      return;
    }
    if (event.key !== 'Enter' || event.shiftKey) return;
    event.preventDefault();
    // Enquanto um método de entrada ainda está compondo uma palavra, o Enter é dele.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.currentTarget.form?.requestSubmit();
  }

  if (editing) {
    return (
      <form onSubmit={save} className="flex flex-col gap-3 rounded-lg bg-accent px-5 py-4">
        <label htmlFor={fieldId} className="font-heading text-sm font-semibold text-accent-foreground">
          {t.tasks.detail.whereIStopped}
        </label>
        <TextArea
          id={fieldId}
          ref={field}
          required
          grow
          className="min-h-[calc(2lh+1rem+2px)] text-[1.0625rem]"
          placeholder={s.placeholder}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className="mr-auto text-caption text-muted-foreground">{s.keys}</span>
          <Button variant="ghost" onClick={stop}>
            {t.common.cancel}
          </Button>
          <Button variant="primary" type="submit">
            {s.save}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <section className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg bg-accent px-5 py-4">
      <div className="min-w-0 flex-1 basis-72">
        <h2 className="text-sm font-semibold text-accent-foreground">{t.tasks.detail.whereIStopped}</h2>
        {task.stoppedAt ? (
          <>
            <p className="mt-1 text-[1.0625rem] leading-snug whitespace-pre-line">“{task.stoppedAt.note}”</p>
            <p className="mt-1 text-caption text-muted-foreground">
              {timeAgo(task.stoppedAt.at, now)}
              {task.stoppedAt.by === 'ai' ? ` · ${t.autopilot.stoppedNote.byAi}` : ''}
            </p>
          </>
        ) : (
          <p className="mt-1 text-muted-foreground">{s.none}</p>
        )}
      </div>
      {task.stoppedAt ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button ref={opener} icon={<PencilLine aria-hidden className="size-4" />} aria-label={s.fixNamed} onClick={edit}>
            {s.fix}
          </Button>
          {features.branches ? (
            <Button icon={<FolderOpen aria-hidden className="size-4" />} onClick={() => void openEditor(api, task.id, notify)}>
              {t.common.openInEditor}
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function Pending({ task }: { task: Task }): ReactNode {
  const { snapshot } = useApp();
  const items = pendingOf(snapshot, task.id);
  const open = items.filter((item) => item.doneAt === undefined).length;
  return (
    <Panel aria-labelledby="task-pending-title">
      <header className="flex min-h-14 items-center gap-2.5 px-5 pt-1">
        <h2 id="task-pending-title" className="text-base font-semibold">
          {t.pending.title}
        </h2>
        {open > 0 ? <span className="text-sm text-muted-foreground">{open}</span> : null}
      </header>
      <TaskPendingList taskId={task.id} items={items} />
    </Panel>
  );
}

/** "Qual sistema?": uma tarefa cujo sistema ninguém sabe pergunta, com um botão para cada sistema. */
function WhichSystem({ task }: { task: Task }): ReactNode {
  const { api, snapshot } = useApp();
  if (task.systemId || task.stage === 'done' || snapshot.systems.length === 0) return null;
  return (
    <section aria-labelledby="task-system-title" className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border border-warning/40 bg-warning-soft px-5 py-4">
      <div className="min-w-0 flex-1 basis-64">
        <h2 id="task-system-title" className="text-sm font-semibold">
          {t.tasks.detail.whichSystem}
        </h2>
        <p className="text-sm text-muted-foreground">{t.tasks.detail.whichSystemHint}</p>
      </div>
      <div role="group" aria-labelledby="task-system-title" className="flex flex-wrap gap-2">
        {snapshot.systems.map((system) => (
          <Button key={system.id} size="sm" onClick={() => void api.editTask(task.id, { systemId: system.id })}>
            {system.name}
          </Button>
        ))}
      </div>
    </section>
  );
}

function Request({ task }: { task: Task }): ReactNode {
  const [editing, setEditing] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);

  // Volta para o "Corrigir" quando a correção é salva ou abandonada.
  useEffect(() => {
    if (editing || !returnFocus.current) return;
    returnFocus.current = false;
    opener.current?.focus();
  }, [editing]);

  function done(): void {
    returnFocus.current = true;
    setEditing(false);
  }

  return (
    <Panel aria-labelledby="task-asked-title">
      <PanelHeader
        title={t.tasks.detail.whatWasAsked}
        id="task-asked-title"
        action={
          // O texto de um card é do Azure: ele é mudado lá.
          editing || task.card ? null : (
            <Button ref={opener} size="sm" variant="ghost" icon={<PencilLine aria-hidden className="size-4" />} onClick={() => setEditing(true)}>
              {t.tasks.detail.fix}
            </Button>
          )
        }
      />
      {editing ? (
        <TaskFields task={task} onDone={done} />
      ) : (
        <div className="flex flex-col gap-4 px-5 pb-5">
          {task.card ? <p className="text-caption text-muted-foreground">{t.cards.fromAzure}</p> : null}
          <p className="whitespace-pre-line">{task.summary}</p>
          {task.acceptance.length > 0 ? (
            <div>
              <h3 className="text-sm font-semibold">{t.tasks.detail.acceptance}</h3>
              <ul className="mt-2 flex flex-col gap-1.5">
                {task.acceptance.map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <Check aria-hidden className="mt-1 size-4 shrink-0 text-muted-foreground" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}
    </Panel>
  );
}

/**
 * De onde a tarefa veio: o pedido como chegou, com os prints, e quem escreveu a
 * tarefa. Enquanto nada foi feito com ela, "Não era tarefa" a manda de volta
 * para a Caixa de entrada, como era.
 */
function Origin({ task }: { task: Task }): ReactNode {
  const { api, snapshot, now, open, notify } = useApp();
  const origin = task.origin;
  if (!origin) return null;
  const { request } = origin;
  const SourceIcon = SOURCE_ICON[request.source];
  const caption = suggestTitle(request.text);

  async function notATask(): Promise<void> {
    await api.undoTask(task.id);
    navigate({ screen: 'control' });
    notify(t.tasks.detail.backInInbox);
  }

  return (
    <Panel aria-labelledby="task-origin-title">
      <PanelHeader title={t.tasks.detail.original} id="task-origin-title" />
      <div className="flex flex-col gap-3 px-5 pb-5">
        <p className="flex items-center gap-1.5 text-caption text-muted-foreground">
          <Sparkles aria-hidden className="size-3.5 shrink-0" />
          {t.tasks.detail.draftBy[origin.draftBy]}
        </p>
        <div className="flex flex-col gap-2 rounded-md bg-muted px-4 py-3">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted-foreground">
            {request.from ? <Avatar name={request.from} size="sm" /> : <SourceIcon aria-hidden className="size-4" />}
            <span className="font-semibold text-foreground">{request.from ?? t.inbox.unnamed[request.source]}</span>
            <span>{timeAgo(request.receivedAt, now)}</span>
          </p>
          <p className="max-h-40 overflow-y-auto whitespace-pre-line">{request.text}</p>
        </div>
        {request.images && request.images.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {request.images.map((image, index) => (
              <button
                key={image.src}
                type="button"
                aria-label={request.images!.length > 1 ? `${t.pending.printOf(caption)} (${index + 1})` : t.pending.printOf(caption)}
                title={t.pending.seePrint}
                onClick={() => open({ kind: 'image', image, caption })}
                className="overflow-hidden rounded-md border border-border hover:border-border-strong"
              >
                <img src={image.src} alt="" className="max-h-24 max-w-56 object-cover object-left-top" />
              </button>
            ))}
          </div>
        ) : null}
        {request.files?.length ? <AttachmentChips files={request.files} /> : null}
        {canUndo(snapshot, task) ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1">
            <Button size="sm" variant="ghost" icon={<Undo2 aria-hidden className="size-4" />} onClick={() => void notATask()}>
              {t.tasks.detail.notATask}
            </Button>
            <span className="text-caption text-muted-foreground">{t.tasks.detail.notATaskHint}</span>
          </div>
        ) : null}
      </div>
    </Panel>
  );
}

function Repositories({ task }: { task: Task }): ReactNode {
  return (
    <Panel>
      <PanelHeader title={t.tasks.detail.repositories} />
      {task.repositories.length === 0 ? (
        <EmptyNote>{t.tasks.detail.noRepositories}</EmptyNote>
      ) : (
        <ul className="divide-y divide-border pb-2">
          {task.repositories.map((repository) => (
            <li key={repository.repositoryId} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 py-3">
              <span className="flex min-w-0 flex-1 basis-56 flex-col gap-0.5">
                <span className="font-medium">{repository.repositoryId}</span>
                <span className="inline-flex min-w-0 items-center gap-1.5 text-muted-foreground">
                  <GitBranch aria-hidden className="size-3.5 shrink-0" />
                  <Code>{repository.branch}</Code>
                </span>
              </span>
              <span className="text-sm text-muted-foreground">{t.tasks.detail.changedFiles(repository.changedFiles)}</span>
              {repository.unsentChanges > 0 ? (
                <Pill tone="warn">{t.route.unsentChanges(repository.unsentChanges)}</Pill>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function Documents({ task }: { task: Task }): ReactNode {
  const { now } = useApp();
  return (
    <Panel>
      <PanelHeader title={t.tasks.detail.documents} />
      {task.documents.length === 0 ? (
        <EmptyNote>{t.tasks.detail.noDocuments}</EmptyNote>
      ) : (
        <ul className="divide-y divide-border pb-2">
          {task.documents.map((document) => {
            const Icon = DOCUMENT_ICON[document.kind];
            return (
              <li key={document.id} className="flex items-center gap-3 px-5 py-3">
                <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium">{document.title}</span>
                  <span className="text-caption text-muted-foreground">
                    {t.documentKind[document.kind]} · {timeAgo(document.updatedAt, now)}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function History({ task }: { task: Task }): ReactNode {
  const { now } = useApp();
  return (
    <Panel>
      <PanelHeader title={t.tasks.detail.history} />
      <ol className="flex flex-col gap-4 px-5 pb-5">
        {task.history.map((entry) => (
          <li key={`${entry.at}-${entry.text}`} className="relative flex flex-col gap-0.5 pl-5">
            <span aria-hidden className="absolute top-2 left-0 size-2 rounded-full bg-border-strong" />
            <span>{entry.text}</span>
            <span className="text-caption text-muted-foreground">{timeAgo(entry.at, now)}</span>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

const FINDING_TONE = { blocker: 'danger', warning: 'warn', suggestion: 'info' } as const;

function Review({ task }: { task: Task }): ReactNode {
  const { now } = useApp();
  const c = t.codeReview;
  const review = task.review;
  const findings = review.findings ?? [];
  const tests = review.tests ?? [];
  // Uma linha só (18/12, "compactar"): o estado e o começo do resumo; o resto abre no título.
  const [folded, setOpen] = useFold('tarefa:revisao', false);
  const bodyId = useId();
  // O que pede uma ação (teste que falhou, repositório sem comando de teste, bloqueio) fica sempre aberto.
  const attention =
    review.status === 'changes-requested' || tests.some((each) => each.status === 'failed' || each.reason === 'no-command') || findings.some((finding) => finding.severity === 'blocker');
  const open = folded || attention;
  const foldable = Boolean(review.summary) && !attention;
  return (
    <Panel aria-label={t.route.step.review} data-review-line>
      <PanelHeader
        title={t.route.step.review}
        action={<Pill tone={REVIEW_TONE[review.status]}>{t.review[review.status]}</Pill>}
        {...(foldable ? { fold: { open, onToggle: setOpen, controls: bodyId } } : {})}
        summary={foldable && !open ? <span className="line-clamp-1 max-w-[40rem] text-sm text-muted-foreground">{review.summary}</span> : undefined}
      />
      {review.running ? (
        <p aria-live="polite" className="mx-5 mb-3 flex items-center gap-2 rounded-md bg-muted px-3 py-2 text-sm">
          <Loader2 aria-hidden className="size-4 shrink-0 animate-spin text-primary" />
          {review.running === 'quick' ? t.quality.quick.runningQuick : review.running === 'full' ? t.quality.quick.runningFull : t.quality.quick.runningAi}
        </p>
      ) : null}
      {review.summary && open ? (
        <div id={bodyId} className="flex flex-col gap-3 px-5 pb-5">
          <p>{review.summary}</p>
          {tests.length > 0 ? (
            <section className="flex flex-col gap-1.5">
              <h3 className="text-sm font-semibold">{c.tests}</h3>
              <ul className="flex flex-col gap-1.5">
                {tests.map((each) => (
                  <li key={each.repository} className="flex flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <ToneIcon tone={each.status === 'passed' ? 'ok' : each.status === 'failed' ? 'danger' : 'neutral'} className="size-4 shrink-0" />
                      <span className="font-medium">{each.repository}</span>
                      {each.command ? <Code className="text-muted-foreground">{each.command}</Code> : null}
                      <span className="text-muted-foreground">
                        {each.status === 'passed' ? c.passed : each.status === 'failed' ? c.failed : each.reason ? c.notRun[each.reason] : ''}
                      </span>
                      {each.command && each.reason !== 'no-command' ? <TestCommandFix repositoryName={each.repository} open={false} /> : null}
                    </span>
                    {each.reason === 'no-command' ? (
                      <div className="ml-6">
                        <TestCommandFix repositoryName={each.repository} open />
                      </div>
                    ) : null}
                    {each.quick ? (
                      <span className="ml-6 flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
                        <ToneIcon tone={each.quick.status === 'passed' ? 'ok' : each.quick.status === 'failed' ? 'danger' : 'neutral'} className="size-3.5 shrink-0" />
                        <span className="font-medium text-foreground">{t.quality.quick.title}</span>
                        <span>
                          {each.quick.status === 'passed'
                            ? t.quality.quick.passed(each.quick.seconds)
                            : each.quick.status === 'failed'
                              ? t.quality.quick.failed(each.quick.seconds)
                              : t.quality.quick.notRelated}
                        </span>
                        {each.quick.targets ? <span>· {t.quality.quick.targets(each.quick.targets)}</span> : null}
                        {each.seconds !== undefined ? <span>· {t.quality.quick.full} {each.status === 'passed' ? t.quality.quick.passed(each.seconds) : each.status === 'failed' ? t.quality.quick.failed(each.seconds) : ''}</span> : null}
                      </span>
                    ) : null}
                    {each.output && each.output.length > 0 && each.status !== 'passed' ? (
                      <details className="ml-6">
                        <summary className="cursor-pointer text-caption text-primary">{c.showOutput}</summary>
                        <pre className="mt-1 max-h-56 overflow-auto rounded-md bg-muted p-2 font-mono text-caption whitespace-pre-wrap">{each.output.join('\n')}</pre>
                      </details>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {findings.length > 0 ? (
            <section className="flex flex-col gap-1.5">
              <h3 className="text-sm font-semibold">{c.findings}</h3>
              <FilteredFindings findings={findings} repositories={task.repositories.map((each) => each.repositoryId)}>
                {(shown) => (
                  <ul className="flex flex-col gap-1.5">
                    {shown.map((finding, index) => (
                      <li key={index} className="flex items-start gap-2">
                        <ToneIcon tone={FINDING_TONE[finding.severity]} className="mt-0.5 size-4 shrink-0" />
                        <span>
                          {finding.text}
                          {finding.path ? (
                            <Code className="ml-1.5 text-muted-foreground">
                              {finding.path}
                              {finding.line ? `:${finding.line}` : ''}
                            </Code>
                          ) : null}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </FilteredFindings>
            </section>
          ) : null}
          {review.at ? <p className="text-caption text-muted-foreground">{timeAgo(review.at, now)}</p> : null}
        </div>
      ) : (
        <div className="pb-2" />
      )}
    </Panel>
  );
}

export function TaskScreen({ taskRef }: { taskRef: string }): ReactNode {
  const { api, snapshot, features, now } = useApp();
  const task = findTask(snapshot.tasks, taskRef);
  const arrived = task?.card?.arrivedAt !== undefined;
  useEffect(() => {
    if (task && arrived) void api.seenCard(task.id);
  }, [api, task?.id, arrived]);

  const back = (
    <a href={hrefFor({ screen: 'control' })} className="text-sm font-medium text-primary hover:underline">
      ← {t.tasks.detail.back}
    </a>
  );

  if (!task) {
    return <ScreenHeader title={t.tasks.detail.notFound} eyebrow={back} />;
  }

  const system = snapshot.systems.find((candidate) => candidate.id === task.systemId);

  return (
    <>
      <ScreenHeader
        eyebrow={
          <>
            <p className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              {back}
              {/* "Sem card ainda" só quer dizer algo onde existem cards. */}
              {features.cards || task.cardId !== undefined ? (
                <span className="text-sm text-muted-foreground">
                  {task.cardId === undefined ? t.common.noCard : t.common.card(task.cardId)}
                </span>
              ) : null}
              {task.card ? (
                <a
                  href={task.card.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
                >
                  {t.cards.open}
                  <ExternalLink aria-hidden className="size-3.5" />
                </a>
              ) : null}
              {task.card?.arrivedAt ? <Pill tone="info">{t.cards.arrived}</Pill> : null}
              <CardChangedPill task={task} />
            </p>
            {/* Onde o card fica no Azure: da Iniciativa até ele. */}
            <CardTreePath task={task} />
          </>
        }
        title={task.title}
        actions={
          <span className="flex flex-wrap items-center gap-2">
            <TrailButton task={task} />
            <TaskMoreActions task={task} />
          </span>
        }
        intro={
          <span className="flex flex-wrap items-center gap-2">
            <Pill tone="neutral">{t.stage[task.stage]}</Pill>
            {features.cardsCreate && withoutCard(task) ? (
              <span title={t.cardRequired.badgeHint}>
                <Pill tone="warn">{t.cardRequired.badge}</Pill>
              </span>
            ) : null}
            {system ? <Tag>{system.name}</Tag> : null}
            {task.priority === 1 && task.stage !== 'done' ? <UrgentMark /> : null}
            {task.dueOn && task.stage !== 'done' ? <DuePill dueOn={task.dueOn} now={now} /> : null}
            {task.stage !== 'done' ? <GuessedDue task={task} /> : null}
            <TaskKind cardType={task.cardId === undefined ? task.cardType : undefined} effort={task.effort} />
            <EstimatePill task={task} />
            {task.origin?.request.chat ? (
              <span className="text-sm text-muted-foreground">
                <FromTeams chat={task.origin.request.chat} source={task.origin.request.source} />
              </span>
            ) : null}
            {task.requestedBy ? (
              <span className="inline-flex items-center gap-1.5 text-sm">
                <Avatar name={task.requestedBy} size="sm" />
                {t.common.requestedBy(task.requestedBy)}
              </span>
            ) : null}
          </span>
        }
      />
      <TaskTabs key={task.id} task={task} />
    </>
  );
}

type TaskTab = 'summary' | 'agents' | 'details';
const TASK_TABS: readonly TaskTab[] = ['summary', 'agents', 'details'];

/**
 * A tela da tarefa em três abas (eram cinco até 18/12, pedido do João: "dá
 * para dar uma compactada"): Resumo (onde parei, o próximo passo e o caminho
 * até produção), Agentes e qualidade (cada agente numa linha e, ao lado, o que
 * falta para a homologação) e Detalhes (o pedido, as pendências, os
 * repositórios, a estimativa, o custo e o histórico). A equipe de agentes fica
 * à vista ao lado das abas. A aba aberta de cada tarefa fica lembrada.
 */
/**
 * "Agora nesta tarefa" (0.128.0): o mesmo jeito do "Agora" do Dashboard. Os avisos da tarefa (segredo no
 * código, de onde veio o bug, arquivos que quebram muito) numa linha cada; o painel inteiro, com os botões,
 * abre no modal. Sem aviso, a lista não aparece.
 */
function TaskNowList({ task }: { task: Task }): ReactNode {
  const { snapshot } = useApp();
  const o = t.organize.task;
  const scan = task.secretScan && task.secretScan.findings.length > 0 ? task.secretScan : undefined;
  const confirmed = confirmedOrigin(task);
  const guesses = useMemo(() => (isBug(task) && !confirmed ? originGuesses(task, snapshot) : []), [task, confirmed, snapshot]);
  const origin = confirmed ? (snapshot.tasks.find((each) => each.id === confirmed.taskId)?.title ?? confirmed.title) : guesses[0]?.task.title;
  useReadHotspots(task);
  const hot = hotTouches(task, snapshot.hotspots ?? [])[0];
  if (!scan && !origin && !hot) return null;
  return (
    <Panel aria-labelledby="task-now-title" data-task-now>
      <h2 id="task-now-title" className="px-5 pt-4 pb-1 font-heading text-base font-semibold">
        {o.now}
      </h2>
      <div className="flex flex-col divide-y divide-border pb-1">
        {scan ? (
          <ModalRow
            id="secret"
            title={t.app.secrets.title}
            icon={<KeyRound aria-hidden className={cx('size-4', scan.blocked ? 'text-destructive' : 'text-warning')} />}
            summary={o.nowSecret(scan.findings.length, t.app.secrets.where[scan.where])}
            width="xl"
          >
            <SecretScanPanel task={task} />
          </ModalRow>
        ) : null}
        {origin ? (
          <ModalRow id="bug-origin" title={t.learning.task.originTitle} icon={<Bug aria-hidden className="size-4 text-destructive" />} summary={confirmed ? o.nowOriginConfirmed(origin) : o.nowOrigin(origin)}>
            <BugOriginPanel task={task} />
          </ModalRow>
        ) : null}
        {hot ? (
          <ModalRow id="hot-files" title={t.hotspots.title} icon={<Flame aria-hidden className="size-4 text-warning" />} summary={o.nowHot(hot.file.path.split('/').pop() ?? hot.file.path)}>
            <HotFilesNotice task={task} />
          </ModalRow>
        ) : null}
      </div>
    </Panel>
  );
}

function TaskTabs({ task }: { task: Task }): ReactNode {
  const { snapshot, features } = useApp();
  const o = t.organize.task;
  const openPending = pendingOf(snapshot, task.id).filter((item) => item.doneAt === undefined).length;
  const flow = task.flowRun?.status;
  // Algum agente trabalhando agora nesta tarefa: um fluxo, ou um trabalho pedido de outro lugar ("Corrigir com a IA").
  const busy = flow === 'running' || FLOW_AGENTS.some((agent) => workRunning(task, agent)) || task.dataAnalysis?.status === 'running';
  // A equipe trabalhando aparece em cima das abas (os mascotes, 18/12): a tarefa não pula sozinha para a aba dos agentes.
  // As abas antigas ("quality", "cost") lembradas de antes caem no Resumo.
  const [tab, setTab] = useRemembered(`tarefa-aba:${task.id}`, TASK_TABS, 'summary');
  const hasAgents = features.prevalidate;
  const doneMissing = useDoneMissing(task);
  const pipelinesRoute = routeApplies(task, features);
  const agentsBadge = busy ? <TabDot /> : flow === 'waiting' ? <TabDot tone="warn" /> : doneMissing > 0 ? doneMissing : undefined;
  const agentsBadgeLabel = busy ? o.working : flow === 'waiting' ? o.waiting : doneMissing > 0 ? t.quality.tabMissing(doneMissing) : undefined;
  return (
    <>
      {/* Os agentes trabalhando ficam em cima das abas, à vista no Resumo e nos Detalhes (18/12); na aba deles já está tudo. */}
      {tab === 'agents' ? null : <AgentCrew task={task} link={false} row={false} />}
      <ScreenTabs
        label={o.label}
        value={tab}
        onChange={setTab}
        aside={hasAgents ? <TeamPeek task={task} onOpen={() => setTab('agents')} /> : null}
        tabs={[
          {
            value: 'summary',
            label: o.summary,
            icon: <LayoutList aria-hidden />,
          },
          {
            value: 'agents',
            label: o.agents,
            short: o.agentsShort,
            icon: <Bot aria-hidden />,
            badge: agentsBadge,
            badgeLabel: agentsBadgeLabel,
          },
          {
            value: 'details',
            label: o.details,
            icon: <FileText aria-hidden />,
            badge: openPending > 0 ? openPending : undefined,
            badgeLabel: o.pending(openPending),
          },
        ]}
      >
        <ScreenTabPanel value="summary">
          <ArchivedNotice task={task} />
          <WhichSystem task={task} />
          <CardChangePanel task={task} />
          <LaneStrip task={task} />
          <PilotStrip task={task} />
          {/* Sem espera, o "Esperando alguém" fica no "Mais", no alto. */}
          {task.waitingOn ? <WaitingPanel task={task} /> : null}
          {/* Os avisos da tarefa numa lista curta (0.128.0): segredo no código, de onde veio o bug, arquivos que quebram.
              Cada linha abre o modal com os botões. */}
          <TaskNowList task={task} />
          <DeliveredPanels task={task} />
          <FocusStrip task={task} />
          <WhereIStopped task={task} />
          <SpecLine task={task} />
          {/* O hotfix guiado: branch de produção, correção, Subida fora da data e a volta para a dev. */}
          {/* Ainda não é hotfix: o convite fica no "Mais", no alto. */}
          {features.branches && task.hotfix ? <HotfixPanel task={task} /> : null}
          {/* Um card grande pode virar partes que andam em paralelo. */}
          <SlicingPanel task={task} />
          {/* Um próximo passo só (0.128.0): com o piloto no alto dizendo o mesmo, o painel grande não aparece. */}
          {pipelinesRoute ? <NextStepPanel task={task} /> : null}
          {/* Um card vai para o quadro de um sistema: o sistema vem primeiro. */}
          {features.cardsCreate && task.cardId === undefined && task.stage !== 'done' && task.systemId ? <CardBlock task={task} /> : null}
          {pipelinesRoute ? <Journey task={task} /> : task.card ? <CardProgress task={task} /> : <Progress task={task} />}
          {/* O teste no grupo de homologação do Teams: o post, a planilha e o que quem testa respondeu. */}
          <HomologGroupPanel task={task} />
          {/* A revisão antes do PR (os testes neste computador e a leitura da IA): o portão do próximo passo. */}
          {features.review ? <Review task={task} /> : null}
          {/* O que a IA achou no pull request aberto: junto do caminho, antes de aprovar. */}
          {features.promote ? <PrReviewPanel task={task} /> : null}
          {/* O estado do card no Azure, para escolher (até concluir), e os filhos dele com o estado de cada um. */}
          {task.cardId !== undefined && task.card ? <CardStatusView cardId={task.cardId} version={task.card.rev ?? task.card.state} /> : null}
          {/* O que os agentes trouxeram e espera uma resposta: conflito de branch, comentário de revisão, mensagem no card. */}
          <AutopilotTaskPanels task={task} />
        </ScreenTabPanel>
        <ScreenTabPanel value="agents">
          {/* Os agentes à esquerda, um por linha; a qualidade antes da homologação à direita (eram duas abas). */}
          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
            <div className="flex min-w-0 flex-col gap-6">
              {features.prevalidate ? <TaskAgentList task={task} /> : null}
              {hasAgents ? null : <p className="rounded-lg border border-dashed border-border-strong px-5 py-4 text-sm text-muted-foreground">{o.noAgents}</p>}
            </div>
            <section aria-label={t.quality.tab} className="flex min-w-0 flex-col gap-6">
              <TaskQualityPanels task={task} stacked />
            </section>
          </div>
        </ScreenTabPanel>
        <ScreenTabPanel value="details">
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <div className="flex min-w-0 flex-col gap-6">
              <Pending task={task} />
              <Request task={task} />
              <Origin task={task} />
              {/* As sessões do Copilot no VS Code ligadas a esta tarefa, com os commits de cada uma. */}
              <TaskCodeSessions task={task} />
              {/* O tempo real de hoje: blocos das sessões, commits e pipelines, contra a estimativa do card. */}
              <TaskRealTime task={task} />
              <History task={task} />
            </div>
            <div className="flex min-w-0 flex-col gap-6">
              {features.branches ? <Repositories task={task} /> : null}
              {/* A especificação, o pré-mortem, as decisões e os testes numa página, anexada ao card. */}
              <DossierPanel task={task} />
              {features.writer ? <Documents task={task} /> : null}
              {/* O que era a aba "Custo e histórico": estimativa, onde esperou e o custo de IA. */}
              <TaskEstimatePanel task={task} />
              <TaskJourneyPanel task={task} />
              {features.prevalidate || task.aiSpend ? <TaskCostPanel task={task} /> : null}
            </div>
          </div>
        </ScreenTabPanel>
      </ScreenTabs>
    </>
  );
}

/**
 * "Mais", no alto da tarefa (18/12): o que se usa de vez em quando sai do
 * Resumo e fica num balão. Marcar que espera alguém, começar um hotfix e
 * excluir a tarefa. Quando a tarefa já espera alguém ou já é hotfix, o painel
 * volta ao Resumo, com o que fazer.
 */
function TaskMoreActions({ task }: { task: Task }): ReactNode {
  const { api, open, features, notify } = useApp();
  const [shown, setShown] = useState(false);
  const [starting, setStarting] = useState(false);
  const o = t.organize.task;
  const item =
    'flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted disabled:cursor-not-allowed disabled:opacity-50';
  const pick = (action: () => void) => () => {
    setShown(false);
    action();
  };
  const canWait = task.stage !== 'done' && !task.waitingOn;
  const canHotfix = features.branches && !task.hotfix && showsHotfix(task);
  function startHotfix(): void {
    setStarting(true);
    void api
      .startHotfix({ taskId: task.id })
      .then(() => notify(t.hotfix.startedShort))
      .catch((error: unknown) => notify(error instanceof Error ? error.message : String(error)))
      .finally(() => {
        setStarting(false);
        setShown(false);
      });
  }
  return (
    <Popover open={shown} onOpenChange={setShown}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" icon={<Ellipsis aria-hidden className="size-4" />} aria-label={o.moreLabel(task.title)} data-task-more>
          <span className="max-sm:sr-only">{o.more}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(20rem,calc(100vw-1.5rem))] p-1.5" aria-label={o.moreLabel(task.title)}>
        <ul className="flex flex-col">
          {canWait ? (
            <li>
              <button type="button" className={item} aria-label={t.followUp.dialog.openFor(task.title)} onClick={pick(() => open({ kind: 'waiting-on', taskId: task.id }))}>
                <Lock aria-hidden className="size-4 text-kind-request" />
                {t.followUp.dialog.open}
              </button>
            </li>
          ) : null}
          {canHotfix ? (
            <li>
              <button type="button" className={item} disabled={starting} onClick={startHotfix} title={t.hotfix.startHint}>
                {starting ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <GitBranch aria-hidden className="size-4 text-warning" />}
                {t.hotfix.start}
              </button>
            </li>
          ) : null}
          <li>
            <button type="button" className={cx(item, 'text-destructive')} onClick={pick(() => open({ kind: 'delete-task', taskId: task.id }))}>
              <Trash2 aria-hidden className="size-4" />
              {t.deleteTask.action}
            </button>
          </li>
        </ul>
      </PopoverContent>
    </Popover>
  );
}
