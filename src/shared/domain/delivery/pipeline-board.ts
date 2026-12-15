import type { Pipeline, PipelineRun, PipelineStage } from '../model';

/**
 * O quadro das pipelines: uma linha por pipeline, agrupadas por projeto do
 * Azure, com a última execução de cada uma (do Maestro ou de qualquer pessoa
 * no Azure) e a etapa em que ela parou. Os grupos e as linhas vêm das mais
 * recentes para as mais antigas; as que nunca rodaram ficam no fim.
 */

/** Como está a última execução de uma pipeline, do jeito que a linha mostra. */
export type BoardState = 'running' | 'approval' | 'failed' | 'canceled' | 'succeeded' | 'never';

export interface BoardRow {
  pipeline: Pipeline;
  /** A execução mais recente; ausente quando a pipeline nunca rodou. */
  run?: PipelineRun;
  state: BoardState;
  /** Onde parou: a etapa que falhou, a que está rodando, a que espera aprovação ou a última que terminou. */
  stoppedAt?: PipelineStage;
  /** Quantas etapas desta execução terminaram bem, de quantas ela ia rodar. */
  done: number;
  planned: number;
}

export interface BoardGroup {
  project: string;
  /** As que rodaram, da mais recente para a mais antiga. */
  rows: BoardRow[];
  /** As que nunca rodaram, por nome. */
  never: BoardRow[];
  /** Quando foi a execução mais recente do projeto. */
  lastAt?: string;
}

/** O filtro de cima da lista. */
export type BoardFilter = 'all' | 'attention' | 'running' | 'failed';

/**
 * As execuções conhecidas: as que o Maestro rodou e as lidas do Azure. Uma
 * execução do Azure que o Maestro já conhece (mesmo número de execução) fica
 * só uma vez, com o que o Maestro sabe dela (a explicação da falha, a tarefa).
 */
export function knownRuns(runs: readonly PipelineRun[], fromAzure: readonly PipelineRun[] = []): PipelineRun[] {
  const mine = new Set(runs.filter((run) => run.azureRunId !== undefined).map((run) => `${run.pipelineId}:${run.azureRunId}`));
  const merged = [...runs, ...fromAzure.filter((run) => !mine.has(`${run.pipelineId}:${run.azureRunId}`))];
  return merged.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export function stateOf(run: PipelineRun | undefined): BoardState {
  if (!run) return 'never';
  if (run.status === 'running') return run.awaitingApproval ? 'approval' : 'running';
  if (run.status === 'failed') return run.canceled ? 'canceled' : 'failed';
  return 'succeeded';
}

/** A etapa em que a execução parou (ou está agora). */
export function stoppedAt(pipeline: Pipeline, run: PipelineRun): PipelineStage | undefined {
  const at = (state: string): PipelineStage | undefined => pipeline.stages.find((stage) => run.stages[stage.id] === state);
  if (run.awaitingApproval) {
    const waiting = pipeline.stages.find((stage) => stage.id === run.awaitingApproval);
    if (waiting) return waiting;
  }
  const failed = at('failed');
  if (failed) return failed;
  const running = at('running');
  if (running) return running;
  // Terminou (ou está entre uma etapa e outra): a última que terminou bem.
  const done = pipeline.stages.filter((stage) => run.stages[stage.id] === 'done');
  return done[done.length - 1];
}

export function rowOf(pipeline: Pipeline, runs: readonly PipelineRun[]): BoardRow {
  const run = runs.find((each) => each.pipelineId === pipeline.id);
  if (!run) return { pipeline, state: 'never', done: 0, planned: pipeline.stages.length };
  const planned = pipeline.stages.filter((stage) => run.stages[stage.id] !== undefined && run.stages[stage.id] !== 'skipped').length;
  const done = pipeline.stages.filter((stage) => run.stages[stage.id] === 'done').length;
  const stopped = stoppedAt(pipeline, run);
  return { pipeline, run, state: stateOf(run), ...(stopped ? { stoppedAt: stopped } : {}), done, planned };
}

export function passesFilter(row: BoardRow, filter: BoardFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'running') return row.state === 'running' || row.state === 'approval';
  if (filter === 'failed') return row.state === 'failed';
  // "Pedem atenção": falharam ou esperam alguém aprovar.
  return row.state === 'failed' || row.state === 'approval';
}

/** As pipelines em grupos por projeto, com a busca por nome ou branch e o filtro aplicados. */
export function pipelineBoard(
  pipelines: readonly Pipeline[],
  runs: readonly PipelineRun[],
  options: { query?: string; filter?: BoardFilter } = {},
): BoardGroup[] {
  const wanted = (options.query ?? '').trim().toLocaleLowerCase('pt-BR');
  const filter = options.filter ?? 'all';
  const byProject = new Map<string, BoardRow[]>();
  for (const pipeline of pipelines) {
    const row = rowOf(pipeline, runs);
    const text = [pipeline.name, pipeline.azureProject, row.run?.branch ?? ''].join(' ').toLocaleLowerCase('pt-BR');
    if (wanted && !text.includes(wanted)) continue;
    if (!passesFilter(row, filter)) continue;
    const project = pipeline.azureProject || '—';
    byProject.set(project, [...(byProject.get(project) ?? []), row]);
  }
  const groups: BoardGroup[] = [...byProject.entries()].map(([project, rows]) => {
    const ran = rows.filter((row) => row.run).sort((a, b) => b.run!.startedAt.localeCompare(a.run!.startedAt));
    const never = rows.filter((row) => !row.run).sort((a, b) => a.pipeline.name.localeCompare(b.pipeline.name, 'pt-BR'));
    return { project, rows: ran, never, ...(ran[0]?.run ? { lastAt: ran[0].run.startedAt } : {}) };
  });
  // O projeto com a execução mais recente primeiro; os que nunca rodaram nada, por nome, no fim.
  return groups.sort((a, b) => (b.lastAt ?? '').localeCompare(a.lastAt ?? '') || a.project.localeCompare(b.project, 'pt-BR'));
}

/** Quantas pipelines em cada estado, para os números de cima. */
export function boardCounts(pipelines: readonly Pipeline[], runs: readonly PipelineRun[]): Record<BoardFilter, number> {
  const rows = pipelines.map((pipeline) => rowOf(pipeline, runs));
  return {
    all: rows.length,
    attention: rows.filter((row) => passesFilter(row, 'attention')).length,
    running: rows.filter((row) => passesFilter(row, 'running')).length,
    failed: rows.filter((row) => passesFilter(row, 'failed')).length,
  };
}
