import type { EnvironmentId, Pipeline, PipelineRun, PipelineStage, StageRunState } from '../domain';

/**
 * Uma pipeline roda "até" uma etapa que a pessoa escolhe. Estas regras
 * transformam essa escolha no que roda, no que é pulado e em qual ambiente é
 * alcançado.
 */

function indexOfStage(pipeline: Pipeline, stageId: string): number {
  const index = pipeline.stages.findIndex((stage) => stage.id === stageId);
  if (index === -1) throw new Error(`Stage "${stageId}" is not part of pipeline "${pipeline.name}".`);
  return index;
}

export function stagesUpTo(pipeline: Pipeline, upToStageId: string): PipelineStage[] {
  return pipeline.stages.slice(0, indexOfStage(pipeline, upToStageId) + 1);
}

/** As etapas deixadas de fora de uma execução que para em `upToStageId`. */
export function stagesSkipped(pipeline: Pipeline, upToStageId: string): PipelineStage[] {
  return pipeline.stages.slice(indexOfStage(pipeline, upToStageId) + 1);
}

/** O último ambiente onde uma execução que para em `upToStageId` publica. */
export function environmentReached(pipeline: Pipeline, upToStageId: string): EnvironmentId | undefined {
  return stagesUpTo(pipeline, upToStageId)
    .map((stage) => stage.environment)
    .filter((environment) => environment !== undefined)
    .at(-1);
}

/** A etapa que publica num ambiente, usada como o "até" padrão. */
export function stageForEnvironment(pipeline: Pipeline, environment: EnvironmentId): PipelineStage | undefined {
  return pipeline.stages.find((stage) => stage.environment === environment);
}

export function initialStageStates(pipeline: Pipeline, upToStageId: string): Record<string, StageRunState> {
  const last = indexOfStage(pipeline, upToStageId);
  return Object.fromEntries(
    pipeline.stages.map((stage, index): [string, StageRunState] => {
      if (index > last) return [stage.id, 'skipped'];
      return [stage.id, index === 0 ? 'running' : 'waiting'];
    }),
  );
}

/** Avança uma etapa numa execução em andamento: a etapa em andamento termina, a próxima começa. */
export function advanceRun(run: PipelineRun, pipeline: Pipeline): PipelineRun {
  if (run.status !== 'running') return run;
  const stages = { ...run.stages };
  const running = pipeline.stages.find((stage) => stages[stage.id] === 'running');
  if (running) stages[running.id] = 'done';
  const next = pipeline.stages.find((stage) => stages[stage.id] === 'waiting');
  if (next) {
    stages[next.id] = 'running';
    return { ...run, stages };
  }
  return { ...run, stages, status: 'succeeded' };
}

export function runProgress(run: PipelineRun, pipeline: Pipeline): { done: number; total: number } {
  const planned = pipeline.stages.filter((stage) => run.stages[stage.id] !== 'skipped');
  return {
    done: planned.filter((stage) => run.stages[stage.id] === 'done').length,
    total: planned.length,
  };
}
