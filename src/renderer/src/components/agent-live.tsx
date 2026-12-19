import { ArrowUpRight, Code2 } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { liveSessions } from '@shared/domain/vscode/agents';
import type { VsCodeAgentState, VsCodeSession } from '@shared/domain/vscode/agents';
import type { FlowAgentId, Task } from '@shared/domain/model';
import { FLOW_AGENTS, currentStep, flowActive, progressOf, stepsDone, workRunning } from '@shared/domain/ai/flows';
import { timeAgo } from '@shared/presentation/format/dates';
import { taskRoute } from '@shared/contracts/routes';
import { Button, Panel, PanelHeader, Pill, cx } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { FlowControls, FlowNow, FlowTrack, RUN_TONE, stepsOfRun } from '@/components/agent-flow';
import { Mascot } from '@/components/mascot';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';

/**
 * "Trabalhando agora": a equipe de agentes e quem está em qual tarefa. Cada
 * agente aparece como um crachá (livre, ou pulsando na tarefa em que está), e
 * cada fluxo rodando aparece com o desenho dele, o passo da vez e o que o
 * agente está lendo naquele momento. Tudo vem do retrato, então atualiza sozinho.
 */

const cardOf = (task: Task): string => (task.cardId ? `#${task.cardId}` : task.title);

/** As tarefas em que um agente está trabalhando agora. */
function busyWith(tasks: readonly Task[], agent: FlowAgentId): Task[] {
  return tasks.filter((task) => workRunning(task, agent));
}

function Badge({ agent, tasks }: { agent: FlowAgentId; tasks: readonly Task[] }): ReactNode {
  const on = busyWith(tasks, agent);
  const busy = on.length > 0;
  // Parado, o mascote é pequeno e cinza, numa fileira (0.128.0): o cartão grande fica para quem trabalha.
  if (!busy)
    return (
      <li
        className="flex min-w-0 items-center gap-1.5 rounded-full border border-border bg-card py-0.5 pr-2.5 pl-0.5 opacity-75 grayscale"
        data-agent={agent}
        title={`${t.mascots.names[agent]} · ${t.agents.names[agent]} · ${t.flows.live.idle}`}
      >
        <Mascot id={agent} mood="idle" size="sm" />
        <span className="truncate text-caption font-medium">{t.mascots.names[agent]}</span>
        <span className="sr-only">
          {t.agents.names[agent]} · {t.flows.live.idle}
        </span>
      </li>
    );
  return (
    <li
      className={cx('flex min-w-0 items-center gap-3 rounded-lg border p-3 transition-colors', busy ? 'border-kind-agent/50 bg-kind-agent/10' : 'border-border bg-card')}
      data-agent={agent}
      data-busy={busy || undefined}
    >
      <Mascot id={agent} mood={busy ? 'working' : 'idle'} size="md" />
      <span className="flex min-w-0 flex-col">
        <span className="truncate font-semibold">{t.mascots.names[agent]}</span>
        <span className="truncate text-caption text-muted-foreground">{t.agents.names[agent]}</span>
        {busy ? (
          <a href={hrefFor(taskRoute(on[0]!))} className="truncate text-caption text-kind-agent hover:underline">
            {t.flows.live.onTask(on.map(cardOf).join(', '))}
          </a>
        ) : (
          <span className="flex items-center gap-1.5 text-caption text-muted-foreground">
            <span aria-hidden className="size-1.5 rounded-full bg-muted-foreground/50" />
            {t.flows.live.idle}
          </span>
        )}
      </span>
    </li>
  );
}

/** Um fluxo rodando numa tarefa: o desenho, o agente da vez e os botões. */
function FlowCard({ task }: { task: Task }): ReactNode {
  const { now } = useApp();
  const run = task.flowRun!;
  const index = currentStep(run);
  return (
    <li className="flex flex-col gap-4 rounded-lg border border-border bg-card p-4" data-task={task.id}>
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <span className="flex min-w-0 flex-col gap-0.5">
          <a href={hrefFor(taskRoute(task))} className="inline-flex min-w-0 items-center gap-1 font-semibold hover:underline">
            {task.cardId ? <span className="text-muted-foreground">#{task.cardId}</span> : null}
            <span className="truncate">{task.title}</span>
            <ArrowUpRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          </a>
          <span className="text-caption text-muted-foreground">
            {run.name} · {t.flows.task.step(Math.max(index, stepsDone(run)) + 1, run.steps.length)} · {timeAgo(run.startedAt, now)}
          </span>
        </span>
        <Pill tone={RUN_TONE[run.status]}>{t.flows.runStatus[run.status]}</Pill>
      </header>
      <div className="overflow-x-auto pb-1">
        <div className="min-w-[30rem]">
          <FlowTrack steps={stepsOfRun(run, task)} kind={run.kind} />
        </div>
      </div>
      <FlowNow run={run} task={task} />
      <FlowControls run={run} taskId={task.id} />
    </li>
  );
}

/** Um agente trabalhando sem fluxo: pelo botão da tarefa, ou sozinho (o Automático, um agente automático). */
function AloneLine({ task, agent }: { task: Task; agent: FlowAgentId }): ReactNode {
  return (
    <li className="flex min-w-0 items-center gap-3 px-1 py-1.5 text-sm">
      <Mascot id={agent} mood="working" size="sm" />
      <span className="font-medium">
        {t.mascots.names[agent]} <span className="font-normal text-muted-foreground">· {t.agents.names[agent]}</span>
      </span>
      <a href={hrefFor(taskRoute(task))} className="min-w-0 truncate text-primary hover:underline">
        {cardOf(task)} {task.cardId ? task.title : ''}
      </a>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">{progressOf(task, agent) ?? t.agentWork.starting}</span>
    </li>
  );
}

const VSCODE_TONE: Record<VsCodeAgentState, Tone> = { working: 'info', waiting: 'warn', idle: 'neutral', error: 'danger' };

/** Um agente aberto no VS Code (Agent Host Protocol): quem é, em que card, e o que espera da pessoa. */
function VsCodeLine({ session }: { session: VsCodeSession }): ReactNode {
  const { api, snapshot, notify } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const v = t.dezembro.vscode;
  const task = session.taskId ? snapshot.tasks.find((each) => each.id === session.taskId) : undefined;
  const label = session.state === 'waiting' ? v.waiting : session.state === 'working' ? v.working : session.state === 'error' ? v.failed : v.idle;
  function answer(id: string, approve: boolean): void {
    setBusy(`${id}:${approve}`);
    void api
      .answerVsCodeAgent(id, approve)
      .then((result) => notify(result === 'gone' ? v.gone : approve ? v.approved : v.refused))
      .catch(() => notify(t.control.approvals.failed))
      .finally(() => setBusy(null));
  }
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3" data-vscode-session={session.uri}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="inline-flex items-center gap-1.5 rounded-md bg-muted px-1.5 py-0.5 text-caption font-medium text-muted-foreground">
          <Code2 aria-hidden className="size-3.5" />
          {v.tag}
        </span>
        <span className="font-medium">{session.agent}</span>
        {task ? (
          <a href={hrefFor(taskRoute(task))} className="min-w-0 truncate text-primary hover:underline">
            {cardOf(task)} {task.cardId ? task.title : ''}
          </a>
        ) : (
          <span className="min-w-0 truncate text-muted-foreground">{session.title}</span>
        )}
        <span className="ml-auto">
          <Pill tone={VSCODE_TONE[session.state]}>{label}</Pill>
        </span>
      </div>
      {session.activity ? <p className="truncate text-caption text-muted-foreground">{session.activity}</p> : null}
      {session.pending.map((pending) => (
        <div key={pending.id} className="flex flex-wrap items-center gap-2 rounded-md bg-warning-soft px-3 py-2">
          <span className="min-w-0 flex-1 text-sm">{v.wants(pending.title)}</span>
          <Button size="sm" variant="primary" busy={busy === `${pending.id}:true`} onClick={() => answer(pending.id, true)} aria-label={`${v.approve}: ${pending.title}`}>
            {v.approve}
          </Button>
          <Button size="sm" busy={busy === `${pending.id}:false`} onClick={() => answer(pending.id, false)} aria-label={`${v.refuse}: ${pending.title}`}>
            {v.refuse}
          </Button>
        </div>
      ))}
    </li>
  );
}

/** Os agentes do VS Code, quando o host deste computador está ligado. */
function VsCodeAgents(): ReactNode {
  const { snapshot } = useApp();
  const reading = snapshot.vscodeAgents;
  if (!reading) return null;
  const v = t.dezembro.vscode;
  if (reading.status !== 'connected') {
    return <p className="rounded-md border border-dashed border-border px-4 py-3 text-sm text-muted-foreground">{reading.status === 'bad-version' ? v.badVersion : v.unreachable}</p>;
  }
  const sessions = liveSessions(reading);
  if (sessions.length === 0) return null;
  return (
    <div className="flex flex-col gap-2" data-vscode-agents>
      <h3 className="text-caption text-muted-foreground">{v.connection}</h3>
      <ul className="grid gap-2 lg:grid-cols-2">
        {sessions.map((session) => (
          <VsCodeLine key={session.uri} session={session} />
        ))}
      </ul>
    </div>
  );
}

export function LiveAgentsPanel(): ReactNode {
  const { snapshot } = useApp();
  const tasks = snapshot.tasks;
  const flowing = tasks.filter((task) => flowActive(task.flowRun));
  const alone = tasks.filter((task) => !flowActive(task.flowRun)).flatMap((task) => FLOW_AGENTS.filter((agent) => workRunning(task, agent)).map((agent) => ({ task, agent })));
  const busyAgents = FLOW_AGENTS.filter((agent) => busyWith(tasks, agent).length > 0);
  const idleAgents = FLOW_AGENTS.filter((agent) => busyWith(tasks, agent).length === 0);
  return (
    <Panel aria-labelledby="agents-live-title">
      <PanelHeader id="agents-live-title" title={t.flows.live.title} action={flowing.length > 0 ? <Pill tone="info">{t.flows.live.flows(flowing.length)}</Pill> : null} />
      <div className="flex flex-col gap-4 px-5 pb-5">
        {busyAgents.length > 0 ? (
          <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4" aria-label={t.flows.live.team}>
            {busyAgents.map((agent) => (
              <Badge key={agent} agent={agent} tasks={tasks} />
            ))}
          </ul>
        ) : null}
        {idleAgents.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5" aria-label={`${t.flows.live.team} · ${t.flows.live.idle}`}>
            {idleAgents.map((agent) => (
              <Badge key={agent} agent={agent} tasks={tasks} />
            ))}
          </ul>
        ) : null}
        {flowing.length > 0 ? (
          <ul className="flex flex-col gap-3">
            {flowing.map((task) => (
              <FlowCard key={task.id} task={task} />
            ))}
          </ul>
        ) : null}
        {alone.length > 0 ? (
          <div className="flex flex-col gap-1">
            <h3 className="text-caption text-muted-foreground">{t.flows.live.alone}</h3>
            <ul>
              {alone.map(({ task, agent }) => (
                <AloneLine key={`${task.id}-${agent}`} task={task} agent={agent} />
              ))}
            </ul>
          </div>
        ) : null}
        <VsCodeAgents />
        {flowing.length === 0 && alone.length === 0 && liveSessions(snapshot.vscodeAgents).length === 0 ? <p className="text-sm text-muted-foreground">{t.flows.live.nobody}</p> : null}
      </div>
    </Panel>
  );
}
