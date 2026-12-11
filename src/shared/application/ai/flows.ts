import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { FlowAgentId, FlowRun, FlowRunStep, Task } from '../../domain/model';
import { alreadyDone, flowActive, flowFor, flowsOf, newFlowRun, outcomeOf, resumeRun, withStep, workRunning } from '../../domain/ai/flows';
import { changeTask } from '../../domain/connections/connected-state';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';

/**
 * "Deixar os agentes fazerem": roda o fluxo de agentes de uma tarefa, um
 * agente depois do outro. Cada passo usa o mesmo trabalho dos botões da tarefa
 * (pré-validar, "Validar com IA", "Pode iniciar", o roteiro de teste), então o
 * que um agente deixa fica na tarefa como se a pessoa tivesse clicado.
 *
 * O fluxo para e espera a pessoa num passo marcado "esperar meu ok", quando um
 * agente acha algo que pede olhar (o bug não aconteceu, a revisão achou
 * problema) e quando um passo não termina. Nada aqui aprova, junta ou sobe: o
 * pull request abre como rascunho.
 */

export interface FlowsHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  /** Começa o trabalho de cada agente; resolve quando ele termina, de qualquer jeito que termine. */
  begin: Record<Exclude<FlowAgentId, 'code-reviewer'>, (taskId: string, run: FlowRun) => { done: Promise<void> }>;
  /** Para o trabalho de um agente que está rodando na tarefa. */
  stop(taskId: string, agent: FlowAgentId): Promise<void>;
  /** Espera um pouco antes de olhar de novo um trabalho que já rodava quando o passo chegou. */
  wait?: (ms: number) => Promise<void>;
}

export type FlowActions = Pick<MaestroApi, 'runAgentFlow' | 'stopAgentFlow' | 'continueAgentFlow'> & {
  /** Resolve quando nenhum fluxo está andando (para os testes). */
  idle(): Promise<void>;
};

const POLL_MS = 1000;
/** Um trabalho que já rodava: no máximo isto de espera antes de desistir dele (o maior teto de um agente). */
const MAX_POLLS = 25 * 60;

export function flowActions(host: FlowsHost): FlowActions {
  const { read, write } = host;
  const working = new Set<Promise<void>>();
  const wait = host.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = (): string => host.context().now;
  const taskOf = (taskId: string): Task | undefined => read().tasks.find((candidate) => candidate.id === taskId);

  /** Muda o fluxo da tarefa, se ele ainda for este. */
  function changeRun(taskId: string, runId: string, change: (run: FlowRun, task: Task) => Task): void {
    write(changeTask(read(), taskId, (task) => (task.flowRun?.runId === runId ? change(task.flowRun, task) : task)));
  }

  function setStep(taskId: string, runId: string, index: number, change: (step: FlowRunStep) => FlowRunStep, runPatch: Partial<FlowRun> = {}): void {
    changeRun(taskId, runId, (run, task) => ({ ...task, flowRun: { ...withStep(run, index, change), ...runPatch } }));
  }

  function history(taskId: string, text: string): void {
    write(changeTask(read(), taskId, (task) => ({ ...task, history: [{ at: now(), text }, ...task.history] })));
  }

  /** Espera um trabalho que já estava rodando (pelo botão ou sozinho) terminar. */
  async function untilFree(taskId: string, agent: FlowAgentId): Promise<void> {
    for (let poll = 0; poll < MAX_POLLS; poll += 1) {
      const task = taskOf(taskId);
      if (!task || !workRunning(task, agent)) return;
      await wait(POLL_MS);
    }
  }

  /** Anda o fluxo até ele terminar, parar ou esperar a pessoa. */
  async function drive(taskId: string, runId: string): Promise<void> {
    for (;;) {
      const task = taskOf(taskId);
      const run = task?.flowRun;
      if (!task || !run || run.runId !== runId || run.status !== 'running') return;
      const index = run.steps.findIndex((each) => each.status === 'pending');
      if (index < 0) {
        changeRun(taskId, runId, (current, latest) => ({ ...latest, flowRun: { ...current, status: 'done', finishedAt: now() } }));
        history(taskId, t.flows.history.finished(run.name));
        return;
      }
      const step = run.steps[index]!;
      if (step.waitForMe && !step.approved) {
        setStep(taskId, runId, index, (each) => ({ ...each, status: 'waiting', note: t.flows.waitForMeNote }), { status: 'waiting', note: t.flows.waitForMeNote });
        return;
      }

      const agent = step.agent;
      let reused = false;
      setStep(taskId, runId, index, (each) => ({ ...each, status: 'running', startedAt: now() }));
      if (agent === 'code-reviewer') {
        // A revisão vem junto com a correção ("Pode iniciar" revisa o pull request que abriu): aqui ela é lida, ou esperada.
        await untilFree(taskId, agent);
      } else if (workRunning(task, agent)) {
        await untilFree(taskId, agent);
      } else if (alreadyDone(task, agent)) {
        reused = true;
      } else {
        let started: { done: Promise<void> };
        try {
          started = host.begin[agent](taskId, run);
        } catch (error) {
          const note = error instanceof Error && error.message ? error.message : t.flows.outcome.notRead;
          setStep(taskId, runId, index, (each) => ({ ...each, status: 'failed', finishedAt: now(), note }), { status: 'failed', note });
          return;
        }
        await started.done.catch(() => undefined);
      }

      const latest = taskOf(taskId);
      if (!latest?.flowRun || latest.flowRun.runId !== runId || latest.flowRun.status !== 'running') return;
      const outcome = outcomeOf(latest, agent, t.flows.outcome);
      const finishedAt = now();
      const status = outcome.kind === 'ok' || outcome.kind === 'hold' ? 'done' : outcome.kind;
      const runPatch: Partial<FlowRun> = outcome.kind === 'hold' ? { status: 'waiting', note: outcome.note } : outcome.kind === 'failed' ? { status: 'failed', note: outcome.note } : {};
      setStep(taskId, runId, index, (each) => ({ ...each, status, finishedAt, note: reused ? t.flows.reused : outcome.note, ...(reused ? { reused: true } : {}) }), runPatch);
      if (outcome.kind === 'hold' || outcome.kind === 'failed') return;
    }
  }

  function track(work: Promise<void>): void {
    const tracked = work.catch(() => undefined);
    working.add(tracked);
    void tracked.finally(() => working.delete(tracked));
  }

  return {
    async runAgentFlow(taskId, flowId) {
      const task = taskOf(taskId);
      if (!task) throw new Error(`Unknown task "${taskId}".`);
      if (flowActive(task.flowRun)) return;
      const snapshot = read();
      const flow = (flowId ? flowsOf(snapshot.settings).find((each) => each.id === flowId) : undefined) ?? flowFor(snapshot.settings, task);
      const runId = host.context().newId('fl');
      write(changeTask(read(), taskId, (current) => ({ ...current, flowRun: newFlowRun(flow, runId, now()) })));
      history(taskId, t.flows.history.started(flow.name));
      track(drive(taskId, runId));
    },

    async stopAgentFlow(taskId) {
      const run = taskOf(taskId)?.flowRun;
      if (!flowActive(run)) return;
      const index = run.steps.findIndex((each) => each.status === 'running' || each.status === 'waiting');
      const busy = index >= 0 ? run.steps[index] : undefined;
      changeRun(taskId, run.runId, (current, task) => ({
        ...task,
        flowRun: {
          ...(index >= 0 ? withStep(current, index, (each) => ({ ...each, status: 'skipped', finishedAt: now(), note: t.flows.stoppedByYou })) : current),
          status: 'stopped',
          finishedAt: now(),
          note: t.flows.stoppedByYou,
        },
      }));
      history(taskId, t.flows.history.stopped(run.name));
      if (busy?.status === 'running') await host.stop(taskId, busy.agent).catch(() => undefined);
    },

    async continueAgentFlow(taskId) {
      const run = taskOf(taskId)?.flowRun;
      if (!run || (run.status !== 'waiting' && run.status !== 'failed')) return;
      changeRun(taskId, run.runId, (current, task) => ({ ...task, flowRun: resumeRun(current) }));
      track(drive(taskId, run.runId));
    },

    async idle() {
      while (working.size > 0) await Promise.allSettled([...working]);
    },
  };
}
