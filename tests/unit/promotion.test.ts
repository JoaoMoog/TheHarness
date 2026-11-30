import { describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@shared/api';
import type { Pipeline } from '@shared/domain';
import { promotionActions } from '@shared/engine/promotion';
import type { Services } from '@shared/engine/services';
import { guessEnvironmentBranches, guessStage, runStateOf, stagesInYaml, stagesToSkipFor } from '@shared/rules/pipeline';
import { nextAction } from '@shared/rules/route';
import { createFakeServices } from '@shared/sample/fake-services';
import { buildSampleSnapshot } from '@shared/sample/snapshot';

const NOW = new Date(2026, 10, 25, 9, 30);

/** A tarefa 4521 corrigida numa branch, ainda sem subir para lugar nenhum. */
function fixed(snapshot: Snapshot): Snapshot {
  return {
    ...snapshot,
    // Sem branches de ambiente ditas: o app as acha pelos nomes.
    repositories: snapshot.repositories.map((repository) => ({ ...repository, environmentBranches: { dev: '', hml: '', prod: '' } })),
    pipelines: [],
    tasks: snapshot.tasks.map((task) =>
      task.id === 't-4521'
        ? {
            ...task,
            stage: 'doing' as const,
            review: { status: 'none' as const },
            repositories: [{ repositoryId: 'portal-api', branch: 'fix/4521-20261125', unsentChanges: 0, changedFiles: 2 }],
            promotions: { dev: { status: 'not-started' as const }, hml: { status: 'not-started' as const }, prod: { status: 'not-started' as const } },
          }
        : task,
    ),
  };
}

function host(services: Services, start: Snapshot = fixed(buildSampleSnapshot(NOW)), at: () => Date = () => NOW) {
  let snapshot = start;
  const actions = promotionActions({
    read: () => snapshot,
    write: (next) => {
      snapshot = next;
    },
    context: () => ({ now: at().toISOString(), newId: (prefix) => `${prefix}-new` }),
    services,
  });
  return { actions, get: () => snapshot, task: () => snapshot.tasks.find((task) => task.id === 't-4521')! };
}

const fakes = (extra: Partial<Parameters<typeof createFakeServices>[0]> = {}): Services =>
  createFakeServices({ delayMs: 0, projects: () => buildSampleSnapshot(NOW).azureProjects, ...extra });

describe('a subida para desenvolvimento e homologação', () => {
  it('acha as pipelines e as branches de cada ambiente sozinho', async () => {
    const app = host(fakes());
    await app.actions.findPipelines();
    const api = app.get().repositories.find((repository) => repository.id === 'portal-api');
    expect(api?.environmentBranches).toEqual({ dev: 'develop', hml: 'homologation', prod: 'main' });
    const pipeline = app.get().pipelines.find((candidate) => candidate.repositoryId === 'portal-api');
    expect(pipeline).toMatchObject({ azureId: expect.any(Number), azureProject: 'Pagamentos MM' });
    expect(pipeline?.stages.map((stage) => [stage.technicalName, stage.kind, stage.environment ?? null])).toEqual([
      ['Build', 'build', null],
      ['Testes', 'test', null],
      ['DeployDev', 'deploy', 'dev'],
      ['DeployHml', 'deploy', 'hml'],
      ['DeployPrd', 'deploy', 'prod'],
    ]);
    expect(app.get().systems.find((system) => system.repositoryIds.includes('portal-api'))?.pipelineIds).toContain(pipeline?.id);
  });

  it('dev: pull request que junta sozinho; juntado, a pipeline roda só o build e o deploy em dev', async () => {
    const services = fakes();
    const run = vi.spyOn(services.azure!, 'runPipeline');
    const created = vi.spyOn(services.azure!, 'createPullRequest');
    const app = host(services);
    await app.actions.findPipelines();
    await app.actions.promote({ taskId: 't-4521', environment: 'dev' });
    expect(created).toHaveBeenCalledWith('https://dev.azure.com/empresa', 'Pagamentos MM', 'portal-api', expect.objectContaining({ source: 'fix/4521-20261125', target: 'develop', autoComplete: true, workItemId: 4521 }));
    expect(app.task().promotions.dev).toMatchObject({ status: 'pr-open', pullRequests: [{ repository: 'portal-api', id: expect.any(Number) }] });

    await app.actions.tick();
    expect(run).toHaveBeenCalledWith('https://dev.azure.com/empresa', 'Pagamentos MM', expect.any(Number), { branch: 'develop', stagesToSkip: ['Testes', 'DeployHml', 'DeployPrd'] });
    expect(app.task().promotions.dev.status).toBe('pipeline-running');
    const runId = app.task().promotions.dev.runIds?.[0];
    expect(app.get().runs.find((each) => each.id === runId)).toMatchObject({ status: 'running', taskId: 't-4521', branch: 'develop' });

    await app.actions.tick();
    await app.actions.tick();
    expect(app.task().promotions.dev.status).toBe('live');
    expect(app.task().history[0]?.text).toBe('No ar em Desenvolvimento.');
    expect(app.get().runs.find((each) => each.id === runId)?.status).toBe('succeeded');
  });

  it('homologação roda o fluxo todo até o deploy nela, testes inclusive', async () => {
    const services = fakes();
    const run = vi.spyOn(services.azure!, 'runPipeline');
    const app = host(services);
    await app.actions.findPipelines();
    await app.actions.promote({ taskId: 't-4521', environment: 'hml' });
    await app.actions.tick();
    expect(run).toHaveBeenCalledWith('https://dev.azure.com/empresa', 'Pagamentos MM', expect.any(Number), { branch: 'homologation', stagesToSkip: ['DeployPrd'] });
  });

  it('agendada, começa sozinha na hora marcada', async () => {
    let at = NOW;
    const app = host(fakes(), undefined, () => at);
    await app.actions.findPipelines();
    await app.actions.promote({ taskId: 't-4521', environment: 'dev', scheduledFor: new Date(2026, 10, 25, 18, 0).toISOString() });
    await app.actions.tick();
    expect(app.task().promotions.dev.status).toBe('scheduled');
    at = new Date(2026, 10, 25, 18, 1);
    await app.actions.tick();
    expect(app.task().promotions.dev.status).toBe('pr-open');
  });

  it('diz o que faltou: branch do ambiente, pull request abandonado, pipeline que falhou', async () => {
    const noBranches = host(fakes());
    await noBranches.actions.promote({ taskId: 't-4521', environment: 'dev' });
    expect(noBranches.task().promotions.dev).toMatchObject({ status: 'not-started', problem: expect.stringContaining('não tem a branch de Desenvolvimento') });

    const abandoned = host(fakes({ pullRequestStatus: 'abandoned' }));
    await abandoned.actions.findPipelines();
    await abandoned.actions.promote({ taskId: 't-4521', environment: 'dev' });
    await abandoned.actions.tick();
    expect(abandoned.task().promotions.dev).toMatchObject({ status: 'not-started', problem: 'O pull request foi abandonado no Azure DevOps.' });

    const failing = host(fakes({ pipelineFails: true }));
    await failing.actions.findPipelines();
    await failing.actions.promote({ taskId: 't-4521', environment: 'dev' });
    for (let index = 0; index < 3; index++) await failing.actions.tick();
    expect(failing.task().promotions.dev.status).toBe('pipeline-failed');
  });

  it('produção não sobe por aqui: é a Subida, com o de acordo do cliente', async () => {
    const app = host(fakes());
    await expect(app.actions.promote({ taskId: 't-4521', environment: 'prod' })).rejects.toThrow();
  });
});

describe('o caminho da tarefa no app de verdade', () => {
  it('sem revisor nem redator, vai da correção direto para a subida; produção é com a Subida', () => {
    const task = fixed(buildSampleSnapshot(NOW)).tasks.find((each) => each.id === 't-4521')!;
    const real = { review: false, writer: false, releaseForProd: true };
    expect(nextAction(task)).toEqual({ kind: 'request-review' });
    expect(nextAction(task, real)).toEqual({ kind: 'promote', environment: 'dev' });
    const inHml = { ...task, promotions: { dev: { status: 'live' as const }, hml: { status: 'live' as const }, prod: { status: 'not-started' as const } } };
    // O de acordo (do cliente ou do dev) é pedido na própria Subida.
    expect(nextAction(inHml, real)).toEqual({ kind: 'release' });
    expect(nextAction(inHml, { ...real, releaseForProd: false })).toEqual({ kind: 'wait-client' });
  });
});

describe('as regras das pipelines do Azure', () => {
  it('lê os stages de um YAML, com o nome de exibição', () => {
    const yaml = [
      'trigger: none',
      'stages:',
      '- stage: Build',
      '  displayName: Compilar',
      '  jobs:',
      '  - job: A',
      '    displayName: não é do stage',
      '- stage: "Deploy_DEV"',
      '  dependsOn: Build',
      '- stage: DeployPRD # produção',
      '  displayName: \'Deploy Produção\'',
      'variables:',
      '  a: 1',
    ].join('\n');
    expect(stagesInYaml(yaml)).toEqual([{ name: 'Build', displayName: 'Compilar' }, { name: 'Deploy_DEV' }, { name: 'DeployPRD', displayName: 'Deploy Produção' }]);
  });

  it('adivinha o que cada stage é pelo nome', () => {
    expect(guessStage({ name: 'Build' })).toEqual({ kind: 'build' });
    expect(guessStage({ name: 'UnitTests' })).toEqual({ kind: 'test' });
    expect(guessStage({ name: 'Deploy_DEV' })).toEqual({ kind: 'deploy', environment: 'dev' });
    expect(guessStage({ name: 'Stage3', displayName: 'Publicar em Homologação' })).toEqual({ kind: 'deploy', environment: 'hml' });
    expect(guessStage({ name: 'DeployPRD' })).toEqual({ kind: 'deploy', environment: 'prod' });
    expect(guessStage({ name: 'ReleaseProduction' })).toEqual({ kind: 'deploy', environment: 'prod' });
  });

  it('dev pula testes e outros ambientes antes dele; homologação só o que vem depois', () => {
    const pipeline: Pipeline = {
      id: 'p',
      name: 'p',
      systemId: 's',
      repositoryId: 'r',
      azureProject: 'P',
      explanation: '',
      stages: [
        { id: 'b', technicalName: 'Build', label: 'Build', kind: 'build' },
        { id: 't', technicalName: 'Tests', label: 'Tests', kind: 'test' },
        { id: 'd', technicalName: 'Dev', label: 'Dev', kind: 'deploy', environment: 'dev' },
        { id: 'h', technicalName: 'Hml', label: 'Hml', kind: 'deploy', environment: 'hml' },
        { id: 'p', technicalName: 'Prd', label: 'Prd', kind: 'deploy', environment: 'prod' },
      ],
    };
    expect(stagesToSkipFor(pipeline, 'dev', { onlyBuildAndDeploy: true })).toEqual(['Tests', 'Hml', 'Prd']);
    expect(stagesToSkipFor(pipeline, 'hml')).toEqual(['Prd']);
    expect(stagesToSkipFor({ ...pipeline, stages: pipeline.stages.slice(0, 2) }, 'dev')).toBeNull();
  });

  it('acha as branches de cada ambiente, sem mudar o que a pessoa disse', () => {
    expect(guessEnvironmentBranches(['main', 'develop', 'homolog'], 'main', { dev: '', hml: '', prod: '' })).toEqual({ dev: 'develop', hml: 'homolog', prod: 'main' });
    expect(guessEnvironmentBranches(['master', 'dev'], 'master', { dev: '', hml: 'qa', prod: '' })).toEqual({ dev: 'dev', hml: 'qa', prod: 'master' });
  });

  it('lê uma execução do Azure stage por stage', () => {
    const state = runStateOf(
      { status: 'completed', result: 'failed' },
      [
        { type: 'Stage', identifier: 'Build', state: 'completed', result: 'succeeded' },
        { type: 'Stage', identifier: 'Dev', state: 'completed', result: 'failed' },
        { type: 'Stage', identifier: 'Prd', state: 'completed', result: 'skipped' },
        { type: 'Job', identifier: 'x', state: 'completed', result: 'failed' },
      ],
      'u',
    );
    expect(state).toEqual({ status: 'failed', stages: { Build: 'done', Dev: 'failed', Prd: 'skipped' }, url: 'u' });
  });
});
