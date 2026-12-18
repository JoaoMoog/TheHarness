import { describe, expect, it } from 'vitest';
import type { MaestroApi } from '@shared/contracts/api';
import type { Pipeline, Task } from '@shared/domain/model';
import { createSampleApi } from '@shared/adapters/sample/api';
import {
  devAddresses,
  devCheckByRules,
  devStageOf,
  laneCounts,
  lanesOf,
  newLane,
  pipelinesState,
  readDevCheckAnswer,
  readLane,
  redoFrom,
  stationLooks,
  suggestPipelines,
} from '@shared/domain/ai/esteira';
import { migrate } from '@shared/application/persisted';
import { t } from '@shared/presentation/textos';

const NOW = new Date(2026, 11, 18, 14, 0);

const pipeline = (id: string, repositoryId: string, name: string, dev = true): Pipeline => ({
  id,
  azureId: 1,
  name,
  systemId: 's',
  repositoryId,
  azureProject: 'P',
  explanation: '',
  stages: [{ id: 'build', technicalName: 'Build', label: 'Build', kind: 'build' }, ...(dev ? [{ id: 'dev', technicalName: 'Deploy_DEV', label: 'Dev', kind: 'deploy' as const, environment: 'dev' as const }] : [])],
});

describe('esteira: regras', () => {
  it('as estações já passadas viram tique, a da vez tem o mascote, a pipeline pulada vira traço', () => {
    const lane = { ...newLane({ batchId: 'b', now: NOW.toISOString() }), station: 'dev-test' as const, status: 'working' as const };
    expect(stationLooks(lane)).toEqual({ plan: 'done', code: 'done', send: 'done', pipeline: 'skipped', 'dev-test': 'here', staging: 'next' });
    expect(stationLooks({ ...lane, pipelines: [{ repositoryId: 'r', pipelineId: 'p' }] }).pipeline).toBe('done');
  });

  it('sugere a pipeline do repositório que chega na dev, a mais usada, do sistema da tarefa', () => {
    const pipelines = [pipeline('a', 'r1', 'portal-api-ci-longo'), pipeline('b', 'r1', 'portal-api'), pipeline('c', 'r1', 'sem-dev', false), pipeline('d', 'r2', 'web')];
    expect(suggestPipelines({ pipelines, runs: [] }, ['r1', 'r2', 'r3'])).toEqual([
      { repositoryId: 'r1', pipelineId: 'b', suggested: true },
      { repositoryId: 'r2', pipelineId: 'd', suggested: true },
    ]);
    // A que mais rodou até a dev passa na frente do nome curto.
    expect(suggestPipelines({ pipelines, runs: [{ pipelineId: 'a', upToStageId: 'dev' }] }, ['r1'])[0]!.pipelineId).toBe('a');
    expect(devStageOf(pipelines[0]!)).toBe('dev');
  });

  it('a pipeline: nada rodou, rodando, falhou ou passou', () => {
    const lane = { pipelines: [{ repositoryId: 'r', pipelineId: 'p', runId: 'x' }, { repositoryId: 's', pipelineId: 'q', runId: 'y' }] };
    expect(pipelinesState({ pipelines: [] }, [])).toBe('none');
    expect(pipelinesState(lane, [{ id: 'x', status: 'succeeded' }])).toBe('running');
    expect(pipelinesState(lane, [{ id: 'x', status: 'succeeded' }, { id: 'y', status: 'failed' }])).toBe('failed');
    expect(pipelinesState(lane, [{ id: 'x', status: 'succeeded' }, { id: 'y', status: 'succeeded' }])).toBe('succeeded');
  });

  it('a dev: endereços conferidos, a regra sem IA nunca diz que passou, a resposta da IA é conferida', () => {
    expect(devAddresses('https://dev.a.com, http://b ; javascript:alert(1)\nftp://x')).toEqual(['https://dev.a.com', 'http://b']);
    expect(devCheckByRules([{ url: 'u', status: 200 }], t.esteira.devRules).verdict).toBe('unsure');
    expect(devCheckByRules([{ url: 'u', status: 0 }], t.esteira.devRules).verdict).toBe('fail');
    expect(readDevCheckAnswer('{"verdict":"maybe","summary":"x","checks":[]}')).toBeNull();
    const read = readDevCheckAnswer('ok: {"verdict":"fail","summary":"  O total  errado ","checks":[{"text":"Total","ok":false},{"text":"","ok":true},{"text":"Lista","ok":"sim"}]}');
    expect(read).toEqual({ verdict: 'fail', summary: 'O total errado', checks: [{ text: 'Total', ok: false }, { text: 'Lista', ok: null }] });
    expect(redoFrom({ ...read!, checks: read!.checks })).toEqual(['Total']);
  });

  it('o arquivo: quem trabalhava quando o app fechou volta como parado; o resto fica como estava', () => {
    const at = NOW.toISOString();
    expect(readLane({ batchId: 'b', startedAt: at, station: 'code', status: 'working', pipelines: [] }, 'fechou')).toMatchObject({ status: 'failed', note: 'fechou' });
    expect(readLane({ batchId: 'b', startedAt: at, station: 'send', status: 'waiting', pipelines: [{ repositoryId: 'r', pipelineId: 'p' }, { nada: 1 }], requestId: 'q' }, 'x')).toMatchObject({ status: 'waiting', requestId: 'q', pipelines: [{ repositoryId: 'r', pipelineId: 'p' }] });
    expect(readLane({ station: 'voar' }, 'x')).toBeUndefined();
  });

  it('a ordem da tela: a sua vez primeiro; a pronta some depois de um tempo', () => {
    const at = NOW.toISOString();
    const task = (id: string, lane: Partial<NonNullable<Task['lane']>>): Task => ({ id, title: id, lane: { ...newLane({ batchId: 'b', now: at }), ...lane } }) as Task;
    const tasks = [task('a', { status: 'working' }), task('b', { status: 'waiting' }), task('c', { status: 'done', finishedAt: '2026-12-01T00:00:00Z' }), task('d', { status: 'stopped' })];
    expect(lanesOf(tasks, { now: at }).map((each) => each.id)).toEqual(['b', 'a']);
    expect(laneCounts(tasks)).toEqual({ moving: 1, needsMe: 1, done: 1 });
  });
});

/** Espera a esteira chegar onde o teste quer (o exemplo roda os agentes de mentira sem demora). */
async function until(api: MaestroApi, check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i += 1) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`a esteira não chegou: ${what} (${JSON.stringify(api.getSnapshot().tasks.filter((task) => task.lane).map((task) => [task.id, task.lane?.station, task.lane?.status, task.lane?.note]))})`);
}

describe('esteira: andando de verdade (com os agentes de mentira)', () => {
  it('planeja e codifica sem enviar; o ok envia, roda a pipeline da dev, confere a dev e espera a homologação', async () => {
    const api = createSampleApi({ now: () => NOW, agentDelayMs: 0, stageDelayMs: 0 });
    const lane = (id: string) => api.getSnapshot().tasks.find((task) => task.id === id)!.lane;
    const candidates = api.getSnapshot().tasks.filter((task) => task.stage !== 'done' && !task.archivedAt && task.systemId && api.getSnapshot().systems.find((s) => s.id === task.systemId)?.aiAllowed && !task.fix && task.repositories.length === 0);
    const id = candidates[0]!.id;
    const systemId = candidates[0]!.systemId!;
    await api.saveSettings({ devUrls: { [systemId]: 'https://dev.portal.exemplo' } });
    const pushesBefore = api.getSnapshot().tasks.find((task) => task.id === id)!.fix;
    expect(pushesBefore).toBeUndefined();

    await api.startLanes({ taskIds: [id] });
    expect(lane(id)).toMatchObject({ batchId: expect.any(String) });
    // Planejou e codificou: o código ficou aqui, e o envio espera o ok.
    await until(api, () => lane(id)?.station === 'send', 'enviar');
    const task = api.getSnapshot().tasks.find((each) => each.id === id)!;
    expect(task.fix?.held?.length).toBeGreaterThan(0);
    expect(task.fix?.branches.every((branch) => !branch.pullRequest)).toBe(true);
    const request = api.getSnapshot().chatRequests?.find((each) => each.id === lane(id)?.requestId);
    expect(request).toMatchObject({ kind: 'lane-send', status: 'waiting', origin: 'esteira' });

    // O ok: envia (PR rascunho), roda a pipeline e confere a dev.
    await api.approveChatRequest(request!.id);
    await until(api, () => lane(id)?.station === 'staging', 'homologação');
    const after = api.getSnapshot().tasks.find((each) => each.id === id)!;
    expect(after.fix?.held).toBeUndefined();
    expect(after.lane).toMatchObject({ status: 'waiting', devTest: { verdict: 'pass', by: 'ai' } });
    if (after.lane!.pipelines.length > 0) expect(api.getSnapshot().runs.some((run) => run.id === after.lane!.pipelines[0]!.runId)).toBe(true);
  });

  it('recusar o envio para a pista; tirar da esteira para tudo', async () => {
    const api = createSampleApi({ now: () => NOW, agentDelayMs: 0, stageDelayMs: 0 });
    const lane = (id: string) => api.getSnapshot().tasks.find((task) => task.id === id)!.lane;
    const candidates = api.getSnapshot().tasks.filter((task) => task.stage !== 'done' && !task.archivedAt && api.getSnapshot().systems.find((s) => s.id === task.systemId)?.aiAllowed && !task.fix && task.repositories.length === 0);
    const [a, b] = [candidates[0]!.id, candidates[1]!.id];
    await api.startLanes({ taskIds: [a, b] });
    await until(api, () => lane(a)?.station === 'send' && lane(b)?.station === 'send', 'as duas no enviar');
    // As duas pedem o ok no mesmo lote.
    const requests = api.getSnapshot().chatRequests!.filter((each) => each.kind === 'lane-send' && each.status === 'waiting');
    expect(new Set(requests.map((each) => each.batch?.id)).size).toBe(1);
    await api.refuseChatRequest(lane(a)!.requestId!);
    await until(api, () => lane(a)?.status === 'failed', 'recusada');
    expect(lane(a)?.note).toBe(t.esteira.notes.refused);
    await api.laneAction(b, 'stop');
    expect(lane(b)?.status).toBe('stopped');
    expect(api.getSnapshot().chatRequests!.find((each) => each.id === lane(b)!.requestId)?.status).toBe('refused');
  });

  it('o arquivo guarda a pista e o endereço da dev', () => {
    const at = NOW.toISOString();
    const api = createSampleApi({ now: () => NOW });
    const snapshot = api.getSnapshot();
    const id = snapshot.tasks[0]!.id;
    const stored = JSON.parse(JSON.stringify({ ...snapshot, settings: { ...snapshot.settings, devUrls: { s1: 'https://dev.x', s2: 'nada' } }, tasks: snapshot.tasks.map((task) => (task.id === id ? { ...task, lane: { ...newLane({ batchId: 'b', now: at }), status: 'waiting', station: 'staging' } } : task)) }));
    const back = migrate({ ...stored, version: 5 });
    expect(back.settings.devUrls).toEqual({ s1: 'https://dev.x' });
    expect(back.tasks.find((task) => task.id === id)?.lane).toMatchObject({ station: 'staging', status: 'waiting' });
  });
});
