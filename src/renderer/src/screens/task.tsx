import { GuessedDue, WaitingPanel } from '@/components/follow-ups';
import { BugOriginPanel, TaskJourneyPanel } from '@/components/learning';
import { SecretScanPanel } from '@/components/secret-scan';
import { Check, Database, ExternalLink, FileText, Loader2, FolderOpen, GitBranch, MessageSquareText, PencilLine, Sparkles, Undo2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactNode } from 'react';
import { ENVIRONMENT_ORDER } from '@shared/domain/model';
import type { DocumentKind, Task, TaskStage } from '@shared/domain/model';
import type { MaestroApi } from '@shared/contracts/api';
import { dayAndTime, timeAgo } from '@shared/presentation/format/dates';
import { canUndo } from '@shared/domain/tasks/auto';
import { findTask } from '@shared/domain/tasks/naming';
import { pendingOf } from '@shared/domain/tasks/pending';
import { stageForEnvironment } from '@shared/domain/delivery/pipeline';
import { RELEASE_ACTIVE } from '@shared/domain/delivery/release';
import { homologGroupOf } from '@shared/domain/delivery/homolog-group';
import { suggestTitle } from '@shared/domain/tasks/request';
import { nextAction, routeOptionsOf } from '@shared/domain/tasks/route';
import type { NextAction } from '@shared/domain/tasks/route';
import { CardBlock } from '@/components/card-block';
import { AutopilotTaskPanels } from '@/components/autopilot-task';
import { SOURCE_ICON } from '@/components/capture';
import { RouteLine } from '@/components/journey';
import { TaskPendingList } from '@/components/pending';
import { PrevalidationPanel } from '@/components/prevalidation';
import { TaskAgentsPanel } from '@/components/task-agents';
import { DataAnalysisPanel } from '@/components/data-analysis';
import { TaskFlowPanel } from '@/components/agent-flow';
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
} from '@/components/kit';
import type { Tone } from '@/components/kit';
import { CardTreePath } from '@/components/card-tree';
import { FromTeams, TaskKind } from '@/components/task-kind';
import { useApp, useStartTask } from '@/lib/app';
import { hrefFor, navigate } from '@/lib/router';
import { DuePill, UrgentMark } from '@/components/task-signals';
import { CardChangePanel, CardChangedPill } from '@/components/card-change';
import { DeliveredPanels } from '@/components/people';
import { HotfixPanel } from '@/components/hotfix-panel';
import { HomologGroupPanel } from '@/components/homolog-group';
import { TaskQualityPanels, useDoneMissing } from '@/components/task-quality';
import { t } from '@/textos';
import { ScreenTabPanel, ScreenTabs, TabDot } from '@/components/screen-tabs';
import { useRemembered } from '@/lib/remembered';
import { FLOW_AGENTS, workRunning } from '@shared/domain/ai/flows';
import { ConcludeButton, FocusStrip } from '@/components/now';
import { CardStatusView } from '@/components/card-status';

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

function AiNote(): ReactNode {
  return (
    <span className="inline-flex items-center gap-1 text-caption text-muted-foreground">
      <Sparkles aria-hidden className="size-3.5" />
      {t.common.aiCost}
    </span>
  );
}

/** "Abrir no VS Code": os repositórios da tarefa, no editor deste computador. */
async function openEditor(api: MaestroApi, taskId: string, notify: (text: string) => void): Promise<void> {
  const editor = await api.openTaskInEditor(taskId).catch(() => 'none' as const);
  if (editor === 'folder') notify(t.common.openedFolder);
  else if (editor === 'none') notify(t.common.noFolder);
}

/** O único próximo passo da tarefa, com o botão que o faz. */
function NextStep({ task, action }: { task: Task; action: NextAction }): ReactNode {
  const { api, snapshot, now, open, notify } = useApp();
  const [busy, setBusy] = useState(false);
  // Com o grupo de homologação escolhido e o Teams conectado, o roteiro vai para o grupo, e a resposta volta sozinha.
  const toGroup = homologGroupOf(snapshot.variables) !== null && snapshot.connections.some((connection) => connection.id === 'teams' && connection.status === 'connected');

  async function work(job: () => Promise<void>, done: string): Promise<void> {
    setBusy(true);
    try {
      await job();
      notify(done);
    } finally {
      setBusy(false);
    }
  }

  const a = t.tasks.action;
  switch (action.kind) {
    case 'start':
      return (
        <>
          <p className="text-muted-foreground">{a.startHint}</p>
          <Button variant="primary" onClick={() => open({ kind: 'start', taskId: task.id })}>
            {a.start}
          </Button>
        </>
      );
    case 'code':
      return (
        <>
          <p className="text-muted-foreground">{a.code}</p>
          <Button
            variant="primary"
            icon={<FolderOpen aria-hidden className="size-4" />}
            onClick={() => void openEditor(api, task.id, notify)}
          >
            {t.common.openInEditor}
          </Button>
        </>
      );
    case 'send-changes':
      return (
        <>
          <p className="text-muted-foreground">{t.route.unsentChanges(action.count)}.</p>
          <Button
            variant="primary"
            busy={busy}
            onClick={() =>
              void work(async () => {
                const sent = await api.sendTaskChanges(task.id);
                const left = sent.filter((each) => each.uncommitted > 0);
                if (left.length > 0) notify(t.tasks.toast.uncommitted(left.map((each) => each.repository), left.reduce((total, each) => total + each.uncommitted, 0)));
              }, t.tasks.toast.sent).catch((error: unknown) =>
                // A procura de segredos parou o envio: a tarefa mostra onde, em "Segredo no código".
                notify(String((error as Error)?.message ?? error).includes('secrets-found') ? t.app.secrets.sendBlocked(task.secretScan?.findings.length ?? 1) : t.tasks.toast.sendFailed),
              )
            }
          >
            {a.sendChanges}
          </Button>
        </>
      );
    case 'request-review':
      return (
        <>
          <p className="text-muted-foreground">{t.review[task.review.status]}.</p>
          <span className="flex flex-wrap items-center gap-3">
            <AiNote />
            <Button
              variant="primary"
              busy={busy}
              onClick={() => void work(() => api.requestReview(task.id), t.tasks.toast.reviewed).catch(() => notify(t.tasks.toast.reviewFailed))}
            >
              {busy ? a.reviewing : a.requestReview}
            </Button>
          </span>
        </>
      );
    case 'promote': {
      const booked = task.promotions[action.environment].scheduledFor;
      return (
        <>
          <p className="text-muted-foreground">
            {booked ? `${t.route.scheduled(dayAndTime(booked, now).toLowerCase())}.` : a.readyFor(t.environment[action.environment])}
          </p>
          <Button variant="primary" onClick={() => open({ kind: 'promote', taskId: task.id, environment: action.environment })}>
            {a.promote(t.environment[action.environment])}
          </Button>
        </>
      );
    }
    case 'run-pipeline': {
      const repositoryIds = new Set(task.repositories.map((repository) => repository.repositoryId));
      const pipeline = snapshot.pipelines.find(
        (candidate) => repositoryIds.has(candidate.repositoryId) && stageForEnvironment(candidate, action.environment),
      );
      return (
        <>
          <p className="text-muted-foreground">{t.route.waitingPipeline}.</p>
          <Button
            variant="primary"
            disabled={!pipeline}
            onClick={() =>
              pipeline && open({ kind: 'run', pipelineId: pipeline.id, taskId: task.id, environment: action.environment })
            }
          >
            {a.runPipeline(t.environment[action.environment])}
          </Button>
        </>
      );
    }
    case 'write-test-script':
      return (
        <>
          <p className="text-muted-foreground">{t.route.testScriptNotSent}.</p>
          <span className="flex flex-wrap items-center gap-3">
            <AiNote />
            <Button variant="primary" busy={busy} onClick={() => work(() => api.sendTestScript(task.id), toGroup ? t.homologGroup.task.posted : t.tasks.toast.testScript)}>
              {toGroup ? t.homologGroup.task.post : a.writeTestScript}
            </Button>
          </span>
        </>
      );
    case 'wait-client':
      return (
        <>
          <p className="text-muted-foreground">{task.homologPost?.status === 'waiting' ? t.homologGroup.task.waitingGroup(task.homologPost.chatName) : a.waitClient}</p>
          <span className="flex flex-wrap gap-2">
            <Button onClick={() => work(() => api.recordClientValidation(task.id, 'rejected'), t.tasks.toast.clientRejected)}>
              {a.clientRejected}
            </Button>
            <Button
              variant="primary"
              onClick={() => work(() => api.recordClientValidation(task.id, 'approved'), t.tasks.toast.clientApproved)}
            >
              {a.clientApproved}
            </Button>
          </span>
        </>
      );
    case 'wait': {
      const running = task.promotions[action.environment].status === 'pipeline-running';
      const environment = t.environment[action.environment];
      return <p className="text-muted-foreground">{running ? a.waitPipeline(environment) : a.waitPullRequest(environment)}</p>;
    }
    case 'release': {
      const r = t.release.task;
      const release = (snapshot.releases ?? []).find((each) => each.taskIds.includes(task.id) && RELEASE_ACTIVE.includes(each.status));
      if (release) {
        return (
          <>
            <p className="text-muted-foreground">{r.inRelease(t.release.status[release.status])}</p>
            <Button onClick={() => navigate({ screen: 'promotions' })}>{r.openReleases}</Button>
          </>
        );
      }
      return task.consent ? (
        <>
          <p className="text-muted-foreground">{r.ready(task.consent.by)}</p>
          <span className="flex flex-wrap items-center gap-3">
            <Button variant="ghost" onClick={() => open({ kind: 'consent', taskId: task.id })}>
              {t.release.changeConsent}
            </Button>
            <Button variant="primary" onClick={() => navigate({ screen: 'promotions' })}>
              {r.openReleases}
            </Button>
          </span>
        </>
      ) : (
        <>
          <p className="text-muted-foreground">{r.needsConsent}</p>
          <Button variant="primary" onClick={() => open({ kind: 'consent', taskId: task.id })}>
            {t.release.recordConsent}
          </Button>
        </>
      );
    }
    case 'none':
      return <p className="text-muted-foreground">{a.done}</p>;
  }
}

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

/** Uma tarefa com código pronto numa branch, ou já subindo: o caminho até a produção vale para ela. */
function onRoute(task: Task): boolean {
  return (
    task.repositories.some((entry) => entry.branch && entry.changedFiles > 0) ||
    ENVIRONMENT_ORDER.some((environment) => task.promotions[environment].status !== 'not-started')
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
      <h2 id="task-next-step-title" className="text-xs font-semibold tracking-[0.08em] text-primary uppercase">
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
  return (
    <Panel aria-label={t.route.step.review}>
      <PanelHeader title={t.route.step.review} action={<Pill tone={REVIEW_TONE[review.status]}>{t.review[review.status]}</Pill>} />
      {review.running ? (
        <p aria-live="polite" className="mx-5 mb-3 flex items-center gap-2 rounded-md bg-muted px-3 py-2 text-sm">
          <Loader2 aria-hidden className="size-4 shrink-0 animate-spin text-primary" />
          {review.running === 'quick' ? t.quality.quick.runningQuick : review.running === 'full' ? t.quality.quick.runningFull : t.quality.quick.runningAi}
        </p>
      ) : null}
      {review.summary ? (
        <div className="flex flex-col gap-3 px-5 pb-5">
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
                    </span>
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
              <ul className="flex flex-col gap-1.5">
                {findings.map((finding, index) => (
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
        intro={
          <span className="flex flex-wrap items-center gap-2">
            <Pill tone="neutral">{t.stage[task.stage]}</Pill>
            {system ? <Tag>{system.name}</Tag> : null}
            {task.priority === 1 && task.stage !== 'done' ? <UrgentMark /> : null}
            {task.dueOn && task.stage !== 'done' ? <DuePill dueOn={task.dueOn} now={now} /> : null}
            {task.stage !== 'done' ? <GuessedDue task={task} /> : null}
            <TaskKind cardType={task.cardId === undefined ? task.cardType : undefined} effort={task.effort} />
            <EstimatePill task={task} />
            {task.origin?.request.chat ? (
              <span className="text-sm text-muted-foreground">
                <FromTeams chat={task.origin.request.chat} />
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

type TaskTab = 'summary' | 'agents' | 'quality' | 'details' | 'cost';
const TASK_TABS: readonly TaskTab[] = ['summary', 'agents', 'quality', 'details', 'cost'];

/**
 * A tela da tarefa em quatro abas: Resumo (onde parei, o próximo passo e o
 * caminho até produção), Agentes (pré-validação, fluxo, agentes da tarefa e a
 * revisão do PR), Detalhes (o pedido, as pendências, os repositórios, os
 * arquivos) e Custo e histórico. A aba aberta de cada tarefa fica lembrada.
 */
function TaskTabs({ task }: { task: Task }): ReactNode {
  const { snapshot, features } = useApp();
  const o = t.organize.task;
  const openPending = pendingOf(snapshot, task.id).filter((item) => item.doneAt === undefined).length;
  const flow = task.flowRun?.status;
  // Algum agente trabalhando agora nesta tarefa: um fluxo, ou um trabalho pedido de outro lugar ("Corrigir com a IA").
  const busy = flow === 'running' || FLOW_AGENTS.some((agent) => workRunning(task, agent)) || task.dataAnalysis?.status === 'running';
  // Sem uma aba escolhida antes, a tarefa abre onde está a ação: nos Agentes, se eles estão trabalhando.
  const [opening] = useState<TaskTab>(() => (busy ? 'agents' : 'summary'));
  const [tab, setTab] = useRemembered(`tarefa-aba:${task.id}`, TASK_TABS, opening);
  // E quando um agente começa com a tarefa aberta, a aba Agentes abre para mostrar o trabalho.
  const wasBusy = useRef(busy);
  useEffect(() => {
    if (busy && !wasBusy.current) setTab('agents');
    wasBusy.current = busy;
  }, [busy, setTab]);
  const hasAgents = features.prevalidate;
  const doneMissing = useDoneMissing(task);
  const pipelinesRoute = features.pipelines || (features.promote && onRoute(task));
  return (
    <ScreenTabs
      label={o.label}
      value={tab}
      onChange={setTab}
      tabs={[
        { value: 'summary', label: o.summary },
        {
          value: 'agents',
          label: o.agents,
          badge: busy ? <TabDot /> : flow === 'waiting' ? <TabDot tone="warn" /> : undefined,
          badgeLabel: busy ? o.working : flow === 'waiting' ? o.waiting : undefined,
        },
        {
          value: 'quality',
          label: t.quality.tab,
          badge: doneMissing > 0 ? doneMissing : undefined,
          badgeLabel: doneMissing > 0 ? t.quality.tabMissing(doneMissing) : undefined,
        },
        { value: 'details', label: o.details, badge: openPending > 0 ? openPending : undefined, badgeLabel: o.pending(openPending) },
        { value: 'cost', label: o.cost },
      ]}
    >
      <ScreenTabPanel value="summary">
        <WhichSystem task={task} />
        <CardChangePanel task={task} />
        <WaitingPanel task={task} />
        {/* Num bug: de que entrega ele pode ter vindo. Numa entrega: os bugs ligados a ela. */}
        <BugOriginPanel task={task} />
        <DeliveredPanels task={task} />
        <SecretScanPanel task={task} />
        <FocusStrip task={task} />
        <WhereIStopped task={task} />
        {/* O hotfix guiado: branch de produção, correção, Subida fora da data e a volta para a dev. */}
        {features.branches ? <HotfixPanel task={task} /> : null}
        {/* Um card grande pode virar partes que andam em paralelo. */}
        <SlicingPanel task={task} />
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
        {features.prevalidate ? <PrevalidationPanel task={task} /> : null}
        {features.prevalidate ? <TaskFlowPanel task={task} /> : null}
        {features.prevalidate ? <TaskAgentsPanel task={task} /> : null}
        {/* "Analisar com o banco": o analista de dados consulta os bancos liberados, só lendo. */}
        {features.prevalidate ? <DataAnalysisPanel task={task} /> : null}
        {hasAgents ? null : <p className="rounded-lg border border-dashed border-border-strong px-5 py-4 text-sm text-muted-foreground">{o.noAgents}</p>}
      </ScreenTabPanel>
      <ScreenTabPanel value="quality">
        <TaskQualityPanels task={task} />
      </ScreenTabPanel>
      <ScreenTabPanel value="details">
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-6">
            <Pending task={task} />
            <Request task={task} />
            <Origin task={task} />
          </div>
          <div className="flex min-w-0 flex-col gap-6">
            {features.branches ? <Repositories task={task} /> : null}
            {features.writer ? <Documents task={task} /> : null}
          </div>
        </div>
      </ScreenTabPanel>
      <ScreenTabPanel value="cost">
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-6">
            <TaskEstimatePanel task={task} />
            <TaskJourneyPanel task={task} />
            {features.prevalidate || task.aiSpend ? <TaskCostPanel task={task} /> : null}
          </div>
          <History task={task} />
        </div>
      </ScreenTabPanel>
    </ScreenTabs>
  );
}
