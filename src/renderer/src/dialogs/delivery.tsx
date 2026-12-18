import { DbPackageButtons } from '@/components/db-package';
import { ArrowRight, CalendarClock, CircleCheck, GitBranch, Lock, SquareKanban, TriangleAlert } from 'lucide-react';
import { suggestedTaskForRun } from '@shared/domain/tasks/trail';
import { linkableTasks, taskOption } from '@/components/trail';
import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { EnvironmentId, Pipeline, Task } from '@shared/domain/model';
import { dayAndTime, toDateTimeInputValue } from '@shared/presentation/format/dates';
import { allChecksPassed, promotionChecks } from '@shared/domain/tasks/checks';
import { openPendingCount } from '@shared/domain/tasks/pending';
import type { Check } from '@shared/domain/tasks/checks';
import { environmentReached, stageForEnvironment, stagesSkipped } from '@shared/domain/delivery/pipeline';
import { reviewModeOf } from '@shared/domain/review/pr-review';
import { variableValue } from '@shared/domain/connections/variables';
import { doneGateOf, prLimitOf } from '@shared/domain/quality/rules';
import { isBig } from '@shared/domain/quality/size';
import {
  Button,
  CancelButton,
  Code,
  Field,
  Pill,
  Segmented,
  Select,
  Modal,
  TextInput,
  ToneIcon,
  cx,
  useDismiss,
} from '@/components/kit';
import { ReleaseRisk } from '@/components/release-risk';
import { TeamOverlapSection } from '@/components/team';
import { currentNotices, noticeForTask, projectsOfTask } from '@shared/domain/delivery/homolog-notice';
import type { HomologNotice } from '@shared/domain/delivery/homolog-notice';
import { useApp } from '@/lib/app';
import { HomologSteps } from '@/components/release-board';
import type { PipelinePick } from '@shared/domain/delivery/release-desk';
import { t } from '@/textos';

/* ------------------------------------------------------------- a subida */

function checkText(check: Check): string {
  const c = t.promote.check;
  switch (check.id) {
    case 'all-sent':
      return check.passed ? c.allSentOk : c.allSentFail(check.unsent);
    case 'review-current':
      return check.passed ? c.reviewOk : c.reviewFail[check.review];
    case 'no-mixed-changes':
      return check.passed ? c.mixedOk : c.mixedFail(check.count, check.author);
    case 'client-approved':
      return check.passed ? c.clientOk : c.clientFail;
    case 'done-list':
      if (check.missing.length === 0) return t.quality.promote.doneOk;
      return check.warnOnly ? t.quality.promote.doneMissingWarn(check.missing) : t.quality.promote.doneMissing(check.missing);
  }
}

function tomorrowMorning(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 10, 0);
}

/** `queue`: só homologação, entra na fila e sobe sozinha na vez, depois do ensaio da junção. */
export type When = 'now' | 'later' | 'queue';

/** O que a pessoa escolheu diante de um aviso de homologação: subir mesmo assim, com um motivo. */
export interface NoticeChoice {
  override: boolean;
  reason: string;
}

/** O aviso de homologação do time que trava esta subida no horário escolhido (sem exceção já registrada para ele). */
function useBlockingNotice(task: Task, environment: EnvironmentId, at: Date): HomologNotice | undefined {
  return useBlockingNoticeOrNone(task, environment, at);
}

export function useBlockingNoticeOrNone(task: Task | undefined, environment: EnvironmentId, at: Date): HomologNotice | undefined {
  const { snapshot } = useApp();
  if (!task || environment !== 'hml' || Number.isNaN(at.getTime())) return undefined;
  const notice = noticeForTask(snapshot, task, at);
  return notice && task.promotions.hml.noticeOverride?.noticeId !== notice.id ? notice : undefined;
}

/** O aviso que trava a subida: de quem é, até quando, e as duas saídas (esperar acabar, ou subir com um motivo). */
function NoticeGuard({
  notice,
  when,
  choice,
  onChoice,
  onWait,
}: {
  notice: HomologNotice;
  when: When;
  choice: NoticeChoice;
  onChoice: (choice: NoticeChoice) => void;
  onWait: () => void;
}): ReactNode {
  const { now } = useApp();
  const n = t.team.notice;
  const until = dayAndTime(notice.end, now).toLowerCase();
  return (
    <section className="flex flex-col gap-3 rounded-md border border-destructive/50 bg-destructive-soft px-4 py-3" aria-live="polite">
      <p className="flex items-start gap-2.5">
        <Lock aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
        <span className="flex flex-col gap-0.5">
          <span className="font-semibold">{when === 'later' ? n.blockedLater(until) : n.blockedTitle(until)}</span>
          <span className="text-sm">{n.blockedBody(notice.reason, n.by(notice.by))}</span>
        </span>
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" icon={<CalendarClock aria-hidden className="size-4" />} onClick={onWait}>
          {n.waitButton}
        </Button>
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" checked={choice.override} onChange={(event) => onChoice({ ...choice, override: event.target.checked })} className="size-4 accent-destructive" />
          {n.overrideToggle}
        </label>
      </div>
      {choice.override ? (
        <Field label={n.overrideReason} htmlFor="notice-override" hint={n.overrideHint}>
          <TextInput id="notice-override" value={choice.reason} placeholder={n.overridePlaceholder} onChange={(event) => onChoice({ ...choice, reason: event.target.value })} />
        </Field>
      ) : null}
    </section>
  );
}

export function PromoteForm({
  task,
  environment,
  when,
  onWhen,
  dateTime,
  setDateTime,
  choice,
  onChoice,
  pipelines,
  compact,
}: {
  task: Task;
  environment: EnvironmentId;
  when: When;
  onWhen: (when: When) => void;
  dateTime: string;
  setDateTime: (value: string) => void;
  choice: NoticeChoice;
  onChoice: (choice: NoticeChoice) => void;
  /** A pipeline e as etapas escolhidas na Gestão de release. */
  pipelines?: PipelinePick[];
  /** Dentro do "Subir" da Gestão de release: sem repetir o título da tarefa. */
  compact?: boolean;
}): ReactNode {
  const { api, snapshot, now, notify, features } = useApp();
  const dismiss = useDismiss();
  const reviewMode = reviewModeOf(variableValue(snapshot.variables, 'REVISAO_IA'));
  const checks = promotionChecks(task, environment, doneGateOf(snapshot, task));
  const allowed = allChecksPassed(checks);
  const size = task.quality?.size;
  const limit = prLimitOf(snapshot.variables);
  const bigPr = environment === 'dev' && size && isBig(size, limit) ? size : undefined;
  const environmentName = t.environment[environment];
  const openPending = openPendingCount(snapshot, task.id);
  const at = when === 'later' ? new Date(dateTime) : now;
  const notice = useBlockingNotice(task, environment, at);
  const overriding = Boolean(notice && choice.override && choice.reason.trim());
  // Sem trava agora, mas um aviso começa nas próximas horas: dito, para ninguém subir em cima da hora sem saber.
  const soon =
    environment === 'hml' && !notice && when === 'now'
      ? currentNotices(snapshot.homologNotices, now, projectsOfTask(snapshot, task)).find((each) => new Date(each.start).getTime() - now.getTime() < 24 * 3_600_000)
      : undefined;

  const pullRequests = task.repositories.flatMap((entry) => {
    const repository = snapshot.repositories.find((candidate) => candidate.id === entry.repositoryId);
    return repository ? [{ name: repository.name, from: entry.branch, to: repository.environmentBranches[environment] }] : [];
  });

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!allowed || (notice && !overriding)) return;
    const override = { ...(overriding ? { noticeOverride: choice.reason.trim() } : {}), ...(pipelines?.length ? { pipelines } : {}) };
    if (when === 'queue') {
      await api.promote({ taskId: task.id, environment, queue: true, ...override });
      notify(t.subidas.queue.joined);
    } else if (when === 'later') {
      const scheduledFor = new Date(dateTime).toISOString();
      await api.promote({ taskId: task.id, environment, scheduledFor, ...override });
      notify(t.promote.scheduled(dayAndTime(scheduledFor, now).toLowerCase()));
    } else {
      await api.promote({ taskId: task.id, environment, ...override });
      notify(t.promote.opened(environmentName));
    }
    dismiss();
  }

  return (
    <form id="promote-form" onSubmit={submit} className="flex flex-col gap-6">
      {compact ? null : (
        <p>
          <span className="font-semibold">{task.title}</span>{' '}
          {task.cardId === undefined ? null : <span className="text-sm text-muted-foreground">{t.common.card(task.cardId)}</span>}
        </p>
      )}

      {notice ? (
        <NoticeGuard
          notice={notice}
          when={when}
          choice={choice}
          onChoice={onChoice}
          onWait={() => {
            onWhen('later');
            setDateTime(toDateTimeInputValue(new Date(notice.end)));
          }}
        />
      ) : null}
      {soon ? (
        <p className="flex items-start gap-2.5 rounded-md bg-warning-soft px-4 py-3">
          <CalendarClock aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>{t.team.notice.soon(dayAndTime(soon.start, now).toLowerCase())}</span>
        </p>
      ) : null}

      {bigPr ? (
        <p className="flex items-start gap-2.5 rounded-md bg-warning-soft px-4 py-3">
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>{t.quality.promote.bigWarning(bigPr.lines, limit)}</span>
        </p>
      ) : null}

      {/* O ensaio da junção, a nota dos testes e a fila: o que garante que a homologação não quebra. */}
      {environment === 'hml' ? <HomologSteps task={task} /> : null}

      {/* Quem mais mexe nos mesmos arquivos: antes de tudo, é o que pode atrapalhar alguém. */}
      {environment !== 'prod' ? <TeamOverlapSection task={task} environment={environment} /> : null}

      {/* Dito, não imposto: a pessoa decide se o que está pendente pode esperar. */}
      {openPending > 0 ? (
        <p className="flex items-start gap-2.5 rounded-md bg-warning-soft px-4 py-3">
          <ToneIcon tone="warn" className="mt-0.5" />
          <span>{t.pending.openOnTask(openPending)}</span>
        </p>
      ) : null}

      <section className="flex flex-col gap-2.5">
        <h3 className="text-sm font-semibold">{t.promote.checksTitle}</h3>
        <ul className="flex flex-col gap-2">
          {checks.map((check) => (
            <li
              key={check.id}
              className={cx('flex items-start gap-2.5 rounded-md px-3.5 py-2.5', check.passed ? 'bg-muted' : 'bg-destructive-soft')}
            >
              {check.passed ? (
                <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
              ) : (
                <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
              )}
              <span>{checkText(check)}</span>
            </li>
          ))}
        </ul>
      </section>

      <ReleaseRisk taskIds={[task.id]} environment={environment} at={when === 'later' && !Number.isNaN(new Date(dateTime).getTime()) ? new Date(dateTime) : now} />

      <section className="flex flex-col gap-2.5">
        <h3 className="text-sm font-semibold">{t.promote.whatHappens}</h3>
        <p className="text-muted-foreground">{t.promote.pullRequests(pullRequests.length)}</p>
        <ul className="flex flex-col gap-1.5">
          {pullRequests.map((pullRequest) => (
            <li key={pullRequest.name} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="font-medium">{pullRequest.name}</span>
              <Code className="text-muted-foreground">{pullRequest.from}</Code>
              <ArrowRight aria-hidden className="size-3.5 text-muted-foreground" />
              <Code>{pullRequest.to}</Code>
            </li>
          ))}
        </ul>
        {features.ai && reviewMode !== 'desligada' && environment !== 'prod' ? (
          <p className="mt-1 text-muted-foreground">{t.promote.aiReview(reviewMode === 'bloquear')}</p>
        ) : null}
        <p className="mt-1 text-muted-foreground">{t.promote.cardUpdate}</p>
        <blockquote className="rounded-md border-l-[3px] border-border-strong bg-muted px-4 py-3">
          {t.promote.cardComment(environmentName)}
        </blockquote>
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold">{t.promote.when}</h3>
        <Segmented<When>
          label={t.promote.when}
          value={when}
          onChange={onWhen}
          options={[
            { value: 'now', label: t.promote.now },
            ...(environment === 'hml' ? [{ value: 'queue' as const, label: t.subidas.queue.join }] : []),
            // Homologação sobe na hora (Gestão de release, 18/12): "Marcar para depois" só quando um aviso do time pede esperar.
            ...(environment !== 'hml' || when === 'later' ? [{ value: 'later' as const, label: t.promote.later }] : []),
          ]}
        />
        {when === 'queue' ? <p className="text-sm text-muted-foreground">{t.subidas.queue.joinHint}</p> : null}
        {when === 'later' ? (
          <Field label={t.promote.dateTime} htmlFor="promote-when">
            <TextInput
              id="promote-when"
              type="datetime-local"
              required
              className="max-w-64"
              value={dateTime}
              onChange={(event) => setDateTime(event.target.value)}
            />
          </Field>
        ) : null}
      </section>

      {/* Fica no fluxo da página para os botões de baixo nunca mudarem de lugar sob o ponteiro. */}
      <p className={cx('text-sm text-destructive', allowed && !(notice && !overriding) && 'invisible')} aria-hidden={allowed && !(notice && !overriding)}>
        {allowed ? t.team.notice.needsChoice : t.promote.blocked}
      </p>
    </form>
  );
}

export function PromoteDialog({ taskId, environment, scheduledFor }: { taskId: string; environment: EnvironmentId; scheduledFor?: string }): ReactNode {
  const { snapshot, close, now } = useApp();
  const [when, setWhen] = useState<When>(scheduledFor ? 'later' : 'now');
  const [dateTime, setDateTime] = useState(() => toDateTimeInputValue(scheduledFor ? new Date(scheduledFor) : tomorrowMorning(now)));
  const [choice, setChoice] = useState<NoticeChoice>({ override: false, reason: '' });
  const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
  const notice = useBlockingNoticeOrNone(task, environment, when === 'later' ? new Date(dateTime) : now);
  if (!task) return null;
  const allowed = allChecksPassed(promotionChecks(task, environment, doneGateOf(snapshot, task))) && !(notice && !(choice.override && choice.reason.trim()));

  return (
    <Modal
      title={t.promote.title(t.environment[environment])}
      kind="pipeline"
      onClose={close}
      width="lg"
      footer={
        <>
          <CancelButton />
          <Button variant="primary" type="submit" form="promote-form" disabled={!allowed} data-autofocus>
            {when === 'later' ? t.promote.confirmLater : when === 'queue' ? t.subidas.queue.join : t.promote.confirmNow}
          </Button>
        </>
      }
    >
      <PromoteForm task={task} environment={environment} when={when} onWhen={setWhen} dateTime={dateTime} setDateTime={setDateTime} choice={choice} onChoice={setChoice} />
      {/* Em homologação o banco muda por pacote (a H): o Maestro monta o arquivo com os scripts da tarefa. */}
      {environment === 'hml' ? <DbPackageButtons environment="hml" taskIds={[taskId]} quiet className="mt-5 rounded-md border border-border p-3" /> : null}
    </Modal>
  );
}

/* ------------------------------------------------------- rodar uma pipeline */

function branchChoices(pipeline: Pipeline, tasks: readonly Task[], environments: Record<EnvironmentId, string>): string[] {
  const taskBranches = tasks
    .filter((task) => task.stage !== 'done')
    .flatMap((task) => task.repositories.filter((entry) => entry.repositoryId === pipeline.repositoryId).map((entry) => entry.branch));
  return [...new Set([environments.dev, environments.hml, environments.prod, ...taskBranches])];
}

function RunForm({
  pipeline,
  taskId,
  environment,
}: {
  pipeline: Pipeline;
  taskId?: string;
  environment?: EnvironmentId;
}): ReactNode {
  const { api, snapshot, notify } = useApp();
  const dismiss = useDismiss();
  const repository = snapshot.repositories.find((candidate) => candidate.id === pipeline.repositoryId);
  const environments = repository?.environmentBranches ?? { dev: 'develop', hml: 'homologation', prod: 'main' };
  const branches = branchChoices(pipeline, snapshot.tasks, environments);

  const startingEnvironment = environment ?? 'dev';
  const [branch, setBranch] = useState(environments[startingEnvironment]);
  const [upTo, setUpTo] = useState(
    stageForEnvironment(pipeline, startingEnvironment)?.id ?? pipeline.stages.at(-1)?.id ?? '',
  );

  const reached = environmentReached(pipeline, upTo);
  const skipped = stagesSkipped(pipeline, upTo);
  const lastStage = pipeline.stages.find((stage) => stage.id === upTo);
  // O card da execução: o que a pessoa escolheu, ou o que a branch sugere (null = segue a sugestão).
  const [cardPick, setCardPick] = useState<string | null>(taskId ?? null);
  const suggested = suggestedTaskForRun(snapshot, pipeline, branch);
  const forTask = cardPick ?? suggested ?? '';
  const cardTasks = linkableTasks(snapshot.tasks);
  const r = t.trail.run;

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    await api.runPipeline({ pipelineId: pipeline.id, branch, upToStageId: upTo, ...(forTask ? { taskId: forTask } : {}) });
    notify(t.run.started(pipeline.name));
    dismiss();
  }

  return (
    <form id="run-form" onSubmit={submit} className="flex flex-col gap-5">
      <p className="font-semibold">{pipeline.name}</p>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Field label={t.run.branch} htmlFor="run-branch">
          <Select id="run-branch" data-autofocus value={branch} onChange={(event) => setBranch(event.target.value)} className="font-mono text-caption">
            {branches.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t.run.upTo} htmlFor="run-up-to">
          <Select id="run-up-to" value={upTo} onChange={(event) => setUpTo(event.target.value)}>
            {pipeline.stages.map((stage) => (
              <option key={stage.id} value={stage.id}>
                {stage.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <Field label={r.card} htmlFor="run-card">
        <span className="flex items-center gap-2">
          <SquareKanban aria-hidden className="size-4 shrink-0 text-kind-card" />
          <Select id="run-card" data-testid="run-card" value={forTask} onChange={(event) => setCardPick(event.target.value)} className="min-w-0 flex-1">
            <option value="">{r.noCard}</option>
            {cardTasks.map((task) => (
              <option key={task.id} value={task.id}>
                {taskOption(task)}
              </option>
            ))}
          </Select>
          {cardPick === null && suggested ? (
            <span className="shrink-0 text-caption text-muted-foreground" title={r.suggested}>
              <GitBranch aria-hidden className="inline size-3.5" /> {r.suggested}
            </span>
          ) : null}
        </span>
      </Field>

      <ol className="flex flex-wrap gap-1.5" aria-hidden>
        {pipeline.stages.map((stage) => {
          const out = skipped.some((candidate) => candidate.id === stage.id);
          return (
            <li
              key={stage.id}
              className={cx(
                'rounded-md px-2.5 py-1 text-caption font-medium',
                out ? 'border border-dashed border-border-strong text-muted-foreground' : 'bg-accent text-accent-foreground',
              )}
            >
              {stage.label}
            </li>
          );
        })}
      </ol>

      <div className="flex flex-col gap-2 rounded-md bg-muted px-4 py-3.5" aria-live="polite">
        <p className="text-[1.0625rem] leading-snug">
          {reached
            ? t.run.publishes(pipeline.name, t.environment[reached], branch)
            : t.run.onlyRuns(pipeline.name, lastStage?.label ?? '', branch)}
        </p>
        {skipped.length > 0 ? <p className="text-sm text-muted-foreground">{t.run.skipped(skipped.length)}</p> : null}
        {reached === 'prod' ? (
          <span>
            <Pill tone="danger">{t.run.production}</Pill>
          </span>
        ) : null}
      </div>
    </form>
  );
}

export function RunDialog({
  pipelineId,
  taskId,
  environment,
}: {
  pipelineId: string;
  taskId?: string;
  environment?: EnvironmentId;
}): ReactNode {
  const { snapshot, close } = useApp();
  const pipeline = snapshot.pipelines.find((candidate) => candidate.id === pipelineId);
  if (!pipeline) return null;

  return (
    <Modal
      title={t.run.title}
      kind="pipeline"
      onClose={close}
      footer={
        <>
          <CancelButton />
          <Button variant="primary" type="submit" form="run-form">
            {t.run.confirm}
          </Button>
        </>
      }
    >
      <RunForm pipeline={pipeline} taskId={taskId} environment={environment} />
    </Modal>
  );
}
