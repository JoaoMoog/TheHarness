import type { EnvironmentId, Pipeline, PipelineRun, PipelineStage, StageRunState } from '../domain';

/**
 * A pipeline is run "up to" a stage the person picks. These rules turn that
 * choice into what runs, what is skipped and which environment is reached.
 */

function indexOfStage(pipeline: Pipeline, stageId: string): number {
  const index = pipeline.stages.findIndex((stage) => stage.id === stageId);
  if (index === -1) throw new Error(`Stage "${stageId}" is not part of pipeline "${pipeline.name}".`);
  return index;
}

export function stagesUpTo(pipeline: Pipeline, upToStageId: string): PipelineStage[] {
  return pipeline.stages.slice(0, indexOfStage(pipeline, upToStageId) + 1);
}

/** The stages left out of a run that stops at `upToStageId`. */
export function stagesSkipped(pipeline: Pipeline, upToStageId: string): PipelineStage[] {
  return pipeline.stages.slice(indexOfStage(pipeline, upToStageId) + 1);
}

/** The last environment a run that stops at `upToStageId` publishes to. */
export function environmentReached(pipeline: Pipeline, upToStageId: string): EnvironmentId | undefined {
  return stagesUpTo(pipeline, upToStageId)
    .map((stage) => stage.environment)
    .filter((environment) => environment !== undefined)
    .at(-1);
}

/** The stage that publishes to an environment, used as the default "up to". */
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

/** Moves a running run one stage forward: the running stage finishes, the next one starts. */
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
