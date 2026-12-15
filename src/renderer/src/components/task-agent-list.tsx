import { WhoTakesCard } from '@/components/certainty';
import { ChevronDown, Play, RotateCcw, Square } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import { agentRowState, agentSpent, taskAgentOrder } from '@shared/domain/ai/task-agents';
import type { AgentRowState, FirstReason, TaskAgent } from '@shared/domain/ai/task-agents';
import { flowActive, flowFor, flowsOf, stepsDone } from '@shared/domain/ai/flows';
import { flowInterrupted } from '@shared/domain/ai/resume';
import { agentsCanRead } from '@shared/domain/databases/model';
import { questionOf } from '@shared/domain/databases/analysis';
import { timeAgo } from '@shared/presentation/format/dates';
import { usd } from '@shared/presentation/textos-costs';
import { Button, Panel, PanelHeader, Pill, cx } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { AGENT_ICON, FlowControls, FlowNow, RUN_TONE, stepName } from '@/components/agent-flow';
import { PrevalidationPanel, readableCode } from '@/components/prevalidation';
import { FixWorkView, ReproductionWork, TestPlanWork } from '@/components/task-agents';
import { CloudCheckPanel } from '@/components/cloud-check';
import { DataAnalysisPanel } from '@/components/data-analysis';
import { HelpTip } from '@/components/help';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * A aba Agentes da tarefa numa lista só (ideia 6, 13/12): o fluxo no alto,
 * com o botão "Deixar os agentes fazerem", e embaixo um agente por linha, na
 * ordem do fluxo: nome, em que pé está, quanto gastou e um botão (Rodar,
 * Parar, Retomar ou Ver resultado). O resultado abre ali mesmo, na linha. As
 * regras moram em `domain/ai/task-agents`.
 */

const l = t.agentList;

const STATE_TONE: Record<AgentRowState, Tone> = {
  idle: 'neutral',
  queued: 'neutral',
  running: 'info',
  done: 'ok',
  stale: 'warn',
  failed: 'danger',
  cancelled: 'neutral',
  interrupted: 'warn',
};

const WORKING: ReadonlySet<AgentRowState> = new Set(['running', 'queued']);

/** O que o agente da linha precisa antes de rodar: os de código, ler o código; o analista, um banco liberado. */
const NEEDS_CODE: ReadonlySet<TaskAgent> = new Set(['prevalidator', 'reproducer', 'fixer', 'tester', 'cloudformation']);

/** Os que pedem algo antes (a pilha, a pergunta, o "Pode iniciar"): o botão abre a linha em vez de começar. */
const ASKS_FIRST: ReadonlySet<TaskAgent> = new Set(['fixer', 'cloudformation', 'analyst']);

function agentName(agent: TaskAgent, task: Task): string {
  if (agent === 'analyst') return t.agents.names.analyst;
  return stepName(agent, task.flowRun?.kind ?? 'other');
}

function Body({ agent, task }: { agent: TaskAgent; task: Task }): ReactNode {
  switch (agent) {
    case 'prevalidator':
      return <PrevalidationPanel task={task} bare />;
    case 'reproducer':
      return (
        <div className="flex flex-col gap-3 px-5 pb-5">
          <ReproductionWork task={task} />
        </div>
      );
    case 'fixer':
      return (
        <div className="flex flex-col gap-3 px-5 pb-5">
          <FixWorkView task={task} />
        </div>
      );
    case 'tester':
      return (
        <div className="flex flex-col gap-3 px-5 pb-5">
          <TestPlanWork task={task} />
        </div>
      );
    case 'cloudformation':
      return <CloudCheckPanel task={task} bare />;
    case 'analyst':
      return <DataAnalysisPanel task={task} bare />;
  }
}

/** O que o agente faz agora, numa linha, enquanto trabalha. */
function progressOf(task: Task, agent: TaskAgent): string | undefined {
  switch (agent) {
    case 'prevalidator':
      return task.prevalidation?.progress;
    case 'reproducer':
      return task.reproduction?.progress;
    case 'fixer':
      return task.fix?.review?.status === 'running' ? t.agentWork.review.running : task.fix?.progress;
    case 'tester':
      return task.testPlan?.progress;
    case 'cloudformation':
      return task.cloudCheck?.progress;
    case 'analyst':
      return task.dataAnalysis?.progress;
  }
}

function useRowActions(task: Task): { stop(agent: TaskAgent): Promise<void>; run(agent: TaskAgent): Promise<void> } {
  const { api, snapshot } = useApp();
  return {
    async stop(agent) {
      if (agent === 'prevalidator') return api.cancelPrevalidation(task.id);
      if (agent === 'cloudformation') return api.stopCloudCheck(task.id);
      if (agent === 'analyst') return api.stopDataAnalysis(task.id);
      return api.stopAgentWork(task.id, agent === 'reproducer' ? 'reproduction' : agent === 'tester' ? 'testPlan' : 'fix');
    },
    /** Rodar ou Retomar, com o que tinha sido pedido. Um fluxo interrompido anda de novo a partir do passo em que parou. */
    async run(agent) {
      if (flowInterrupted(task) && task.flowRun!.steps.some((step) => step.agent === agent)) return api.continueAgentFlow(task.id);
      switch (agent) {
        case 'prevalidator':
          return api.prevalidateTask(task.id);
        case 'reproducer':
          return api.validateWithAi(task.id);
        case 'fixer':
          return api.startFix(task.id);
        case 'tester':
          return api.writeTestPlan(task.id);
        case 'cloudformation':
          return api.checkCloudFormation(task.id, task.cloudCheck?.ask ?? {});
        case 'analyst': {
          const asked = task.dataAnalysis;
          const ready = (snapshot.databases ?? []).filter(agentsCanRead);
          return api.analyzeWithDatabase(task.id, asked ? { question: asked.question, databaseIds: asked.databaseIds } : { question: questionOf(task), databaseIds: ready.map((each) => each.id) });
        }
      }
    },
  };
}

function AgentRow({ task, agent, first, open, onToggle, note }: { task: Task; agent: TaskAgent; first?: FirstReason; open: boolean; onToggle: (open: boolean) => void; note?: string }): ReactNode {
  const { snapshot, notify } = useApp();
  const bodyId = useId();
  const { why } = readableCode(task.systemId, snapshot);
  const actions = useRowActions(task);
  const [busy, setBusy] = useState(false);
  const state = agentRowState(task, agent);
  const name = agentName(agent, task);
  const blocked = NEEDS_CODE.has(agent) && Boolean(why) && state === 'idle';
  const shownState = blocked ? l.state.blocked : l.state[state];
  const spent = agentSpent(task, agent);
  const Icon = AGENT_ICON[agent];
  const working = state === 'running' || state === 'queued';
  const progress = state === 'running' ? progressOf(task, agent) : undefined;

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

  // Um botão só, o que resolve agora.
  let action: ReactNode;
  if (working) {
    action = (
      <Button size="sm" variant="ghost" busy={busy} icon={<Square aria-hidden className="size-4" />} aria-label={`${l.stop}: ${name}`} onClick={() => void act(() => actions.stop(agent))}>
        {l.stop}
      </Button>
    );
  } else if (state === 'interrupted') {
    action = (
      <Button size="sm" variant="primary" busy={busy} disabled={Boolean(why) && NEEDS_CODE.has(agent)} icon={<RotateCcw aria-hidden className="size-4" />} aria-label={`${l.resume}: ${name}`} onClick={() => void act(() => actions.run(agent))}>
        {l.resume}
      </Button>
    );
  } else if (state === 'done' || state === 'stale') {
    action = (
      <Button size="sm" aria-expanded={open} aria-controls={bodyId} aria-label={`${open ? l.hide : l.see}: ${name}`} onClick={() => onToggle(!open)}>
        {open ? l.hide : l.see}
      </Button>
    );
  } else if (ASKS_FIRST.has(agent)) {
    // Pede algo antes (a pilha, a pergunta, o "Pode iniciar"): abre a linha.
    action = (
      <Button size="sm" aria-expanded={open} aria-controls={bodyId} aria-label={`${open ? l.hide : l.open}: ${name}`} onClick={() => onToggle(!open)}>
        {open ? l.hide : l.open}
      </Button>
    );
  } else {
    action = (
      <Button size="sm" busy={busy} disabled={blocked} title={blocked ? (why ?? undefined) : undefined} icon={<Play aria-hidden className="size-4" />} aria-label={`${l.run}: ${name}`} onClick={() => void act(() => actions.run(agent))}>
        {l.run}
      </Button>
    );
  }

  return (
    <li data-agent-row={agent} data-state={state} className="flex flex-col">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3">
        <button
          type="button"
          className="flex min-w-[min(100%,14rem)] flex-1 cursor-pointer items-start gap-3 rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => onToggle(!open)}
        >
          <span className={cx('relative mt-0.5 grid size-8 shrink-0 place-items-center rounded-full border-2', state === 'running' ? 'border-kind-agent bg-kind-agent/15 text-kind-agent' : state === 'done' ? 'border-success bg-success-soft text-success' : state === 'interrupted' || state === 'stale' ? 'border-warning bg-warning-soft text-warning' : state === 'failed' ? 'border-destructive bg-destructive/10 text-destructive' : 'border-border bg-card text-muted-foreground')}>
            <Icon aria-hidden className="size-4" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-medium">{name}</span>
              <Pill tone={blocked ? 'neutral' : STATE_TONE[state]}>{shownState}</Pill>
            </span>
            {progress ? (
              <span className="truncate text-caption text-muted-foreground" aria-live="polite">
                {progress}
              </span>
            ) : note ? (
              <span className="text-caption text-muted-foreground">{note}</span>
            ) : first ? (
              <span className="text-caption text-muted-foreground">{l.first[first]}</span>
            ) : null}
          </span>
          <ChevronDown aria-hidden className={cx('mt-1.5 size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
        </button>
        <span className="flex shrink-0 items-center gap-2 max-sm:w-full max-sm:justify-end">
          {spent > 0 ? <span className="text-caption text-muted-foreground tabular-nums">{l.spent(usd(spent / 100))}</span> : null}
          {action}
        </span>
      </div>
      {open ? (
        <div id={bodyId} className="border-t border-dashed border-border bg-muted/20 pt-4" role="region" aria-label={name}>
          <Body agent={agent} task={task} />
        </div>
      ) : (
        <div id={bodyId} hidden />
      )}
    </li>
  );
}

/** O fluxo de agentes no alto da lista: qual fluxo, em que pé está e o botão que faz ele andar. */
function FlowHeader({ task, quiet }: { task: Task; quiet: boolean }): ReactNode {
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

  if (!run) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 pb-3">
        <p className="min-w-[min(100%,16rem)] flex-1 text-sm text-muted-foreground">{t.flows.task.none}</p>
        <Button size="sm" variant={quiet ? 'secondary' : 'primary'} disabled={Boolean(why)} title={why ?? undefined} icon={<Play aria-hidden className="size-4" />} onClick={() => void start()}>
          {t.flows.task.run(flow.name)}
        </Button>
        {/* Com mais de um fluxo, o Copilot diz qual combina com o card (perguntas rápidas). */}
        {flowsOf(snapshot.settings).length > 1 ? <WhoTakesCard task={task} disabledWhy={why} /> : null}
      </div>
    );
  }
  const interrupted = flowInterrupted(task);
  return (
    <div className="flex flex-col gap-2 px-5 pb-3">
      <div className="flex flex-wrap items-center gap-2">
        <Pill tone="neutral">{run.name}</Pill>
        <Pill tone={interrupted ? 'warn' : RUN_TONE[run.status]}>{interrupted ? l.state.interrupted : t.flows.runStatus[run.status]}</Pill>
        <span className="text-caption text-muted-foreground">
          {t.flows.task.step(Math.min(stepsDone(run) + (flowActive(run) ? 1 : 0), run.steps.length), run.steps.length)} · {timeAgo(run.startedAt, now)}
        </span>
      </div>
      {interrupted ? <p className="rounded-md bg-warning-soft px-3.5 py-2.5 text-sm">{t.flows.interrupted}</p> : <FlowNow run={run} task={task} />}
      <span className="flex flex-wrap items-center gap-2">
        <FlowControls run={run} taskId={task.id} />
        {!flowActive(run) && !interrupted ? (
          <Button size="sm" disabled={Boolean(why)} icon={<Play aria-hidden className="size-4" />} onClick={() => void start()}>
            {t.flows.task.runAgain}
          </Button>
        ) : null}
      </span>
    </div>
  );
}

/** A aba Agentes da tarefa: o fluxo e os agentes, numa lista. */
export function TaskAgentList({ task }: { task: Task }): ReactNode {
  const { snapshot, features } = useApp();
  const titleId = useId();
  const databases = (snapshot.databases ?? []).some(agentsCanRead);
  const rows = taskAgentOrder(task, snapshot.settings, { fix: features.fix, databases });
  const states = rows.map(({ agent }) => [agent, agentRowState(task, agent)] as const);
  // Abertas de cara: a pré-validação com resultado (a leitura da tarefa) e quem está trabalhando agora.
  const [opened, setOpened] = useState<ReadonlySet<TaskAgent>>(
    () => new Set(states.filter(([agent, state]) => WORKING.has(state) || (agent === 'prevalidator' && (state === 'done' || state === 'stale'))).map(([agent]) => agent)),
  );
  // Um agente que começa a trabalhar com a tarefa aberta abre a linha dele, para mostrar o trabalho e o resultado.
  const working = states.filter(([, state]) => WORKING.has(state)).map(([agent]) => agent).join(',');
  const seenWorking = useRef(working);
  useEffect(() => {
    const before = new Set(seenWorking.current.split(','));
    const started = working.split(',').filter((agent) => agent && !before.has(agent)) as TaskAgent[];
    seenWorking.current = working;
    if (started.length > 0) setOpened((current) => new Set([...current, ...started]));
  }, [working]);
  const notes = new Map<string, string>((task.flowRun?.steps ?? []).flatMap((step) => (step.note && step.status !== 'running' ? [[step.agent, step.note] as const] : [])));
  return (
    <Panel aria-labelledby={titleId} className="gap-0 pb-0">
      <PanelHeader id={titleId} title={l.title} action={<HelpTip topic="taskAgents" />} />
      {/* Um botão principal só: com algo parado, ele é o Retomar da linha; senão, o do fluxo. */}
      <FlowHeader task={task} quiet={states.some(([, state]) => state === 'interrupted')} />
      <ol className="divide-y divide-border border-t border-border" aria-label={l.title}>
        {rows.map(({ agent, first }) => (
          <AgentRow
            key={agent}
            task={task}
            agent={agent}
            {...(first ? { first } : {})}
            {...(notes.get(agent) ? { note: notes.get(agent)! } : {})}
            open={opened.has(agent)}
            onToggle={(open) =>
              setOpened((current) => {
                const next = new Set(current);
                if (open) next.add(agent);
                else next.delete(agent);
                return next;
              })
            }
          />
        ))}
      </ol>
    </Panel>
  );
}
