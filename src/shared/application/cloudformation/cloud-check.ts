import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { PrevalidationProblem, Task } from '../../domain/model';
import type { CloudAsk, CloudCheck, CloudEvidence } from '../../domain/cloudformation/model';
import { aiTarget, modelFor } from '../../domain/ai/ai-provider';
import { guideText } from '../../domain/ai/agent-guides';
import { withTaskSpend } from '../../domain/tasks/cost';
import { changeTask } from '../../domain/connections/connected-state';
import { variableValue } from '../../domain/connections/variables';
import { noteLabel, pickNotes, systemSummary } from '../../domain/brain/brain-search';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import { aiOf } from '../ai/ai';
import { ConnectError, NotAvailableError, PrevalidationError, isAbort } from '../ports';
import type { PriorReading, Services } from '../ports';

/**
 * "Conferir CloudFormation", do lado do motor: começa o especialista numa
 * tarefa, mostra em que pé ele está, junta o que as ferramentas da AWS viram
 * (`recordCloudEvidence`) e guarda a resposta. Quem fala com a AWS são as
 * ferramentas do app de computador; aqui só chega o que elas anotaram.
 */

export interface CloudCheckHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  timeoutMs?: number;
  progressEveryMs?: number;
}

export type CloudCheckActions = Pick<MaestroApi, 'checkCloudFormation' | 'stopCloudCheck'> & {
  /** O que uma ferramenta da AWS viu, enquanto a conferência roda. */
  recordCloudEvidence(taskId: string, entry: CloudEvidence): void;
  /** Começa a conferência e devolve quando termina (para os testes e os fluxos). */
  beginCloudCheck(taskId: string, ask?: CloudAsk): { done: Promise<void> };
  dispose(): void;
};

const CHECK_TIMEOUT_MS = 15 * 60_000;
const PROGRESS_EVERY_MS = 700;
const DEFAULT_CREDITS = 50;
/** Quantas anotações das ferramentas cabem numa conferência. */
const MAX_EVIDENCE = 40;

const STACK = /^[A-Za-z][-A-Za-z0-9]{0,127}$/;
const REGION = /^[a-z]{2}(-[a-z]+)+-\d$/;

/** O que a pessoa pediu, limpo: pilha e região só quando têm o formato da AWS. */
export function cleanAsk(ask: CloudAsk | undefined): CloudAsk {
  const stack = ask?.stack?.trim();
  const region = ask?.region?.trim().toLowerCase();
  const question = ask?.question?.trim().slice(0, 2000);
  return { ...(stack && STACK.test(stack) ? { stack } : {}), ...(region && REGION.test(region) ? { region } : {}), ...(question ? { question } : {}) };
}

/** Se a AWS está pronta para o especialista: a conexão do Bedrock conectada (a mesma entrada na AWS). */
const awsReady = (snapshot: Snapshot): boolean => snapshot.connections.some((each) => each.id === 'bedrock' && each.status === 'connected');

export function cloudCheckActions(host: CloudCheckHost): CloudCheckActions {
  const { read, write, services } = host;
  const runs = new Map<string, { runId: string; controller: AbortController }>();
  let disposed = false;

  const change = (snapshot: Snapshot, taskId: string, runId: string, edit: (run: CloudCheck, task: Task) => Task): Snapshot =>
    changeTask(snapshot, taskId, (task) => (task.cloudCheck?.runId === runId ? edit(task.cloudCheck, task) : task));

  function problemOf(error: unknown, timedOut: boolean): PrevalidationProblem {
    if (timedOut) return 'timeout';
    if (error instanceof PrevalidationError) return error.kind;
    if (error instanceof ConnectError && error.kind === 'copilot-policy') return 'policy';
    if (error instanceof ConnectError && error.kind === 'offline') return 'offline';
    return 'unexpected';
  }

  function recordCloudEvidence(taskId: string, entry: CloudEvidence): void {
    const running = runs.get(taskId);
    if (!running) return;
    write(
      change(read(), taskId, running.runId, (run, task) => ({
        ...task,
        cloudCheck: { ...run, evidence: [...run.evidence, entry].slice(-MAX_EVIDENCE) },
      })),
    );
  }

  function beginCloudCheck(taskId: string, asked?: CloudAsk): { done: Promise<void> } {
    const snapshot = read();
    const provider = aiOf(services, snapshot);
    const ai = provider?.service;
    if (!ai?.checkCloudFormation) throw new NotAvailableError('checkCloudFormation');
    const task = snapshot.tasks.find((each) => each.id === taskId);
    if (!task) throw new Error(`Unknown task "${taskId}".`);
    const context = host.context();
    const runId = context.newId('cf');
    const ask = cleanAsk(asked);
    runs.get(taskId)?.controller.abort();
    write(changeTask(read(), taskId, (current) => ({ ...current, cloudCheck: { runId, status: 'running', startedAt: context.now, progress: t.cloudCheck.starting, ask, evidence: [] } })));
    const fail = (problem: CloudCheck['problem']): void =>
      write(
        change(read(), taskId, runId, (run, current) => ({
          ...current,
          history: [{ at: host.context().now, text: t.cloudCheck.history.failed }, ...current.history],
          cloudCheck: { ...run, status: 'failed', progress: undefined, finishedAt: host.context().now, ...(problem ? { problem } : {}) },
        })),
      );

    const system = snapshot.systems.find((each) => each.id === task.systemId);
    if (system && !system.aiAllowed) {
      fail('not-allowed');
      return { done: Promise.resolve() };
    }
    const repositories = system ? snapshot.repositories.filter((repository) => system.repositoryIds.includes(repository.id) && repository.localPath) : [];
    if (repositories.length === 0) {
      fail('no-code');
      return { done: Promise.resolve() };
    }
    const followUps = snapshot.pending.filter((item) => item.taskId === task.id).map((item) => item.text);
    const summary = system ? systemSummary(snapshot.brain, system.id) : [];
    const inSummary = new Set(summary.map((note) => note.id));
    const matching = system
      ? pickNotes(snapshot.brain, { systemId: system.id, repositoryIds: repositories.map((repository) => repository.id), text: [task.title, task.summary, ask.question ?? ''].join('\n'), exclude: inSummary })
      : [];
    const instructions = guideText(snapshot.settings, 'cloudformation');
    const prevalidation = task.prevalidation;
    const prior: PriorReading | undefined =
      prevalidation && (prevalidation.status === 'done' || prevalidation.status === 'stale')
        ? { understanding: prevalidation.understanding, findings: prevalidation.findings.map(({ section, text, repository, path }) => ({ section, text, repository, path })) }
        : undefined;

    const controller = new AbortController();
    runs.set(taskId, { runId, controller });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, host.timeoutMs ?? CHECK_TIMEOUT_MS);
    let last = 0;
    const progress = (text: string): void => {
      const at = Date.now();
      if (at - last < (host.progressEveryMs ?? PROGRESS_EVERY_MS)) return;
      last = at;
      write(change(read(), taskId, runId, (run, current) => (run.status === 'running' ? { ...current, cloudCheck: { ...run, progress: text } } : current)));
    };
    const cost = { taskId, kind: 'cloud-check' as const, provider: aiTarget(snapshot) };
    const spend = (credits: number): void => {
      if (credits <= 0) return;
      const now = read();
      write(withTaskSpend({ ...now, aiUsage: { ...now.aiUsage, used: now.aiUsage.used + Math.ceil(credits) } }, taskId, { ...cost, credits, at: host.context().now }));
    };
    const region = ask.region ?? variableValue(snapshot.variables, 'AWS_REGION') ?? 'us-east-1';

    const done = (async () => {
      try {
        const answer = await ai.checkCloudFormation!(
          {
            taskId,
            task: { title: task.title, summary: task.summary, acceptance: task.acceptance, requestedBy: task.requestedBy, followUps },
            ...(system ? { systemName: system.name } : {}),
            repositories: repositories.map((repository) => ({ name: repository.name, path: repository.localPath!, branch: repository.localBranch })),
            notes: [...summary, ...matching].map((note) => ({ id: note.id, text: note.text, label: noteLabel(note), ...(inSummary.has(note.id) ? { summary: true } : {}) })),
            ...(prior ? { prevalidation: prior } : {}),
            model: modelFor(snapshot, 'cloudformation'),
            maxCredits: Number(variableValue(snapshot.variables, 'COPILOT_LIMITE_CREDITOS')) || DEFAULT_CREDITS,
            ...(instructions ? { instructions } : {}),
            ...(ask.stack ? { stack: ask.stack } : {}),
            region,
            ...(ask.question ? { question: ask.question } : {}),
            awsReady: awsReady(snapshot),
          },
          progress,
          controller.signal,
        );
        if (controller.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
        const now = host.context().now;
        write(
          change(read(), taskId, runId, (run, current) => ({
            ...current,
            history: [{ at: now, text: t.cloudCheck.history.done(t.cloudCheck.verdict[answer.verdict]) }, ...current.history],
            cloudCheck: {
              runId,
              status: 'done',
              startedAt: run.startedAt,
              finishedAt: now,
              ask: run.ask,
              // O exemplo do app (sem AWS de verdade) devolve o que as ferramentas "viram" junto com a resposta.
              evidence: [...run.evidence, ...(answer.evidence ?? [])].slice(-MAX_EVIDENCE),
              answer: { verdict: answer.verdict, summary: answer.summary, problems: answer.problems, impact: answer.impact, checked: answer.checked, next: answer.next },
              credits: answer.credits,
              model: answer.model,
            },
          })),
        );
        spend(answer.credits);
      } catch (error) {
        if (error instanceof PrevalidationError) spend(error.credits);
        if (!timedOut && (controller.signal.aborted || isAbort(error))) {
          write(change(read(), taskId, runId, (run, current) => ({ ...current, cloudCheck: { ...run, status: disposed ? 'interrupted' : 'cancelled', progress: undefined, finishedAt: host.context().now } })));
          return;
        }
        fail(problemOf(error, timedOut));
      } finally {
        clearTimeout(timer);
        if (runs.get(taskId)?.runId === runId) runs.delete(taskId);
      }
    })();
    return { done };
  }

  return {
    async checkCloudFormation(taskId, ask) {
      beginCloudCheck(taskId, ask);
    },
    async stopCloudCheck(taskId) {
      runs.get(taskId)?.controller.abort();
    },
    recordCloudEvidence,
    beginCloudCheck,
    dispose() {
      disposed = true;
      for (const run of runs.values()) run.controller.abort();
    },
  };
}
