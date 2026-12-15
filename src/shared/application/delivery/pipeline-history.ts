import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { Pipeline, PipelineRun, StageRunState } from '../../domain/model';
import { variableValue } from '../../domain/connections/variables';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { NotAvailableError } from '../ports';
import type { AzureBuildSummary, Services } from '../ports';

/**
 * As últimas execuções de cada pipeline, lidas do Azure DevOps: as de todo
 * mundo, não só as que o Maestro começou. É o que a tela de Pipelines usa para
 * dizer, sem clicar, quais rodaram e em qual etapa cada uma parou. Só leitura.
 *
 * Os stages de cada execução vêm da linha do tempo dela: lida só para a mais
 * recente de cada pipeline, e de novo só enquanto ela não terminou (uma que
 * terminou não muda mais).
 */

export interface PipelineHistoryHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  everyMs?: number;
}

export type PipelineHistoryActions = Pick<MaestroApi, 'refreshPipelineRuns'> & {
  /** Lê, se já deu o tempo (ou sempre, com `force`). */
  tick(force?: boolean): Promise<void>;
};

/** Quantas execuções de cada pipeline guardar: a última com as etapas, as outras para o histórico do detalhe. */
export const RUNS_PER_PIPELINE = 5;
const EVERY_MS = 2 * 60_000;

export function pipelineHistoryActions(host: PipelineHistoryHost): PipelineHistoryActions {
  const { read, write, services } = host;
  let readAt = 0;
  let reading: Promise<void> | null = null;
  const orgOf = (): string | undefined => variableValue(read().variables, 'AZURE_DEVOPS_ORG');

  async function readProject(org: string, project: string, pipelines: Pipeline[], before: readonly PipelineRun[]): Promise<PipelineRun[]> {
    const azure = services.azure!;
    const byAzureId = new Map(pipelines.map((pipeline) => [pipeline.azureId!, pipeline]));
    const builds = await azure.latestPipelineRuns!(org, project, [...byAzureId.keys()], RUNS_PER_PIPELINE);
    const runs: PipelineRun[] = [];
    const seen = new Set<string>();
    for (const build of builds) {
      const pipeline = byAzureId.get(build.pipelineId);
      if (!pipeline) continue;
      const latest = !seen.has(pipeline.id);
      seen.add(pipeline.id);
      const known = before.find((run) => run.pipelineId === pipeline.id && run.azureRunId === build.id);
      runs.push(await runOf(org, project, pipeline, build, known, latest));
    }
    return runs;
  }

  async function runOf(org: string, project: string, pipeline: Pipeline, build: AzureBuildSummary, known: PipelineRun | undefined, latest: boolean): Promise<PipelineRun> {
    const base: PipelineRun = {
      id: `az-run-${build.id}`,
      pipelineId: pipeline.id,
      branch: build.branch,
      // Começada no Azure: não se sabe até onde a pessoa pediu.
      upToStageId: '',
      startedAt: build.startedAt,
      startedBy: build.by ?? '',
      status: build.status === 'canceled' ? 'failed' : build.status,
      stages: known?.stages ?? {},
      azureRunId: build.id,
      url: build.url,
      ...(build.number ? { number: build.number } : {}),
      ...(build.finishedAt ? { finishedAt: build.finishedAt } : {}),
      ...(build.status === 'canceled' ? { canceled: true as const } : {}),
    };
    // A linha do tempo: só a da mais recente, e só se ela mudou desde a última leitura.
    const settled = known && known.status !== 'running' && Object.keys(known.stages).length > 0;
    if (!latest || settled || !services.azure?.pipelineRun) return base;
    const state = await services.azure.pipelineRun(org, project, build.id).catch(() => null);
    if (!state) return base;
    const stages: Record<string, StageRunState> = {};
    for (const stage of pipeline.stages) {
      const now = state.stages[stage.technicalName];
      if (now) stages[stage.id] = now;
    }
    const awaiting = state.awaiting ? pipeline.stages.find((stage) => stage.technicalName === state.awaiting)?.id : undefined;
    return { ...base, stages, ...(awaiting && base.status === 'running' ? { awaitingApproval: awaiting } : {}) };
  }

  async function readAll(): Promise<void> {
    const org = orgOf();
    const azure = services.azure;
    if (!org || !azure?.latestPipelineRuns) return;
    const snapshot = read();
    const before = snapshot.pipelineRuns?.runs ?? [];
    const projects = new Map<string, Pipeline[]>();
    for (const pipeline of snapshot.pipelines) {
      if (pipeline.azureId === undefined || !pipeline.azureProject) continue;
      projects.set(pipeline.azureProject, [...(projects.get(pipeline.azureProject) ?? []), pipeline]);
    }
    const runs: PipelineRun[] = [];
    const problems: string[] = [];
    for (const [project, pipelines] of projects) {
      try {
        runs.push(...(await readProject(org, project, pipelines, before)));
      } catch {
        // Um projeto que não respondeu fica com o que se sabia dele.
        problems.push(project);
        const ids = new Set(pipelines.map((pipeline) => pipeline.id));
        runs.push(...before.filter((run) => ids.has(run.pipelineId)));
      }
    }
    write({ ...read(), pipelineRuns: { checkedAt: host.context().now, runs, ...(problems.length > 0 ? { problems } : {}) } });
  }

  async function tick(force = false): Promise<void> {
    if (reading) return reading;
    if (!services.azure?.latestPipelineRuns) return;
    if (!force && Date.now() - readAt < (host.everyMs ?? EVERY_MS)) return;
    readAt = Date.now();
    reading = readAll().finally(() => {
      reading = null;
    });
    return reading;
  }

  return {
    tick,
    async refreshPipelineRuns() {
      if (!services.azure?.latestPipelineRuns || !orgOf()) throw new NotAvailableError('refreshPipelineRuns');
      await tick(true);
    },
  };
}
