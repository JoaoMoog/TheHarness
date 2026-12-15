import { describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { Pipeline, PipelineRun } from '@shared/domain/model';
import { boardCounts, knownRuns, pipelineBoard, rowOf, stoppedAt } from '@shared/domain/delivery/pipeline-board';
import { runStateOf } from '@shared/domain/delivery/pipeline';
import { pipelineHistoryActions } from '@shared/application/delivery/pipeline-history';
import type { Services } from '@shared/application/ports';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';

const NOW = new Date(2026, 11, 15, 10, 0);

const STAGES = ['build', 'dev', 'open-h', 'uat', 'approval', 'prod'].map((id) => ({ id, technicalName: id.replace('-', '_'), label: id, kind: 'build' as const }));

function pipeline(id: string, project: string): Pipeline {
  return { id, azureId: 1, name: id, systemId: 's', repositoryId: id, azureProject: project, stages: STAGES, explanation: '' };
}

function run(pipelineId: string, minutesAgo: number, extra: Partial<PipelineRun> = {}): PipelineRun {
  return {
    id: `${pipelineId}-${minutesAgo}`,
    pipelineId,
    branch: 'develop',
    upToStageId: '',
    startedAt: new Date(NOW.getTime() - minutesAgo * 60_000).toISOString(),
    startedBy: 'Ana',
    status: 'succeeded',
    stages: { build: 'done', dev: 'done', 'open-h': 'skipped', uat: 'skipped', approval: 'skipped', prod: 'skipped' },
    ...extra,
  };
}

describe('o quadro das pipelines', () => {
  const pipelines = [pipeline('a', 'Pagamentos'), pipeline('b', 'Pagamentos'), pipeline('c', 'Transferências'), pipeline('nunca', 'Pagamentos')];
  const runs = [
    run('a', 90),
    run('a', 10, { status: 'failed', stages: { build: 'done', dev: 'done', 'open-h': 'failed', uat: 'skipped' } }),
    run('b', 30, { status: 'running', stages: { build: 'done', dev: 'done', 'open-h': 'done', uat: 'done', approval: 'waiting', prod: 'waiting' }, awaitingApproval: 'approval' }),
    run('c', 5, { status: 'running', stages: { build: 'done', dev: 'running', 'open-h': 'waiting' } }),
  ];

  it('agrupa por projeto, o mais recente primeiro, e as que nunca rodaram ficam à parte', () => {
    const groups = pipelineBoard(pipelines, knownRuns(runs));
    expect(groups.map((group) => group.project)).toEqual(['Transferências', 'Pagamentos']);
    expect(groups[1]!.rows.map((row) => row.pipeline.id)).toEqual(['a', 'b']);
    expect(groups[1]!.never.map((row) => row.pipeline.id)).toEqual(['nunca']);
  });

  it('diz em qual etapa cada uma parou: a que falhou, a que espera aprovação, a que está rodando, a última feita', () => {
    const sorted = knownRuns(runs);
    expect(rowOf(pipelines[0]!, sorted)).toMatchObject({ state: 'failed', stoppedAt: { id: 'open-h' } });
    expect(rowOf(pipelines[1]!, sorted)).toMatchObject({ state: 'approval', stoppedAt: { id: 'approval' } });
    expect(rowOf(pipelines[2]!, sorted)).toMatchObject({ state: 'running', stoppedAt: { id: 'dev' } });
    expect(stoppedAt(pipelines[0]!, run('a', 1))?.id).toBe('dev');
    expect(rowOf(pipelines[3]!, sorted).state).toBe('never');
  });

  it('procura por nome ou branch e filtra pelo estado', () => {
    const sorted = knownRuns(runs);
    expect(pipelineBoard(pipelines, sorted, { filter: 'attention' }).flatMap((group) => group.rows.map((row) => row.pipeline.id))).toEqual(['a', 'b']);
    expect(pipelineBoard(pipelines, sorted, { filter: 'running' }).flatMap((group) => group.rows.map((row) => row.pipeline.id))).toEqual(['c', 'b']);
    expect(pipelineBoard(pipelines, sorted, { query: 'nun' }).flatMap((group) => group.never.map((row) => row.pipeline.id))).toEqual(['nunca']);
    expect(boardCounts(pipelines, sorted)).toEqual({ all: 4, attention: 2, running: 2, failed: 1 });
  });

  it('uma execução que o Maestro começou não aparece duas vezes', () => {
    const mine = run('a', 10, { id: 'run-9', azureRunId: 77, taskId: 't-1' });
    const azure = run('a', 10, { id: 'az-run-77', azureRunId: 77 });
    expect(knownRuns([mine], [azure]).map((each) => each.id)).toEqual(['run-9']);
  });

  it('lê do Azure o stage parado numa aprovação e a execução cancelada', () => {
    const waiting = runStateOf(
      { status: 'inProgress' },
      [
        { id: 's1', type: 'Stage', identifier: 'deploy_uat', state: 'completed', result: 'succeeded' },
        { id: 's2', type: 'Stage', identifier: 'approval', state: 'pending' },
        { id: 'c1', parentId: 's2', type: 'Checkpoint', state: 'inProgress' },
        { id: 'c2', parentId: 'c1', type: 'Checkpoint.Approval', state: 'inProgress' },
      ],
      'u',
    );
    expect(waiting).toMatchObject({ status: 'running', awaiting: 'approval', stages: { deploy_uat: 'done', approval: 'waiting' } });
    expect(runStateOf({ status: 'completed', result: 'canceled' }, [], 'u')).toMatchObject({ status: 'failed', canceled: true });
  });
});

describe('as execuções lidas do Azure', () => {
  const fakes = (): Services => createFakeServices({ delayMs: 0, projects: () => buildSampleSnapshot(NOW).azureProjects });

  it('lê as de todo mundo, a linha do tempo só da mais recente, e não relê uma que já terminou', async () => {
    const services = fakes();
    const timeline = vi.spyOn(services.azure!, 'pipelineRun').mockResolvedValue({ status: 'failed', stages: { build_and_publish: 'done', deploy_dev: 'failed' }, url: 'u' });
    let snapshot: Snapshot = { ...buildSampleSnapshot(NOW), pipelineRuns: undefined };
    const actions = pipelineHistoryActions({ read: () => snapshot, write: (next) => (snapshot = next), context: () => ({ now: NOW.toISOString(), newId: (p) => `${p}-1` }), services });
    await actions.refreshPipelineRuns();

    const runs = snapshot.pipelineRuns!.runs;
    const lambda = runs.filter((each) => each.pipelineId === 'portal-notificacoes-lambda');
    expect(lambda).toHaveLength(3);
    expect(lambda[0]).toMatchObject({ startedBy: 'Marina Duarte', status: 'failed', stages: { build: 'done', dev: 'failed' } });
    expect(lambda[1]!.stages).toEqual({});
    // Uma por pipeline que já rodou (as que nunca rodaram não têm execução para ler).
    const latest = new Set(runs.map((each) => each.pipelineId)).size;
    expect(timeline).toHaveBeenCalledTimes(latest);

    // Lida de novo: só as que ainda estão rodando voltam à linha do tempo.
    await actions.refreshPipelineRuns();
    expect(timeline.mock.calls.length).toBeLessThan(latest * 2);
  });
});
