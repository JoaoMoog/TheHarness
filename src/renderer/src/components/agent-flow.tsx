import { BookSearch, Check, ClipboardCheck, CloudCog, Database, FileSearch, FlaskConical, Hand, ListChecks, PenLine, Play, ScanSearch, ShieldCheck, Square, Workflow, Wrench, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { AgentFlow, AgentId, FlowAgentId, FlowRun, FlowStepStatus, Task, WorkKind } from '@shared/domain/model';
import { currentStep, flowActive, flowFor, progressOf, stepsDone, workRunning } from '@shared/domain/ai/flows';
import { timeAgo } from '@shared/presentation/format/dates';
import { Button, Panel, PanelHeader, Pill, cx } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { readableCode } from '@/components/prevalidation';
import { useApp } from '@/lib/app';
import { SolveButton, SolveWaitingLine } from '@/components/agent-solve';
import { t } from '@/textos';

/**
 * O fluxo de agentes desenhado: cada agente é um círculo com o ícone dele, na
 * ordem em que trabalham, ligados por uma linha. O que está trabalhando pulsa
 * e a linha até ele "anda"; o que terminou ganha um visto; o que espera você
 * fica âmbar. O mesmo desenho aparece na pergunta do "Fazer agora", na tarefa
 * e na tela Agentes.
 */

export const AGENT_ICON: Record<AgentId, LucideIcon> = {
  organizer: ListChecks,
  prevalidator: FileSearch,
  reproducer: FlaskConical,
  fixer: Wrench,
  tester: ClipboardCheck,
  analyst: Database,
  cloudformation: CloudCog,
  'code-reviewer': ScanSearch,
  'release-reviewer': ShieldCheck,
  'pipeline-explainer': Workflow,
  writer: PenLine,
  helper: BookSearch,
};

export const STEP_TONE: Record<FlowStepStatus, Tone> = {
  pending: 'neutral',
  running: 'info',
  waiting: 'warn',
  done: 'ok',
  skipped: 'neutral',
  failed: 'danger',
};

export const RUN_TONE: Record<FlowRun['status'], Tone> = { running: 'info', waiting: 'warn', done: 'ok', stopped: 'neutral', failed: 'danger' };

/** O nome do agente num passo: num fluxo de feature, o Corretor é o Desenvolvedor. */
export const stepName = (agent: FlowAgentId, kind: WorkKind): string => t.flows.stepName(agent, kind, t.agents.names);

/**
 * O estado de um passo como a pessoa deve ver agora: a revisão do pull request
 * acontece dentro do trabalho do Corretor, então ela aparece "trabalhando"
 * assim que começa, mesmo antes de o passo dela chegar.
 */
export function shownStatus(run: FlowRun, index: number, task: Task | undefined): FlowStepStatus {
  const step = run.steps[index]!;
  if (task && step.status === 'pending' && step.agent === 'code-reviewer' && run.status === 'running' && workRunning(task, 'code-reviewer')) return 'running';
  return step.status;
}

interface TrackStep {
  agent: FlowAgentId;
  status: FlowStepStatus;
  waitForMe?: boolean;
}

/** Os passos de um fluxo que ainda não rodou: todos na fila. */
export const stepsOfFlow = (flow: AgentFlow): TrackStep[] => flow.steps.map((each) => ({ agent: each.agent, status: 'pending', ...(each.waitForMe ? { waitForMe: true } : {}) }));

/** Os passos de um fluxo rodando, com o estado que a pessoa deve ver agora. */
export const stepsOfRun = (run: FlowRun, task?: Task): TrackStep[] => run.steps.map((each, index) => ({ agent: each.agent, status: shownStatus(run, index, task), ...(each.waitForMe ? { waitForMe: true } : {}) }));

function Node({ step, kind, size }: { step: TrackStep; kind: WorkKind; size: 'sm' | 'md' }): ReactNode {
  const Icon = AGENT_ICON[step.agent];
  const big = size === 'md';
  const ring = {
    pending: 'border-border bg-card text-muted-foreground',
    running: 'border-kind-agent bg-kind-agent/15 text-kind-agent',
    waiting: 'border-warning bg-warning-soft text-warning',
    done: 'border-success bg-success-soft text-success',
    skipped: 'border-dashed border-border bg-muted text-muted-foreground',
    failed: 'border-destructive bg-destructive/10 text-destructive',
  }[step.status];
  const Badge = step.status === 'done' ? Check : step.status === 'failed' ? X : step.status === 'waiting' ? Hand : step.status === 'skipped' ? Square : null;
  return (
    <span className="relative grid shrink-0 place-items-center">
      {step.status === 'running' ? <span aria-hidden className={cx('absolute rounded-full bg-kind-agent/30 motion-safe:animate-ping', big ? 'size-11' : 'size-8')} /> : null}
      <span className={cx('relative grid place-items-center rounded-full border-2', big ? 'size-11' : 'size-8', ring)}>
        <Icon aria-hidden className={big ? 'size-5' : 'size-4'} />
        {Badge ? (
          <span className={cx('absolute -right-1 -bottom-1 grid place-items-center rounded-full border-2 border-card', big ? 'size-5' : 'size-4', ring)}>
            <Badge aria-hidden className={big ? 'size-3' : 'size-2.5'} />
          </span>
        ) : null}
      </span>
      <span className="sr-only">
        {stepName(step.agent, kind)}: {t.flows.status[step.status]}
      </span>
    </span>
  );
}

/** A linha entre dois agentes: cheia depois de um que terminou, andando até o que está trabalhando. */
function Link({ from, to }: { from: FlowStepStatus; to: FlowStepStatus }): ReactNode {
  const finished = from === 'done' || from === 'skipped';
  return (
    <span aria-hidden className="relative mx-1 h-0.5 min-w-4 flex-1 self-center overflow-hidden rounded-full bg-border">
      {finished && to === 'running' ? <span className="flow-running-line absolute inset-0" /> : finished ? <span className="absolute inset-0 bg-success" /> : null}
    </span>
  );
}

/**
 * O fluxo numa linha. `labels` escreve o nome e o estado embaixo de cada
 * agente (na tarefa e na tela Agentes); sem ele, só os círculos (nas listas).
 */
export function FlowTrack({
  steps,
  kind,
  size = 'md',
  labels = true,
  describe = false,
}: {
  steps: readonly TrackStep[];
  kind: WorkKind;
  size?: 'sm' | 'md';
  labels?: boolean;
  /** Um fluxo que ainda não rodou: embaixo de cada agente, o que ele faz em vez do estado. */
  describe?: boolean;
}): ReactNode {
  return (
    <ol className="flex w-full min-w-0 items-start" aria-label={t.flows.task.title}>
      {steps.map((step, index) => (
        <li key={index} className={cx('flex min-w-0 items-start', index < steps.length - 1 ? 'flex-1' : 'shrink-0')} data-agent={step.agent} data-status={step.status}>
          <span className="flex min-w-0 flex-col items-center gap-1.5 text-center">
            <Node step={step} kind={kind} size={size} />
            {labels ? (
              <span className="flex max-w-[7.5rem] flex-col items-center leading-tight">
                <span className="text-caption font-medium">{stepName(step.agent, kind)}</span>
                {describe ? (
                  <>
                    <span className="text-caption text-muted-foreground">{t.flows.stepDoes[step.agent]}</span>
                    {step.waitForMe ? (
                      <span className="mt-0.5 inline-flex items-center gap-1 text-caption whitespace-nowrap text-warning">
                        <Hand aria-hidden className="size-3 shrink-0" />
                        {t.flows.editor.waitShort}
                      </span>
                    ) : null}
                  </>
                ) : (
                  <span className={cx('text-caption', step.status === 'running' ? 'text-kind-agent' : step.status === 'waiting' ? 'text-warning' : 'text-muted-foreground')}>
                    {step.waitForMe && step.status === 'pending' ? t.flows.editor.waitForMe : t.flows.status[step.status]}
                  </span>
                )}
              </span>
            ) : null}
          </span>
          {index < steps.length - 1 ? (
            <span className={cx('flex min-w-0 flex-1', size === 'md' ? 'pt-[1.3rem]' : 'pt-[0.9rem]')}>
              <Link from={step.status} to={steps[index + 1]!.status} />
            </span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

/** O que o agente da vez está fazendo agora, ou por que o fluxo parou. */
export function FlowNow({ run, task }: { run: FlowRun; task: Task }): ReactNode {
  const index = currentStep(run);
  const step = index >= 0 ? run.steps[index] : undefined;
  if (run.status === 'running' && step) {
    const said = progressOf(task, step.agent) ?? t.agentWork.starting;
    const reviewing = step.agent === 'fixer' && workRunning(task, 'code-reviewer');
    return (
      <p className="flex min-w-0 items-center gap-2 text-sm" aria-live="polite">
        <span aria-hidden className="relative flex size-2.5 shrink-0">
          <span className="absolute inline-flex size-full rounded-full bg-kind-agent opacity-60 motion-safe:animate-ping" />
          <span className="relative inline-flex size-2.5 rounded-full bg-kind-agent" />
        </span>
        <span className="font-medium">{stepName(reviewing ? 'code-reviewer' : step.agent, run.kind)}:</span>
        <span className="min-w-0 truncate text-muted-foreground">{reviewing ? t.agentWork.review.running : said}</span>
      </p>
    );
  }
  if (run.note && run.status !== 'done') return <p className="rounded-md bg-warning-soft px-3.5 py-2.5 text-sm">{run.note}</p>;
  return null;
}

/** "Pode seguir", "Tentar de novo" e "Parar fluxo", conforme o estado. */
export function FlowControls({ run, taskId }: { run: FlowRun; taskId: string }): ReactNode {
  const { api, notify } = useApp();
  const [busy, setBusy] = useState(false);
  async function act(work: () => Promise<void>): Promise<void> {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="flex flex-wrap gap-2">
      {run.status === 'waiting' || run.status === 'failed' ? (
        <Button size="sm" variant="primary" busy={busy} icon={<Play aria-hidden className="size-4" />} onClick={() => void act(() => api.continueAgentFlow(taskId))}>
          {run.interruptedAt && run.status === 'failed' ? t.agentList.resume : run.status === 'failed' ? t.flows.task.retry : t.flows.task.resume}
        </Button>
      ) : null}
      {flowActive(run) ? (
        <Button size="sm" variant="ghost" disabled={busy} icon={<Square aria-hidden className="size-4" />} onClick={() => void act(() => api.stopAgentFlow(taskId))}>
          {t.flows.task.stop}
        </Button>
      ) : null}
    </span>
  );
}

/** O fluxo de agentes na tela da tarefa: o desenho, o que cada agente deixou e os botões. */
export function TaskFlowPanel({ task }: { task: Task }): ReactNode {
  const { api, snapshot, now, notify } = useApp();
  const run = task.flowRun;
  const flow = flowFor(snapshot.settings, task);
  const { why } = readableCode(task.systemId, snapshot);

  async function start(): Promise<void> {
    try {
      await api.runAgentFlow(task.id, flow.id);
      notify(t.flows.ask.started(flow.name));
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    }
  }

  return (
    <Panel aria-labelledby="task-flow-title">
      <PanelHeader
        id="task-flow-title"
        title={t.flows.task.title}
        action={
          run ? (
            <span className="flex flex-wrap items-center gap-2">
              <Pill tone="neutral">{run.name}</Pill>
              <Pill tone={RUN_TONE[run.status]}>{t.flows.runStatus[run.status]}</Pill>
            </span>
          ) : (
            <Pill tone="neutral">{t.flows.kind[flow.kind]}</Pill>
          )
        }
      />
      <div className="flex flex-col gap-4 px-5 pb-5">
        {run ? (
          <>
            <div className="overflow-x-auto pb-1">
              <div className="min-w-[30rem]">
                <FlowTrack steps={stepsOfRun(run, task)} kind={run.kind} />
              </div>
            </div>
            <FlowNow run={run} task={task} />
            <ul className="flex flex-col gap-1.5 text-sm">
              {run.steps.map((step, index) =>
                step.note && step.status !== 'running' ? (
                  <li key={index} className="flex flex-wrap gap-x-2">
                    <span className="font-medium">{stepName(step.agent, run.kind)}:</span>
                    <span className="min-w-0 flex-1 text-muted-foreground">{step.note}</span>
                    {step.finishedAt ? <span className="text-caption text-muted-foreground">{timeAgo(step.finishedAt, now)}</span> : null}
                  </li>
                ) : null,
              )}
            </ul>
            <span className="flex flex-wrap items-center gap-2">
              <FlowControls run={run} taskId={task.id} />
              {!flowActive(run) ? (
                <Button size="sm" disabled={Boolean(why)} icon={<Play aria-hidden className="size-4" />} onClick={() => void start()}>
                  {t.flows.task.runAgain}
                </Button>
              ) : null}
              <span className="text-caption text-muted-foreground">
                {t.flows.task.step(Math.min(stepsDone(run) + (flowActive(run) ? 1 : 0), run.steps.length), run.steps.length)} · {timeAgo(run.startedAt, now)}
              </span>
            </span>
          </>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">{t.flows.task.none}</p>
            <div className="overflow-x-auto pb-1">
              <div className="min-w-[24rem]">
                <FlowTrack steps={stepsOfFlow(flow)} kind={flow.kind} size="sm" describe />
              </div>
            </div>
            {why ? <p className="text-sm text-muted-foreground">{why}</p> : null}
            <SolveWaitingLine task={task} />
            {task.solve?.status === 'waiting' ? null : (
              <p className="flex flex-wrap items-center gap-2">
                {why ? null : <SolveButton task={task} variant="primary" />}
                <span className="text-caption text-muted-foreground">{t.resolver.hint}</span>
              </p>
            )}
          </>
        )}
      </div>
    </Panel>
  );
}
