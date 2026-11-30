import type { HarnessApi, PromoteInput, Snapshot } from '../api';
import type { EnvironmentId, Pipeline, PipelineRun, PipelineStage, Promotion, RepositoryDef, Task } from '../domain';
import { fixTitle } from '../rules/agents';
import { guessEnvironmentBranches, guessStage, stageForEnvironment, stagesSkipped, stagesToSkipFor } from '../rules/pipeline';
import { variableValue } from '../rules/variables';
import { changeTask } from '../state/connected';
import * as change from '../state/transitions';
import type { ChangeContext } from '../state/transitions';
import { t } from '../textos';
import { NotAvailableError } from './services';
import type { AzureService, Services } from './services';

/**
 * A subida de uma tarefa pelos ambientes, no Azure DevOps de verdade:
 *
 * - **Desenvolvimento**: um pull request da branch da tarefa para a branch de
 *   dev, que se junta sozinho quando as regras do repositório deixam; juntado,
 *   a pipeline roda só o build e o deploy em dev.
 * - **Homologação**: o mesmo para a branch de homologação; juntado, a pipeline
 *   roda o fluxo todo até o deploy em homologação (testes inclusive).
 * - **Produção** é a Subida (release), com o de acordo do cliente: fica para
 *   ela, não para cá.
 *
 * Uma subida agendada começa sozinha na hora marcada. O app confere de tempos
 * em tempos os pull requests e as execuções em andamento (`tick`), e cada
 * mudança vai para a tarefa e para a tela.
 */

export interface PromotionHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
}

export type PromotionActions = Pick<HarnessApi, 'promote' | 'runPipeline' | 'savePipelineStages' | 'recordClientValidation'> & {
  /** Acha as pipelines dos sistemas e as branches de cada ambiente dos repositórios. */
  findPipelines(): Promise<void>;
  /** Uma conferida: subidas agendadas, pull requests e execuções em andamento. */
  tick(): Promise<void>;
  /** Atualiza uma execução com o que o Azure diz. */
  refreshRun(runId: string): Promise<PipelineRun | undefined>;
  dispose(): void;
};

/** O id de uma execução do Azure no retrato, e de volta. */
const runIdOf = (azureRunId: number): string => `azr-${azureRunId}`;
const azureRunOf = (runId: string): number | null => (/^azr-(\d+)$/.exec(runId) ? Number(runId.slice(4)) : null);

export function promotionActions(host: PromotionHost): PromotionActions {
  const { read, write, services } = host;
  let ticking: Promise<void> | null = null;
  let disposed = false;

  const orgOf = (): string | undefined => variableValue(read().variables, 'AZURE_DEVOPS_ORG');
  function needAzure<K extends keyof AzureService>(what: K): { org: string; azure: AzureService & Required<Pick<AzureService, K>> } {
    const azure = services.azure;
    const org = orgOf();
    if (!azure || !azure[what] || !org) throw new NotAvailableError(String(what));
    return { org, azure: azure as AzureService & Required<Pick<AzureService, K>> };
  }

  function setPromotion(taskId: string, environment: EnvironmentId, patch: Partial<Promotion>, history?: string): void {
    const now = host.context().now;
    write(
      changeTask(read(), taskId, (task) => ({
        ...task,
        promotions: { ...task.promotions, [environment]: { ...task.promotions[environment], ...patch, updatedAt: now } },
        ...(history ? { history: [{ at: now, text: history }, ...task.history] } : {}),
      })),
    );
  }

  /** Os repositórios da tarefa que têm uma branch dela. */
  function taskRepositories(snapshot: Snapshot, task: Task): Array<{ repository: RepositoryDef; branch: string }> {
    return task.repositories.flatMap((entry) => {
      const repository = snapshot.repositories.find((candidate) => candidate.id === entry.repositoryId);
      return repository && entry.branch ? [{ repository, branch: entry.branch }] : [];
    });
  }

  /* --------------------------------------------------------------- subir */

  async function promoteNow(taskId: string, environment: EnvironmentId): Promise<void> {
    const { org, azure } = needAzure('createPullRequest');
    const snapshot = read();
    const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
    if (!task) throw new Error(`Unknown task "${taskId}".`);
    const where = t.environment[environment];
    const sources = taskRepositories(snapshot, task);
    if (sources.length === 0) {
      setPromotion(taskId, environment, { status: 'not-started', problem: t.promotionWork.noBranch });
      return;
    }
    const missing = sources.find(({ repository }) => !repository.environmentBranches[environment]);
    if (missing) {
      setPromotion(taskId, environment, { status: 'not-started', problem: t.promotionWork.noEnvironmentBranch(missing.repository.name, where) });
      return;
    }

    const pullRequests: NonNullable<Promotion['pullRequests']> = [];
    try {
      for (const { repository, branch } of sources) {
        const pr = await azure.createPullRequest(org, repository.azureProject, repository.name, {
          source: branch,
          target: repository.environmentBranches[environment],
          title: `${fixTitle(task)} → ${where}`,
          description: t.promotionWork.prDescription(task.title, where),
          ...(task.cardId ? { workItemId: task.cardId } : {}),
          autoComplete: true,
        });
        pullRequests.push({ repository: repository.name, ...pr });
      }
    } catch (error) {
      setPromotion(taskId, environment, { status: 'not-started', problem: said(error) }, t.promotionWork.history.failed(where));
      return;
    }
    setPromotion(
      taskId,
      environment,
      { status: 'pr-open', pullRequestId: pullRequests[0]?.id, pullRequests, scheduledFor: undefined, problem: undefined, runIds: undefined },
      t.promotionWork.history.prOpen(where),
    );
  }

  /** O pull request entrou: a pipeline de cada repositório roda até o ambiente. */
  async function startPipelines(taskId: string, environment: EnvironmentId): Promise<void> {
    const snapshot = read();
    const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
    if (!task) return;
    const where = t.environment[environment];
    const { org, azure } = needAzure('runPipeline');
    const names = new Set((task.promotions[environment].pullRequests ?? []).map((pr) => pr.repository));
    const repositories = snapshot.repositories.filter((repository) => names.has(repository.name));
    const runIds: string[] = [];
    const without: string[] = [];
    for (const repository of repositories) {
      const pipeline = snapshot.pipelines.find((candidate) => candidate.repositoryId === repository.id && candidate.azureId !== undefined);
      const deploy = pipeline ? stageForEnvironment(pipeline, environment) : undefined;
      const skip = pipeline ? stagesToSkipFor(pipeline, environment, { onlyBuildAndDeploy: environment === 'dev' }) : null;
      if (!pipeline || !deploy || !skip) {
        without.push(repository.name);
        continue;
      }
      try {
        const run = await azure.runPipeline(org, pipeline.azureProject, pipeline.azureId!, { branch: repository.environmentBranches[environment], stagesToSkip: skip });
        const id = runIdOf(run.id);
        runIds.push(id);
        const stages = Object.fromEntries(pipeline.stages.map((stage) => [stage.id, skip.includes(stage.technicalName) ? 'skipped' : 'waiting'] as const));
        const started: PipelineRun = {
          id,
          pipelineId: pipeline.id,
          branch: repository.environmentBranches[environment],
          upToStageId: deploy.id,
          startedAt: host.context().now,
          startedBy: t.promotionWork.startedBy,
          status: 'running',
          stages,
          taskId,
          azureRunId: run.id,
          url: run.url,
        };
        write({ ...read(), runs: [started, ...read().runs.filter((each) => each.id !== id)] });
      } catch (error) {
        setPromotion(taskId, environment, { status: 'pipeline-failed', problem: said(error) }, t.promotionWork.history.pipelineFailed(where));
        return;
      }
    }
    if (runIds.length === 0) {
      setPromotion(taskId, environment, { status: 'waiting-pipeline', problem: t.promotionWork.noPipeline(without.join(', '), where) });
      return;
    }
    setPromotion(
      taskId,
      environment,
      { status: 'pipeline-running', runIds, problem: without.length > 0 ? t.promotionWork.noPipeline(without.join(', '), where) : undefined },
      t.promotionWork.history.pipelineStarted(where),
    );
  }

  /** Como está cada execução: a do retrato é atualizada com o que o Azure diz. */
  async function refreshRun(runId: string): Promise<PipelineRun | undefined> {
    const azureRunId = azureRunOf(runId);
    const azure = services.azure;
    const org = orgOf();
    if (azureRunId === null || !azure?.pipelineRun || !org) return read().runs.find((run) => run.id === runId);
    const known = read().runs.find((run) => run.id === runId);
    const pipeline = read().pipelines.find((candidate) => candidate.id === known?.pipelineId);
    const project = pipeline?.azureProject ?? read().systems[0]?.pipelines.azureProject;
    if (!project) return known;
    const state = await azure.pipelineRun(org, project, azureRunId);
    const stages = { ...(known?.stages ?? {}) };
    for (const stage of pipeline?.stages ?? []) {
      const now = state.stages[stage.technicalName];
      if (now) stages[stage.id] = now;
    }
    const next: PipelineRun = known
      ? { ...known, status: state.status, stages, url: state.url }
      : {
          id: runId,
          pipelineId: '',
          branch: '',
          upToStageId: '',
          startedAt: host.context().now,
          startedBy: t.promotionWork.startedBy,
          status: state.status,
          stages,
          azureRunId,
          url: state.url,
        };
    write({ ...read(), runs: [next, ...read().runs.filter((run) => run.id !== runId)] });
    return next;
  }

  async function checkOnce(): Promise<void> {
    const azure = services.azure;
    const org = orgOf();
    if (!azure || !org) return;
    const now = new Date(host.context().now).getTime();
    for (const task of read().tasks) {
      for (const environment of ['dev', 'hml'] as const) {
        if (disposed) return;
        const promotion = read().tasks.find((candidate) => candidate.id === task.id)?.promotions[environment];
        if (!promotion) continue;
        const where = t.environment[environment];
        try {
          if (promotion.status === 'scheduled' && promotion.scheduledFor && new Date(promotion.scheduledFor).getTime() <= now) {
            await promoteNow(task.id, environment);
          } else if (promotion.status === 'pr-open' && azure.pullRequestStatus) {
            const prs = [...(promotion.pullRequests ?? [])];
            const project = (name: string): string => read().repositories.find((repository) => repository.name === name)?.azureProject ?? '';
            let abandoned = false;
            for (const pr of prs) {
              if (pr.done) continue;
              const status = await azure.pullRequestStatus(org, project(pr.repository), pr.repository, pr.id);
              if (status === 'completed') pr.done = true;
              if (status === 'abandoned') abandoned = true;
            }
            if (abandoned) {
              setPromotion(task.id, environment, { status: 'not-started', pullRequests: prs, problem: t.promotionWork.abandoned }, t.promotionWork.history.abandoned(where));
            } else if (prs.length > 0 && prs.every((pr) => pr.done)) {
              setPromotion(task.id, environment, { pullRequests: prs }, t.promotionWork.history.merged(where));
              await startPipelines(task.id, environment);
            } else if (prs.some((pr, index) => pr.done !== promotion.pullRequests?.[index]?.done)) {
              setPromotion(task.id, environment, { pullRequests: prs });
            }
          } else if (promotion.status === 'pipeline-running') {
            const runs = await Promise.all((promotion.runIds ?? []).map(refreshRun));
            if (runs.some((run) => run?.status === 'failed')) {
              setPromotion(task.id, environment, { status: 'pipeline-failed' }, t.promotionWork.history.pipelineFailed(where));
            } else if (runs.length > 0 && runs.every((run) => run?.status === 'succeeded')) {
              setPromotion(task.id, environment, { status: 'live', problem: undefined }, t.promotionWork.history.live(where));
            }
          }
        } catch {
          // Uma conferida que não deu (rede, Azure fora) espera a próxima: nada muda na tarefa.
        }
      }
    }
    // As execuções começadas à mão, em Pipelines.
    for (const run of read().runs) {
      if (run.status === 'running' && !run.taskId) await refreshRun(run.id).catch(() => undefined);
    }
  }

  return {
    async promote({ taskId, environment, scheduledFor }: PromoteInput) {
      // Produção sobe pela Subida, com o de acordo do cliente e só os commits da tarefa.
      if (environment === 'prod') throw new NotAvailableError('promote:prod');
      if (scheduledFor) {
        needAzure('createPullRequest');
        setPromotion(taskId, environment, { status: 'scheduled', scheduledFor, problem: undefined }, t.promotionWork.history.scheduled(t.environment[environment]));
        return;
      }
      await promoteNow(taskId, environment);
    },

    async runPipeline({ pipelineId, branch, upToStageId, taskId }) {
      const { org, azure } = needAzure('runPipeline');
      const pipeline = read().pipelines.find((candidate) => candidate.id === pipelineId);
      if (!pipeline || pipeline.azureId === undefined) throw new Error(`Unknown pipeline "${pipelineId}".`);
      const skip = stagesSkipped(pipeline, upToStageId).map((stage) => stage.technicalName);
      const started = await azure.runPipeline(org, pipeline.azureProject, pipeline.azureId, { branch, stagesToSkip: skip });
      const run: PipelineRun = {
        id: runIdOf(started.id),
        pipelineId,
        branch,
        upToStageId,
        startedAt: host.context().now,
        startedBy: t.promotionWork.startedBy,
        status: 'running',
        stages: Object.fromEntries(pipeline.stages.map((stage) => [stage.id, skip.includes(stage.technicalName) ? 'skipped' : 'waiting'] as const)),
        ...(taskId ? { taskId } : {}),
        azureRunId: started.id,
        url: started.url,
      };
      write({ ...read(), runs: [run, ...read().runs] });
      return run;
    },

    async savePipelineStages(pipelineId, stages) {
      write(change.savePipelineStages(read(), pipelineId, stages));
    },

    async recordClientValidation(taskId, result) {
      const now = host.context().now;
      write(
        changeTask(read(), taskId, (task) => ({
          ...task,
          clientValidation: result,
          clientValidationSince: now,
          stage: result === 'approved' ? 'ready' : 'doing',
          history: [{ at: now, text: result === 'approved' ? t.promotionWork.history.clientApproved : t.promotionWork.history.clientRejected }, ...task.history],
        })),
      );
    },

    async findPipelines() {
      const azure = services.azure;
      const org = orgOf();
      if (!azure?.pipelines || !org) return;
      const snapshot = read();
      const pipelines: Pipeline[] = [];
      const repositories = [...snapshot.repositories];
      const systems = [...snapshot.systems];
      for (const [index, system] of systems.entries()) {
        const mine = repositories.filter((repository) => system.repositoryIds.includes(repository.id));
        // As branches de cada ambiente, quando ninguém disse ainda.
        if (azure.branches) {
          for (const repository of mine) {
            const environments = Object.values(repository.environmentBranches);
            if (environments.every(Boolean)) continue;
            const names = await azure.branches(org, repository.azureProject, repository.name).catch(() => null);
            if (!names) continue;
            const guessed = guessEnvironmentBranches(names, repository.baseBranch, repository.environmentBranches);
            repositories[repositories.indexOf(repository)] = { ...repository, environmentBranches: guessed };
          }
        }
        const found = await azure.pipelines(org, system.pipelines.azureProject).catch(() => []);
        const ids: string[] = [];
        for (const each of found) {
          const repository = repositories.find((candidate) => system.repositoryIds.includes(candidate.id) && candidate.name === each.repository);
          if (!repository || !azure.pipelineStages) continue;
          const id = `az-${each.id}`;
          const before = snapshot.pipelines.find((candidate) => candidate.id === id);
          const raw = await azure
            .pipelineStages(org, each.project, each.id, repository.environmentBranches.dev || repository.baseBranch)
            .catch(() => null);
          if (!raw || raw.length === 0) continue;
          // O que a pessoa já disse de um stage fica; um stage novo é adivinhado pelo nome.
          const stages: PipelineStage[] = raw.map((stage) => {
            const said = before?.stages.find((candidate) => candidate.technicalName === stage.name);
            return said ?? { id: `${id}-${stage.name}`, technicalName: stage.name, label: stage.displayName || stage.name, ...guessStage(stage) };
          });
          pipelines.push({ id, azureId: each.id, name: each.name, systemId: system.id, repositoryId: repository.id, azureProject: each.project, stages, explanation: before?.explanation ?? '' });
          ids.push(id);
        }
        systems[index] = { ...system, pipelineIds: ids };
      }
      write({ ...read(), repositories, systems, pipelines: [...pipelines, ...read().pipelines.filter((pipeline) => pipeline.azureId === undefined && !pipelines.some((each) => each.id === pipeline.id))] });
    },

    refreshRun,

    async tick() {
      if (ticking) return ticking;
      ticking = checkOnce().finally(() => {
        ticking = null;
      });
      return ticking;
    },

    dispose() {
      disposed = true;
    },
  };
}

function said(error: unknown): string {
  return String((error as Error)?.message ?? error).slice(0, 300);
}
