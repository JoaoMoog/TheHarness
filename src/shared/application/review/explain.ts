import type { MaestroApi, Snapshot } from '../../contracts/api';
import { withLogLeaks } from '../../domain/delivery/log-secrets';
import { withOutsideSpend } from '../../domain/costs/spend-log';
import type { ExplainTarget, Explanation, RepositoryDef, SystemDef, Task } from '../../domain/model';
import { modelFor } from '../../domain/ai/ai-provider';
import { explainKey, readExplainAnswer, withExplanation } from '../../domain/review/explain';
import { taskOfBranch } from '../../domain/delivery/branches';
import { variableValue } from '../../domain/connections/variables';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import { aiOf } from '../ai/ai';
import { ConnectError, FixError, NotAvailableError } from '../ports';
import type { ExplainInput, Services } from '../ports';

/**
 * "Explica pra mim": num clique, a IA lê um commit, um pull request ou uma
 * execução que falhou e diz, em linguagem simples, o que mudou (ou o que
 * aconteceu) e qual o impacto. Só lê: nada vai para o Azure, nada muda no
 * código. O código só vai para a IA de um sistema em que a pessoa deixou.
 */

export interface ExplainHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  timeoutMs?: number;
}

export type ExplainActions = Pick<MaestroApi, 'explain'> & {
  /** Espera as explicações em andamento terminarem. */
  idle(): Promise<void>;
  dispose(): void;
};

const EXPLAIN_TIMEOUT_MS = 3 * 60_000;

/** Um problema que a pessoa resolve (clonar, liberar a IA): vira o texto da explicação. */
class Refused extends Error {}

export function explainActions(host: ExplainHost): ExplainActions {
  const { read, write, services } = host;
  const working = new Map<string, { controller: AbortController; done: Promise<void> }>();
  let disposed = false;

  function set(next: Explanation): void {
    const now = read();
    write({ ...now, explanations: withExplanation(now.explanations, next) });
  }

  function spend(credits: number): void {
    if (credits <= 0) return;
    const now = read();
    write(withOutsideSpend({ ...now, aiUsage: { ...now.aiUsage, used: now.aiUsage.used + Math.ceil(credits) } }, 'explain', credits, host.context().now));
  }

  /** O clone deste computador e o sistema dele; recusa quando o código não pode ir para a IA. */
  function codeOf(snapshot: Snapshot, name: string): { repository: RepositoryDef; system: SystemDef } {
    const repository = snapshot.repositories.find((candidate) => candidate.name === name && candidate.localPath);
    if (!repository) throw new Refused(t.explain.problem.noCode(name));
    const system = snapshot.systems.find((candidate) => candidate.repositoryIds.includes(repository.id));
    if (!system?.aiAllowed) throw new Refused(t.explain.problem.notAllowed);
    return { repository, system };
  }

  const taskSummary = (task: Task | undefined) => (task ? { task: { title: task.title, summary: task.summary } } : {});

  /** O que vai para a IA, conforme o que foi pedido. */
  async function inputOf(target: ExplainTarget, signal: AbortSignal): Promise<Omit<ExplainInput, 'model'>> {
    const snapshot = read();
    if (target.kind === 'failure') {
      const run = snapshot.runs.find((candidate) => candidate.id === target.runId);
      if (!run) throw new Refused(t.explain.problem.notFound);
      const pipeline = snapshot.pipelines.find((candidate) => candidate.id === run.pipelineId);
      const system = snapshot.systems.find((candidate) => candidate.id === pipeline?.systemId);
      // O log pode ter trechos do código: o mesmo cuidado de "Por que quebrou".
      if (!system?.aiAllowed) throw new Refused(t.explain.problem.notAllowed);
      let step = run.failure?.step;
      let log = run.failure?.log ?? [];
      const org = variableValue(snapshot.variables, 'AZURE_DEVOPS_ORG');
      if (log.length === 0 && services.azure?.runFailureLog && org && pipeline && run.azureRunId !== undefined) {
        const found = await services.azure.runFailureLog(org, pipeline.azureProject, run.azureRunId);
        if (found?.leaks?.length) write(withLogLeaks(read(), run.id, found.step, found.leaks, host.context().now));
        step = found?.step ?? step;
        log = found?.lines ?? [];
      }
      if (log.length === 0) throw new Refused(t.explain.problem.noLog);
      const task = run.taskId ? snapshot.tasks.find((candidate) => candidate.id === run.taskId) : undefined;
      return {
        kind: 'failure',
        title: pipeline?.name ?? t.explain.aPipeline,
        source: run.branch,
        files: [],
        diff: '',
        truncated: false,
        ...(step ? { step } : {}),
        log,
        ...(run.failure?.summary ? { description: run.failure.summary } : {}),
        ...taskSummary(task),
      };
    }

    const { repository } = codeOf(snapshot, target.repository);
    const changeDiff = services.repos?.changeDiff?.bind(services.repos);
    if (!changeDiff) throw new NotAvailableError('explain');
    if (target.kind === 'commit') {
      const change = await changeDiff({ path: repository.localPath, commit: target.sha, signal });
      const [subject, ...rest] = (change.message ?? target.subject ?? '').split(/\r?\n/);
      const description = rest.join('\n').trim();
      const taskId = read().releases.flatMap((release) => release.branches.flatMap((branch) => branch.picked)).find((entry) => entry.commits.some((commit) => commit.sha === target.sha))?.taskId;
      return {
        kind: 'commit',
        title: subject?.trim() || target.subject || target.sha.slice(0, 8),
        ...(description ? { description } : {}),
        ...(change.author ? { author: change.author } : {}),
        repository: target.repository,
        files: change.files,
        diff: change.diff,
        truncated: change.truncated,
        ...taskSummary(read().tasks.find((candidate) => candidate.id === taskId)),
      };
    }
    const change = await changeDiff({ path: repository.localPath, source: target.source, target: target.target, signal });
    const taskId = taskOfBranch(read().tasks, target.source);
    return {
      kind: 'pull-request',
      title: target.title,
      ...(target.description ? { description: target.description } : {}),
      repository: target.repository,
      source: target.source,
      target: target.target,
      files: change.files,
      diff: change.diff,
      truncated: change.truncated,
      ...taskSummary(read().tasks.find((candidate) => candidate.id === taskId)),
    };
  }

  function begin(target: ExplainTarget): void {
    const snapshot = read();
    const ai = aiOf(services, snapshot)?.service;
    if (!ai?.explainChange) throw new NotAvailableError('explain');
    const key = explainKey(target);
    if (working.has(key)) return;
    const at = host.context().now;
    const base = { key, target, at };
    set({ ...base, status: 'running' });
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(host.timeoutMs ?? EXPLAIN_TIMEOUT_MS)]);
    const stillMine = (): boolean => read().explanations?.find((each) => each.key === key)?.at === at;

    const done = (async () => {
      try {
        const input = await inputOf(target, signal);
        const asked = await ai.explainChange!({ ...input, model: modelFor(read(), 'pipeline-explainer') }, signal);
        spend(asked.credits);
        if (!stillMine() || disposed) return;
        const answer = readExplainAnswer(asked.answer);
        set(
          answer
            ? { ...base, status: 'done', ...answer, credits: asked.credits, model: asked.model }
            : { ...base, status: 'failed', problem: t.explain.problem.unexpected, credits: asked.credits },
        );
      } catch (error) {
        if (!stillMine() || disposed) return;
        set({ ...base, status: 'failed', problem: problemOf(error) });
      } finally {
        if (working.get(key)?.controller === controller) working.delete(key);
      }
    })();
    working.set(key, { controller, done });
  }

  return {
    async explain(target) {
      begin(target);
    },
    async idle() {
      await Promise.all([...working.values()].map((each) => each.done));
    },
    dispose() {
      disposed = true;
      for (const { controller } of working.values()) controller.abort();
    },
  };
}

function problemOf(error: unknown): string {
  const p = t.explain.problem;
  if (error instanceof Refused) return error.message;
  if (error instanceof FixError) return error.kind === 'offline' ? p.offline : error.kind === 'git-missing' ? p.gitMissing : error.kind === 'no-base' ? p.noChange : p.unexpected;
  if (error instanceof ConnectError && error.kind === 'offline') return p.offline;
  if ((error as Error)?.name === 'TimeoutError' || (error as Error)?.name === 'AbortError') return p.timeout;
  return p.unexpected;
}
