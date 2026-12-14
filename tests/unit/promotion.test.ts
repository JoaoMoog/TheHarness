import { forApproval } from '@shared/domain/control/room';
import { describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { Pipeline } from '@shared/domain/model';
import { promotionActions } from '@shared/application/delivery/promotion';
import type { Services } from '@shared/application/ports';
import { guessEnvironmentBranches, guessStage, runStateOf, stagesInYaml, stagesToSkipFor } from '@shared/domain/delivery/pipeline';
import { buildOverview } from '@shared/domain/tasks/overview';
import { nextAction } from '@shared/domain/tasks/route';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';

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

/** Com a revisão da IA desligada em Administração. */
const reviewOff = (snapshot: Snapshot): Snapshot => withReview(snapshot, 'desligada');
function withReview(snapshot: Snapshot, value: string): Snapshot {
  return { ...snapshot, variables: [...snapshot.variables.filter((variable) => variable.name !== 'REVISAO_IA'), { name: 'REVISAO_IA', value, set: true, source: 'you' }] };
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
    const app = host(services, reviewOff(fixed(buildSampleSnapshot(NOW))));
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

  it('o pull request para dev sai com o texto escrito pela IA a partir do diff, o card ligado e quem costuma revisar ali', async () => {
    const services = fakes();
    const created = vi.spyOn(services.azure!, 'createPullRequest');
    const describe = vi.spyOn(services.ai!, 'describePullRequest');
    const app = host(services, reviewOff(fixed(buildSampleSnapshot(NOW))));
    await app.actions.findPipelines();
    await app.actions.promote({ taskId: 't-4521', environment: 'dev' });
    expect(describe).toHaveBeenCalledWith(
      expect.objectContaining({ repository: 'portal-api', source: 'fix/4521-20261125', target: 'develop', files: expect.arrayContaining(['src/Pedidos/Validacao.cs']), diff: expect.stringContaining('desconto') }),
      expect.anything(),
    );
    const input = created.mock.calls[0]![3];
    const task = app.task();
    expect(input.title).toBe(`#4521 ${task.title}`);
    expect(input.description).toContain('## O que muda');
    expect(input.description).toContain('Texto escrito pela IA');
    expect(input).toMatchObject({ workItemId: 4521, reviewers: ['u-ana', 'u-rafael'] });
    expect(task.history[0]?.text).toContain('Revisão sugerida a Ana Souza e Rafael Nunes.');

    // Homologação continua com o texto simples, sem sugerir ninguém.
    await app.actions.promote({ taskId: 't-4521', environment: 'hml' });
    expect(created.mock.calls[1]![3]).not.toHaveProperty('reviewers');
    expect(created.mock.calls[1]![3].title).toContain('→ Homologação');
  });

  it('sem a IA liberada, o pull request para dev leva o resumo e os critérios de aceite da tarefa', async () => {
    const services = fakes();
    const created = vi.spyOn(services.azure!, 'createPullRequest');
    const describe = vi.spyOn(services.ai!, 'describePullRequest');
    const snapshot = reviewOff(fixed(buildSampleSnapshot(NOW)));
    const app = host(services, { ...snapshot, systems: snapshot.systems.map((system) => ({ ...system, aiAllowed: false })) });
    await app.actions.findPipelines();
    await app.actions.promote({ taskId: 't-4521', environment: 'dev' });
    expect(describe).not.toHaveBeenCalled();
    const input = created.mock.calls[0]![3];
    const task = app.task();
    expect(input.title).toBe(`#4521 ${task.title} → Desenvolvimento`);
    expect(input.description).toContain('## Como testar');
    expect(input.description).toContain(`- ${task.acceptance[0]}`);
  });

  it('com a lista de pronto bloqueando, a homologação automática espera e diz o que falta', async () => {
    const base = reviewOff(fixed(buildSampleSnapshot(NOW)));
    const held = host(fakes(), {
      ...base,
      variables: [...base.variables.filter((v) => v.name !== 'PRONTO_ANTES_HML'), { name: 'HML_AUTOMATICO', value: 'fazer', set: true, source: 'you' }],
    });
    await held.actions.findPipelines();
    await held.actions.promote({ taskId: 't-4521', environment: 'dev' });
    await held.actions.tick();
    await held.actions.tick();
    await held.actions.tick();
    expect(held.task().promotions.dev.status).toBe('live');
    expect(held.task().promotions.hml.status).toBe('not-started');
    expect(held.task().history[0]?.text).toMatch(/esperou a lista de pronto\. Falta: /);
  });

  it('build de dev verde: com HML_AUTOMATICO=fazer, homologação começa sozinha; com "propor", a Hoje oferece', async () => {
    const services = fakes();
    const created = vi.spyOn(services.azure!, 'createPullRequest');
    const base = reviewOff(fixed(buildSampleSnapshot(NOW)));
    const doIt = host(services, {
      ...base,
      variables: [
        ...base.variables.filter((variable) => variable.name !== 'PRONTO_ANTES_HML'),
        { name: 'HML_AUTOMATICO', value: 'fazer', set: true, source: 'you' },
        { name: 'PRONTO_ANTES_HML', value: 'desligado', set: true, source: 'you' },
      ],
    });
    await doIt.actions.findPipelines();
    await doIt.actions.promote({ taskId: 't-4521', environment: 'dev' });
    await doIt.actions.tick();
    await doIt.actions.tick();
    await doIt.actions.tick();
    expect(doIt.task().promotions.dev.status).toBe('live');
    expect(created).toHaveBeenLastCalledWith(expect.any(String), expect.any(String), 'portal-api', expect.objectContaining({ target: 'homologation' }));
    expect(doIt.task().promotions.hml.status).not.toBe('not-started');
    expect(doIt.task().history.map((entry) => entry.text)).toContain('O build de Desenvolvimento passou: subindo para Homologação sozinho (HML_AUTOMATICO=fazer).');

    const propose = host(fakes(), base);
    await propose.actions.findPipelines();
    await propose.actions.promote({ taskId: 't-4521', environment: 'dev' });
    await propose.actions.tick();
    await propose.actions.tick();
    await propose.actions.tick();
    expect(propose.task().promotions.hml.status).toBe('not-started');
    expect(buildOverview(propose.get(), NOW, null).attention).toContainEqual({ kind: 'homologation-ready', severity: 'today', taskId: 't-4521' });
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
    expect(app.task().promotions.dev.status).toBe('reviewing');
    await app.actions.idle();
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

  it('uma execução que falhou é explicada pela IA sozinha, com o passo e o fim do log', async () => {
    const services = fakes({ pipelineFails: true });
    const explain = vi.spyOn(services.ai!, 'explainFailure');
    const app = host(services, reviewOff(fixed(buildSampleSnapshot(NOW))));
    await app.actions.findPipelines();
    await app.actions.promote({ taskId: 't-4521', environment: 'dev' });
    for (let index = 0; index < 3; index++) await app.actions.tick();
    await vi.waitFor(() => expect(app.get().runs.find((run) => run.taskId === 't-4521' && run.status === 'failed')?.failure?.status).toBe('done'));
    const run = app.get().runs.find((each) => each.taskId === 't-4521' && each.status === 'failed')!;
    expect(run.failure).toMatchObject({ step: 'dotnet test', cause: 'test', summary: 'O teste ValidaLimiteNoturno falhou: esperava 1000 e veio 500' });
    expect(run.failure?.log).toContain('   Assert.Equal() Failure: Expected: 1000, Actual: 500');
    // Vai só o log e a tarefa: nenhum código.
    expect(explain).toHaveBeenCalledTimes(1);
    expect(explain.mock.calls[0]![0]).toMatchObject({ step: 'dotnet test', stage: 'Testes', task: { title: 'Limite do PIX por horário' } });
    // Uma conferida a mais não pede de novo.
    await app.actions.refreshRun(run.id);
    expect(explain).toHaveBeenCalledTimes(1);
  });

  it('explicada a falha, o agente que corrige o build fica sabendo, uma vez só', async () => {
    let snapshot = reviewOff(fixed(buildSampleSnapshot(NOW)));
    const explained: string[] = [];
    const actions = promotionActions({
      read: () => snapshot,
      write: (next) => {
        snapshot = next;
      },
      context: () => ({ now: NOW.toISOString(), newId: (prefix) => `${prefix}-new` }),
      services: fakes({ pipelineFails: true }),
      failureExplained: (runId) => explained.push(runId),
    });
    await actions.findPipelines();
    await actions.promote({ taskId: 't-4521', environment: 'dev' });
    for (let index = 0; index < 3; index++) await actions.tick();
    await vi.waitFor(() => expect(explained).toHaveLength(1));
    const failed = snapshot.runs.find((run) => run.taskId === 't-4521' && run.status === 'failed')!;
    expect(explained).toEqual([failed.id]);
    await actions.refreshRun(failed.id);
    expect(explained).toHaveLength(1);
  });

  it('quebrou por instabilidade, sem a pessoa liberar: não roda sozinha, pede aprovação, e roda quando ela aprova', async () => {
    const services = fakes({ pipelineFails: true });
    vi.spyOn(services.ai!, 'explainFailure').mockResolvedValue({ answer: JSON.stringify({ summary: 'O agente caiu no meio do build', cause: 'infra', suggestion: 'Rodar de novo.' }), credits: 0.3, model: 'm' });
    const started = vi.spyOn(services.azure!, 'runPipeline');
    const app = host(services, reviewOff(fixed(buildSampleSnapshot(NOW))));
    await app.actions.findPipelines();
    await app.actions.promote({ taskId: 't-4521', environment: 'dev' });
    for (let index = 0; index < 3; index++) await app.actions.tick();
    await vi.waitFor(() => expect(app.get().runs.find((run) => run.status === 'failed')?.failure?.status).toBe('done'));
    expect(started).toHaveBeenCalledTimes(1);
    const proposal = forApproval(app.get(), NOW, null).find((item) => item.kind === 'flaky');
    expect(proposal).toMatchObject({ kind: 'flaky', task: { id: 't-4521' } });
    await app.actions.retryFlakyRun(proposal!.kind === 'flaky' ? proposal!.runId : '');
    expect(started).toHaveBeenCalledTimes(2);
    expect(app.get().runs.some((run) => run.retryOf)).toBe(true);
    expect(forApproval(app.get(), NOW, null).some((item) => item.kind === 'flaky')).toBe(false);
  });

  it('quebrou por instabilidade, com "fazer" escolhido: roda de novo uma vez sozinha, com as mesmas etapas', async () => {
    const services = fakes({ pipelineFails: true });
    vi.spyOn(services.ai!, 'explainFailure').mockResolvedValue({ answer: JSON.stringify({ summary: 'O agente caiu no meio do build', cause: 'infra', suggestion: 'Rodar de novo.' }), credits: 0.3, model: 'm' });
    const started = vi.spyOn(services.azure!, 'runPipeline');
    const start = reviewOff(fixed(buildSampleSnapshot(NOW)));
    const app = host(services, { ...start, settings: { ...start.settings, agents: { flaky: 'fazer' } } });
    await app.actions.findPipelines();
    await app.actions.promote({ taskId: 't-4521', environment: 'dev' });
    for (let index = 0; index < 3; index++) await app.actions.tick();
    await vi.waitFor(() => expect(app.get().runs.some((run) => run.retryOf)).toBe(true));
    const retry = app.get().runs.find((run) => run.retryOf)!;
    const first = app.get().runs.find((run) => run.id === retry.retryOf)!;
    expect(first.autoRetryAt).toBeTruthy();
    expect(started).toHaveBeenCalledTimes(2);
    expect(started.mock.calls[1]![3]).toEqual(started.mock.calls[0]![3]);
    expect(app.task().promotions.dev.runIds).toContain(retry.id);
    expect(app.task().promotions.dev.runIds).not.toContain(first.id);
    // A repetição que falha de novo fica para a pessoa.
    for (let index = 0; index < 3; index++) await app.actions.tick();
    await vi.waitFor(() => expect(app.get().runs.find((run) => run.id === retry.id)?.failure?.status).toBe('done'));
    expect(app.get().runs.filter((run) => run.retryOf)).toHaveLength(1);
  });

  it('falha de código não roda de novo sozinha', async () => {
    const services = fakes({ pipelineFails: true });
    const started = vi.spyOn(services.azure!, 'runPipeline');
    const app = host(services, reviewOff(fixed(buildSampleSnapshot(NOW))));
    await app.actions.findPipelines();
    await app.actions.promote({ taskId: 't-4521', environment: 'dev' });
    for (let index = 0; index < 3; index++) await app.actions.tick();
    await vi.waitFor(() => expect(app.get().runs.find((run) => run.status === 'failed')?.failure?.status).toBe('done'));
    expect(started).toHaveBeenCalledTimes(1);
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

describe('a revisão da IA antes de juntar', () => {
  it('o pull request abre sem juntar sozinho, a IA revisa, comenta no Azure e só então ele junta sozinho', async () => {
    const services = fakes({ reviewVerdict: 'attention' });
    const created = vi.spyOn(services.azure!, 'createPullRequest');
    const autoComplete = vi.spyOn(services.azure!, 'setAutoComplete');
    const thread = vi.spyOn(services.azure!, 'pullRequestThread');
    const review = vi.spyOn(services.ai!, 'reviewChanges');
    const checkout = vi.spyOn(services.repos!, 'reviewCheckout');
    const app = host(services);
    await app.actions.findPipelines();
    await app.actions.promote({ taskId: 't-4521', environment: 'dev' });
    expect(created).toHaveBeenCalledWith(expect.any(String), 'Pagamentos MM', 'portal-api', expect.objectContaining({ autoComplete: false }));
    expect(app.task().promotions.dev.status).toBe('reviewing');
    expect(app.task().promotions.dev.aiReview).toMatchObject({ status: 'running' });

    await app.actions.idle();
    expect(checkout).toHaveBeenCalledWith(expect.objectContaining({ source: 'fix/4521-20261125', target: 'develop' }));
    expect(review.mock.calls[0]?.[0]).toMatchObject({
      environment: 'Desenvolvimento',
      repositories: [{ name: 'portal-api', branch: 'fix/4521-20261125', target: 'develop', files: expect.arrayContaining(['src/Pedidos/Validacao.cs']) }],
    });
    const [, project, repository, pullRequestId, comment] = thread.mock.calls[0]!;
    expect([project, repository, pullRequestId]).toEqual(['Pagamentos MM', 'portal-api', app.task().promotions.dev.pullRequests?.[0]?.id]);
    expect(comment.status).toBe('closed');
    expect(comment.text).toContain('Revisão da IA: Pontos de atenção');
    expect(comment.text).toContain('`src/Pedidos/Validacao.cs:41`');
    expect(autoComplete).toHaveBeenCalledTimes(1);
    expect(app.task().promotions.dev).toMatchObject({
      status: 'pr-open',
      aiReview: { status: 'done', verdict: 'attention', findings: [{ severity: 'warning' }], threads: [{ repository: 'portal-api', threadId: expect.any(Number) }] },
    });
    expect(app.task().history[0]?.text).toContain('pontos de atenção');
    expect(app.get().aiUsage.used).toBeGreaterThan(0);

    // Daqui em diante, a subida segue como sempre.
    await app.actions.tick();
    expect(app.task().promotions.dev.status).toBe('pipeline-running');
  });

  it('um problema sério segura o pull request até a pessoa decidir subir mesmo assim', async () => {
    const services = fakes({ reviewVerdict: 'blocking', pullRequestStatus: 'active' });
    const autoComplete = vi.spyOn(services.azure!, 'setAutoComplete');
    const thread = vi.spyOn(services.azure!, 'pullRequestThread');
    const app = host(services);
    await app.actions.findPipelines();
    await app.actions.promote({ taskId: 't-4521', environment: 'hml' });
    await app.actions.idle();
    expect(app.task().promotions.hml).toMatchObject({ status: 'review-blocked', aiReview: { verdict: 'blocking' } });
    expect(thread.mock.calls[0]?.[4]).toMatchObject({ status: 'active' });
    expect(autoComplete).not.toHaveBeenCalled();

    // Segurado, ele continua segurado nas conferidas.
    await app.actions.tick();
    expect(app.task().promotions.hml.status).toBe('review-blocked');

    await app.actions.promoteAnyway('t-4521', 'hml');
    expect(autoComplete).toHaveBeenCalledTimes(1);
    expect(thread).toHaveBeenLastCalledWith(expect.any(String), 'Pagamentos MM', 'portal-api', expect.any(Number), expect.objectContaining({ status: 'wontFix', threadId: expect.any(Number) }));
    expect(app.task().promotions.hml).toMatchObject({ status: 'pr-open', aiReview: { overriddenAt: NOW.toISOString() } });
    expect(app.task().history[0]?.text).toBe('Você mandou subir para Homologação mesmo com o que a IA achou.');
  });

  it('"avisar" só comenta: nem um problema sério segura o pull request', async () => {
    const services = fakes({ reviewVerdict: 'blocking' });
    const app = host(services, withReview(fixed(buildSampleSnapshot(NOW)), 'avisar'));
    const thread = vi.spyOn(services.azure!, 'pullRequestThread');
    await app.actions.findPipelines();
    await app.actions.promote({ taskId: 't-4521', environment: 'dev' });
    await app.actions.idle();
    expect(app.task().promotions.dev).toMatchObject({ status: 'pr-open', aiReview: { verdict: 'blocking' } });
    expect(thread.mock.calls[0]?.[4]).toMatchObject({ status: 'closed' });
  });

  it('revisada de novo depois da correção, a mesma subida segue', async () => {
    let verdict: 'blocking' | 'approve' = 'blocking';
    const services = fakes({ pullRequestStatus: 'active' });
    const review = services.ai!.reviewChanges!.bind(services.ai);
    services.ai!.reviewChanges = async (input, progress, signal) => ({ ...(await review(input, progress, signal)), verdict, findings: verdict === 'blocking' ? [{ severity: 'blocker', text: 'Quebra o boleto.' }] : [] });
    const thread = vi.spyOn(services.azure!, 'pullRequestThread');
    const app = host(services);
    await app.actions.findPipelines();
    await app.actions.promote({ taskId: 't-4521', environment: 'dev' });
    await app.actions.idle();
    expect(app.task().promotions.dev.status).toBe('review-blocked');
    const first = app.task().promotions.dev.aiReview?.threads?.[0]?.threadId;

    verdict = 'approve';
    await app.actions.reviewPromotionAgain('t-4521', 'dev');
    expect(app.task().promotions.dev.status).toBe('reviewing');
    await app.actions.idle();
    expect(app.task().promotions.dev).toMatchObject({ status: 'pr-open', aiReview: { verdict: 'approve' } });
    // O comentário da revisão anterior fica fechado.
    expect(thread).toHaveBeenCalledWith(expect.any(String), expect.any(String), 'portal-api', expect.any(Number), expect.objectContaining({ threadId: first, status: 'closed' }));
  });

  it('a revisão que não roda não segura a subida', async () => {
    const services = fakes({ fail: { fix: 'no-base' } });
    const autoComplete = vi.spyOn(services.azure!, 'setAutoComplete');
    const app = host(services);
    await app.actions.findPipelines();
    await app.actions.promote({ taskId: 't-4521', environment: 'dev' });
    await app.actions.idle();
    expect(app.task().promotions.dev).toMatchObject({ status: 'pr-open', aiReview: { status: 'failed', problem: 'no-base' } });
    expect(autoComplete).toHaveBeenCalled();
  });

  it('sem a IA liberada para o sistema, a subida segue como antes', async () => {
    const services = fakes();
    const created = vi.spyOn(services.azure!, 'createPullRequest');
    const snapshot = fixed(buildSampleSnapshot(NOW));
    const app = host(services, { ...snapshot, systems: snapshot.systems.map((system) => ({ ...system, aiAllowed: false })) });
    await app.actions.findPipelines();
    await app.actions.promote({ taskId: 't-4521', environment: 'dev' });
    expect(created).toHaveBeenCalledWith(expect.any(String), expect.any(String), 'portal-api', expect.objectContaining({ autoComplete: true }));
    expect(app.task().promotions.dev.status).toBe('pr-open');
    expect(app.task().promotions.dev.aiReview).toBeUndefined();
  });

  it('uma revisão que parou com o app fechado recomeça na próxima conferida', async () => {
    const services = fakes({ pullRequestStatus: 'active' });
    const first = host(services);
    await first.actions.findPipelines();
    await first.actions.promote({ taskId: 't-4521', environment: 'dev' });
    first.actions.dispose();
    await first.actions.idle();
    expect(first.task().promotions.dev).toMatchObject({ status: 'reviewing', aiReview: { status: 'running' } });

    const again = host(services, first.get());
    await again.actions.tick();
    await again.actions.idle();
    expect(again.task().promotions.dev).toMatchObject({ status: 'pr-open', aiReview: { status: 'done', verdict: 'approve' } });
  });
});
