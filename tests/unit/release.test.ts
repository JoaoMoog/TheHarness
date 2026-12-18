import { describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { Task } from '@shared/domain/model';
import { migrate, toPersisted, toSnapshot } from '@shared/application/persisted';
import { promotionActions } from '@shared/application/delivery/promotion';
import { releaseActions } from '@shared/application/delivery/release';
import type { Services } from '@shared/application/ports';
import { decodePlan } from '@shared/domain/delivery/scheduler';
import { freezeReason, nationalHolidays, nextUnfrozen } from '@shared/domain/delivery/freeze';
import { releaseFreeze } from '@shared/application/persisted';
import { FrozenError } from '@shared/application/delivery/release';
import { consentCommentText, isoToZoned, machineOutsideZone, releaseBeforeQuit, releaseCandidates, releaseKeepsAwake, releaseName, zonedToIso } from '@shared/domain/delivery/release';
import { nextAction } from '@shared/domain/tasks/route';
import { FAKE_MERGE_COMMIT, FAKE_RELEASE_COMMIT, createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { t } from '@shared/presentation/textos';
import { dbRevertActions } from '@shared/application/delivery/db-revert';
import { revertKey } from '@shared/domain/delivery/db-revert';

const NOW = new Date(2026, 10, 25, 9, 30);
const ORG = 'https://dev.azure.com/empresa';

/** A tarefa 4521 no ar em homologação, esperando produção, sem de acordo ainda. */
function inHomologation(snapshot: Snapshot): Snapshot {
  return {
    ...snapshot,
    releases: [],
    tasks: snapshot.tasks.map((task) =>
      task.id === 't-4521'
        ? {
            ...task,
            stage: 'homologation' as const,
            clientValidation: 'waiting' as const,
            consent: undefined,
            repositories: [{ repositoryId: 'portal-api', branch: 'fix/4521-20261125', unsentChanges: 0, changedFiles: 2 }],
            promotions: { dev: { status: 'live' as const }, hml: { status: 'live' as const }, prod: { status: 'not-started' as const } },
          }
        : task,
    ),
  };
}

/** Sem o agendador no Azure: a Subida agendada sobe pelo próprio app. */
function onTheApp(snapshot: Snapshot): Snapshot {
  return { ...snapshot, settings: { ...snapshot.settings, releaseScheduler: { ...snapshot.settings.releaseScheduler, enabled: false } } };
}

/**
 * Os testes daqui não são sobre o script de banco com volta (esses estão em
 * producao-incidente.test.ts): o banco só avisa, para o pull request juntar sozinho.
 */
function host(services: Services, start: Snapshot = inHomologation(buildSampleSnapshot(NOW)), banco: 'exigir' | 'avisar' = 'avisar') {
  let snapshot: Snapshot = { ...start, variables: [...start.variables.filter((each) => each.name !== 'BANCO_VOLTA'), { name: 'BANCO_VOLTA', value: banco, set: true, source: 'you' as const }] };
  let clock = NOW;
  const base = {
    read: () => snapshot,
    write: (next: Snapshot) => {
      snapshot = next;
    },
    context: () => ({ now: clock.toISOString(), newId: (prefix: string) => `${prefix}-new` }),
    services,
  };
  const promotion = promotionActions(base);
  const actions = releaseActions({ ...base, refreshRun: promotion.refreshRun });
  return {
    actions,
    promotion,
    get: () => snapshot,
    task: (id = 't-4521'): Task => snapshot.tasks.find((task) => task.id === id)!,
    release: () => snapshot.releases[0]!,
    at: (when: Date) => {
      clock = when;
    },
    write: (next: Snapshot) => {
      snapshot = next;
    },
  };
}

const fakes = (extra: Partial<Parameters<typeof createFakeServices>[0]> = {}): Services =>
  createFakeServices({ delayMs: 0, projects: () => buildSampleSnapshot(NOW).azureProjects, ...extra });

const CLIENT = { taskId: 't-4521', kind: 'client' as const, by: 'Marina Duarte', evidence: '[10:42] Marina Duarte: testei em homologação, pode subir <hoje>.' };

describe('o de acordo para produção', () => {
  it('do cliente: fica na tarefa e vira um comentário no card, com a conversa do Teams', async () => {
    const services = fakes();
    const comment = vi.spyOn(services.azure!, 'saveComment');
    const app = host(services);
    expect(releaseCandidates(app.get()).find((each) => each.task.id === 't-4521')?.blocked).toBe('needs-consent');

    await app.actions.recordConsent(CLIENT);
    expect(app.task()).toMatchObject({ consent: { kind: 'client', by: 'Marina Duarte', commentId: expect.any(Number) }, clientValidation: 'approved', stage: 'ready' });
    const [org, , cardId, text] = comment.mock.calls[0]!;
    expect([org, cardId]).toEqual([ORG, 4521]);
    expect(text).toContain('De acordo do cliente para produção');
    expect(text).toContain('pode subir &lt;hoje&gt;');
    expect(releaseCandidates(app.get()).find((each) => each.task.id === 't-4521')?.blocked).toBeUndefined();
  });

  it('do dev: uma autorização com o motivo, sem mudar o que o cliente disse', async () => {
    const app = host(fakes());
    await app.actions.recordConsent({ taskId: 't-4521', kind: 'developer', by: 'João', evidence: 'Correção urgente combinada com o gestor.' });
    expect(app.task()).toMatchObject({ consent: { kind: 'developer', by: 'João' }, clientValidation: 'waiting' });
    expect(app.task().history[0]?.text).toBe(t.releaseWork.history.consent('developer', 'João'));
  });

  it('sem quem deu ou sem evidência, não vale', async () => {
    const app = host(fakes());
    await expect(app.actions.recordConsent({ ...CLIENT, evidence: '  ' })).rejects.toThrow();
    await expect(app.actions.recordConsent({ ...CLIENT, by: '' })).rejects.toThrow();
    expect(app.task().consent).toBeUndefined();
  });

  it('o comentário nunca leva um segredo colado junto', () => {
    const text = consentCommentText({ kind: 'client', by: 'Marina', evidence: 'ok, pode subir. token: ghp_abcdefghijklmnopqrstuvwxyz0123456789' }, t.releaseWork.comment);
    expect(text).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz0123456789');
  });
});

describe('a Subida para produção', () => {
  it('com BANCO_VOLTA em "exigir", um script de banco sem volta segura o pull request até a volta ser salva', async () => {
    const services = fakes();
    const created = vi.spyOn(services.azure!, 'createPullRequest');
    const auto = vi.spyOn(services.azure!, 'setAutoComplete');
    const app = host(services, inHomologation(buildSampleSnapshot(NOW)), 'exigir');
    await app.promotion.findPipelines();
    await app.actions.recordConsent(CLIENT);
    await app.actions.createRelease({ taskIds: ['t-4521'] });
    await app.actions.settled();
    expect(created).toHaveBeenCalledWith(ORG, 'Pagamentos MM', 'portal-api', expect.objectContaining({ autoComplete: false }));
    expect(app.release().dbHold?.missing).toEqual([revertKey('portal-api', 'db/migrations/2026_12_juros_diarios.sql')]);

    const db = dbRevertActions({ read: app.get, write: app.write, context: () => ({ now: NOW.toISOString(), newId: (prefix: string) => `${prefix}-new` }), services });
    await db.saveDbRevert({ releaseId: app.release().id, repository: 'portal-api', path: 'db/migrations/2026_12_juros_diarios.sql', script: 'ALTER TABLE boletos DROP COLUMN juros_diarios;', by: 'person' });
    expect(app.release().dbHold).toBeUndefined();
    expect(app.release().dbReverts?.[revertKey('portal-api', 'db/migrations/2026_12_juros_diarios.sql')]?.script).toContain('DROP COLUMN');
    expect(auto).toHaveBeenCalled();
  });

  it('monta a branch de release com só os commits da tarefa, abre o pull request e publica com o fluxo completo', async () => {
    const services = fakes();
    const build = vi.spyOn(services.repos!, 'buildRelease');
    const created = vi.spyOn(services.azure!, 'createPullRequest');
    const run = vi.spyOn(services.azure!, 'runPipeline');
    const comment = vi.spyOn(services.azure!, 'saveComment');
    const app = host(services);
    await app.promotion.findPipelines();
    await expect(app.actions.createRelease({ taskIds: ['t-4521'] })).rejects.toThrow(/needs-consent/);
    await app.actions.recordConsent(CLIENT);

    const release = await app.actions.createRelease({ taskIds: ['t-4521'] });
    expect(release).toMatchObject({ name: 'release/2026-11-25-0930', status: 'preparing' });
    await app.actions.settled();
    expect(build).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'release/2026-11-25-0930', prod: 'main', hml: 'homologation', tasks: [{ taskId: 't-4521', branch: 'fix/4521-20261125' }] }),
    );
    expect(created).toHaveBeenCalledWith(ORG, 'Pagamentos MM', 'portal-api', expect.objectContaining({ source: 'release/2026-11-25-0930', target: 'main', workItemIds: [4521], autoComplete: true }));
    expect(app.release()).toMatchObject({ status: 'pr-open', branches: [{ repository: 'portal-api', leftOut: [expect.anything()], pullRequest: { id: expect.any(Number) } }] });
    expect(app.release().branches[0]?.picked[0]?.commits).toHaveLength(2);
    expect(app.task().promotions.prod.status).toBe('pr-open');
    // Numa Subida, ela não entra em outra.
    expect(releaseCandidates(app.get()).find((each) => each.task.id === 't-4521')?.blocked).toBe('in-release');

    // O pull request entrou: a pipeline roda build e testes até produção, sem os deploys de dev e homologação.
    await app.actions.tick();
    // No commit exato que o pull request criou em produção.
    expect(run).toHaveBeenCalledWith(ORG, 'Pagamentos MM', expect.any(Number), { branch: 'main', stagesToSkip: ['DeployDev', 'DeployHml'], commit: FAKE_MERGE_COMMIT });
    expect(app.release().branches[0]).toMatchObject({ commit: FAKE_RELEASE_COMMIT, pullRequest: { done: true, mergeCommit: FAKE_MERGE_COMMIT } });
    expect(app.release().status).toBe('pipeline-running');
    await app.actions.tick();
    await app.actions.tick();
    expect(app.release().status).toBe('live');
    expect(app.task()).toMatchObject({ stage: 'done', promotions: { prod: { status: 'live' } } });
    expect(nextAction(app.task())).toEqual({ kind: 'none' });
    // Em produção: o card vai para resolvido, e a evidência (a Subida, o pull request e os commits) vira comentário nele.
    expect(app.task().board?.move).toMatchObject({ why: 'done' });
    const evidence = comment.mock.calls.find((call) => call[3].includes('Em produção'));
    expect(evidence?.[2]).toBe(4521);
    expect(evidence?.[3]).toContain('release/2026-11-25-0930');
    expect(evidence?.[3]).toContain('pullrequest/');
    expect(app.task().history[0]?.text).toBe('A evidência de produção foi para o card.');
  });

  it('vai para a branch escolhida ao agendar, em vez da de produção', async () => {
    const services = fakes();
    const build = vi.spyOn(services.repos!, 'buildRelease');
    const created = vi.spyOn(services.azure!, 'createPullRequest');
    const app = host(services);
    await app.promotion.findPipelines();
    await app.actions.recordConsent(CLIENT);
    const release = await app.actions.createRelease({ taskIds: ['t-4521'], target: ' release-cliente ' });
    expect(release.target).toBe('release-cliente');
    await app.actions.settled();
    expect(build).toHaveBeenCalledWith(expect.objectContaining({ prod: 'release-cliente' }));
    expect(created).toHaveBeenCalledWith(ORG, 'Pagamentos MM', 'portal-api', expect.objectContaining({ target: 'release-cliente' }));
  });

  it('agendada pelo app (sem o agendador): monta já, abre o pull request sem juntar sozinho e só libera na hora marcada', async () => {
    const services = fakes({ pullRequestStatus: 'active' });
    const build = vi.spyOn(services.repos!, 'buildRelease');
    const created = vi.spyOn(services.azure!, 'createPullRequest');
    const autoComplete = vi.spyOn(services.azure!, 'setAutoComplete');
    const app = host(services, onTheApp(inHomologation(buildSampleSnapshot(NOW))));
    await app.actions.recordConsent(CLIENT);
    const tonight = new Date(2026, 10, 25, 20, 0);
    const release = await app.actions.createRelease({ taskIds: ['t-4521'], scheduledFor: tonight.toISOString() });
    expect(release).toMatchObject({ name: 'release/2026-11-25-2000', status: 'scheduled' });
    await app.actions.settled();
    // A branch é montada logo: um conflito aparece agora, com gente olhando.
    expect(build).toHaveBeenCalledOnce();
    expect(created).toHaveBeenCalledWith(ORG, 'Pagamentos MM', 'portal-api', expect.objectContaining({ autoComplete: false, description: expect.stringContaining('Agendada para') }));
    expect(app.release()).toMatchObject({ status: 'armed', scheduledFor: tonight.toISOString() });
    expect(app.task().promotions.prod).toMatchObject({ status: 'scheduled', scheduledFor: tonight.toISOString(), pullRequests: [expect.objectContaining({ repository: 'portal-api' })] });

    await app.actions.tick();
    expect(autoComplete).not.toHaveBeenCalled();
    expect(app.release().status).toBe('armed');

    app.at(new Date(2026, 10, 25, 20, 1));
    await app.actions.tick();
    expect(autoComplete).toHaveBeenCalledWith(ORG, 'Pagamentos MM', 'portal-api', expect.any(Number));
    expect(app.release().status).toBe('pr-open');
    expect(app.task().promotions.prod.status).toBe('pr-open');
    expect(build).toHaveBeenCalledOnce();
  });

  it('guarda o commit ao agendar e mostra no pull request; a branch da tarefa é guardada até a ponta de agora', async () => {
    const services = fakes({ pullRequestStatus: 'active' });
    const created = vi.spyOn(services.azure!, 'createPullRequest');
    const app = host(services, onTheApp(inHomologation(buildSampleSnapshot(NOW))));
    await app.actions.recordConsent(CLIENT);
    await app.actions.createRelease({ taskIds: ['t-4521'], scheduledFor: new Date(2026, 10, 25, 20, 0).toISOString() });
    await app.actions.settled();
    const branch = app.release().branches[0]!;
    expect(branch.commit).toBe(FAKE_RELEASE_COMMIT);
    expect(branch.picked[0]?.head).toBe(branch.picked[0]?.commits.at(-1)?.sha);
    expect(created.mock.calls[0]![3].description).toContain(`Commit guardado: \`${FAKE_RELEASE_COMMIT.slice(0, 8)}\``);
  });

  it('a branch de release mudou depois do agendamento: na hora, nada sobe e a tela diz por quê', async () => {
    const services = fakes({ pullRequestStatus: 'active', releaseMovedTo: 'bad0000000000000000000000000000000000bad' });
    const autoComplete = vi.spyOn(services.azure!, 'setAutoComplete');
    const clear = vi.spyOn(services.azure!, 'clearAutoComplete');
    const app = host(services, onTheApp(inHomologation(buildSampleSnapshot(NOW))));
    await app.actions.recordConsent(CLIENT);
    await app.actions.createRelease({ taskIds: ['t-4521'], scheduledFor: new Date(2026, 10, 25, 20, 0).toISOString() });
    await app.actions.settled();

    app.at(new Date(2026, 10, 25, 20, 1));
    await app.actions.tick();
    expect(autoComplete).not.toHaveBeenCalled();
    expect(clear).toHaveBeenCalledOnce();
    expect(app.release()).toMatchObject({ status: 'failed', problem: expect.stringContaining('mudou depois do agendamento') });
    expect(app.release().problem).toContain(FAKE_RELEASE_COMMIT.slice(0, 8));
    expect(app.task().promotions.prod).toMatchObject({ status: 'not-started' });
  });

  it('mudou enquanto o pull request esperava aprovação: o juntar sozinho sai antes de levar o que não foi guardado', async () => {
    const options: Parameters<typeof createFakeServices>[0] = { delayMs: 0, projects: () => buildSampleSnapshot(NOW).azureProjects, pullRequestStatus: 'active' };
    const services = createFakeServices(options);
    const clear = vi.spyOn(services.azure!, 'clearAutoComplete');
    const run = vi.spyOn(services.azure!, 'runPipeline');
    const app = host(services);
    await app.promotion.findPipelines();
    await app.actions.recordConsent(CLIENT);
    await app.actions.createRelease({ taskIds: ['t-4521'] });
    await app.actions.settled();
    expect(app.release().status).toBe('pr-open');

    options.releaseMovedTo = 'bad0000000000000000000000000000000000bad';
    await app.actions.tick();
    expect(clear).toHaveBeenCalledOnce();
    expect(run).not.toHaveBeenCalled();
    expect(app.release().status).toBe('failed');
  });

  it('montada de novo (o app fechou no meio), sobe só até as pontas guardadas da primeira vez', async () => {
    const services = fakes({ pullRequestStatus: 'active' });
    const build = vi.spyOn(services.repos!, 'buildRelease');
    const start = onTheApp(inHomologation(buildSampleSnapshot(NOW)));
    const app = host(services, start);
    await app.actions.recordConsent(CLIENT);
    await app.actions.createRelease({ taskIds: ['t-4521'], scheduledFor: new Date(2026, 10, 25, 20, 0).toISOString() });
    await app.actions.settled();
    const head = app.release().branches[0]!.picked[0]!.head!;
    // Como se o app tivesse fechado antes de abrir o pull request.
    app.write({ ...app.get(), releases: app.get().releases!.map((release) => ({ ...release, status: 'scheduled' as const, branches: release.branches.map((branch) => ({ ...branch, pullRequest: undefined })) })) });
    await app.actions.tick();
    await app.actions.settled();
    expect(build).toHaveBeenLastCalledWith(expect.objectContaining({ tasks: [{ taskId: 't-4521', branch: 'fix/4521-20261125', head }] }));
  });

  it('a hora passou com o app fechado: nada sobe sozinho; dá para subir agora', async () => {
    const services = fakes({ pullRequestStatus: 'active' });
    const autoComplete = vi.spyOn(services.azure!, 'setAutoComplete');
    const app = host(services, onTheApp(inHomologation(buildSampleSnapshot(NOW))));
    await app.actions.recordConsent(CLIENT);
    await app.actions.createRelease({ taskIds: ['t-4521'], scheduledFor: new Date(2026, 10, 25, 20, 0).toISOString() });
    await app.actions.settled();

    // O app abre de novo na manhã seguinte.
    app.at(new Date(2026, 10, 26, 8, 30));
    await app.actions.tick();
    expect(autoComplete).not.toHaveBeenCalled();
    expect(app.release()).toMatchObject({ status: 'missed', problem: t.releaseWork.missed });
    expect(releaseCandidates(app.get()).find((each) => each.task.id === 't-4521')?.blocked).toBe('in-release');

    await app.actions.rescheduleRelease({ releaseId: app.release().id });
    expect(autoComplete).toHaveBeenCalledOnce();
    expect(app.release()).toMatchObject({ status: 'pr-open', scheduledFor: undefined });
  });

  it('dentro da tolerância, um atraso pequeno (o computador acordando) ainda sobe', async () => {
    const services = fakes({ pullRequestStatus: 'active' });
    const autoComplete = vi.spyOn(services.azure!, 'setAutoComplete');
    const app = host(services, onTheApp(inHomologation(buildSampleSnapshot(NOW))));
    await app.actions.recordConsent(CLIENT);
    await app.actions.createRelease({ taskIds: ['t-4521'], scheduledFor: new Date(2026, 10, 25, 20, 0).toISOString() });
    await app.actions.settled();
    app.at(new Date(2026, 10, 25, 20, 25));
    await app.actions.tick();
    expect(autoComplete).toHaveBeenCalledOnce();
    expect(app.release().status).toBe('pr-open');
  });

  it('muda o horário de uma Subida pronta, sem montar de novo; uma hora que passou não vale', async () => {
    const services = fakes({ pullRequestStatus: 'active' });
    const build = vi.spyOn(services.repos!, 'buildRelease');
    const app = host(services);
    await app.actions.recordConsent(CLIENT);
    await expect(app.actions.createRelease({ taskIds: ['t-4521'], scheduledFor: new Date(2026, 10, 25, 9, 0).toISOString() })).rejects.toThrow(/later/);
    await app.actions.createRelease({ taskIds: ['t-4521'], scheduledFor: new Date(2026, 10, 25, 20, 0).toISOString() });
    await app.actions.settled();
    const later = new Date(2026, 10, 26, 21, 0).toISOString();
    await app.actions.rescheduleRelease({ releaseId: app.release().id, scheduledFor: later });
    expect(app.release()).toMatchObject({ status: 'armed', scheduledFor: later });
    expect(app.task().promotions.prod).toMatchObject({ status: 'scheduled', scheduledFor: later });
    expect(build).toHaveBeenCalledOnce();
    await expect(app.actions.rescheduleRelease({ releaseId: app.release().id, scheduledFor: new Date(2026, 10, 25, 9, 0).toISOString() })).rejects.toThrow(/later/);

    // Na hora antiga, nada acontece.
    app.at(new Date(2026, 10, 25, 20, 1));
    await app.actions.tick();
    expect(app.release().status).toBe('armed');
  });

  it('cancelar uma Subida pronta abandona o pull request que esperava a hora', async () => {
    const services = fakes({ pullRequestStatus: 'active' });
    const abandon = vi.spyOn(services.azure!, 'abandonPullRequest');
    const app = host(services);
    await app.actions.recordConsent(CLIENT);
    await app.actions.createRelease({ taskIds: ['t-4521'], scheduledFor: new Date(2026, 10, 25, 20, 0).toISOString() });
    await app.actions.settled();
    await app.actions.cancelRelease(app.release().id);
    expect(abandon).toHaveBeenCalledWith(ORG, 'Pagamentos MM', 'portal-api', expect.any(Number));
    expect(app.release().status).toBe('canceled');
    expect(app.task().promotions.prod).toMatchObject({ status: 'not-started' });
    expect(releaseCandidates(app.get()).find((each) => each.task.id === 't-4521')?.blocked).toBeUndefined();
  });

  it('uma agendada de antes, ainda sem branch, é montada na próxima conferida', async () => {
    const services = fakes();
    const build = vi.spyOn(services.repos!, 'buildRelease');
    const app = host(services);
    await app.actions.recordConsent(CLIENT);
    const old = { id: 'rel-old', name: 'release/2026-11-25-2000', createdAt: NOW.toISOString(), scheduledFor: new Date(2026, 10, 25, 20, 0).toISOString(), status: 'scheduled' as const, taskIds: ['t-4521'], branches: [] };
    app.write({ ...app.get(), releases: [old] });
    await app.actions.tick();
    await app.actions.settled();
    expect(build).toHaveBeenCalledOnce();
    expect(app.release().status).toBe('armed');
  });

  it('um commit que não entra limpo para tudo: nada sobe, e dá para cancelar e tentar sem ela', async () => {
    const services = fakes({ releaseConflictOn: 't-4521' });
    const created = vi.spyOn(services.azure!, 'createPullRequest');
    const app = host(services);
    await app.actions.recordConsent(CLIENT);
    await app.actions.createRelease({ taskIds: ['t-4521'] });
    await app.actions.settled();
    expect(created).not.toHaveBeenCalled();
    expect(app.release()).toMatchObject({ status: 'conflict', branches: [{ conflict: { taskId: 't-4521', files: ['src/Pagamentos/Boleto.cs'] } }] });
    expect(app.release().problem).toContain('Boleto.cs');
    expect(releaseCandidates(app.get()).find((each) => each.task.id === 't-4521')?.blocked).toBe('in-release');

    await app.actions.cancelRelease(app.release().id);
    expect(app.release().status).toBe('canceled');
    expect(app.task().promotions.prod.status).toBe('not-started');
    expect(releaseCandidates(app.get()).find((each) => each.task.id === 't-4521')?.blocked).toBeUndefined();
  });

  it('a conferência do que vai segura a Subida que traz a homologação junto; "Seguir assim" com motivo a solta', async () => {
    const services = fakes({ releaseEnvMergeOn: 't-4521' });
    const created = vi.spyOn(services.azure!, 'createPullRequest');
    const app = host(services);
    await app.actions.recordConsent(CLIENT);
    await app.actions.createRelease({ taskIds: ['t-4521'] });
    await app.actions.settled();
    expect(created).not.toHaveBeenCalled();
    expect(app.release().status).toBe('conflict');
    expect(app.release().guard?.findings.map((each) => each.kind)).toEqual(['env-merge']);
    // As tarefas continuam marcadas para a Subida: nada voltou para "não começou".
    expect(app.task().promotions.prod.status).not.toBe('not-started');
    await app.actions.acceptReleaseGuard(app.release().id, 'sabemos, é a mesma mudança');
    await app.actions.settled();
    expect(app.release().guard?.accepted?.reason).toBe('sabemos, é a mesma mudança');
    expect(created).toHaveBeenCalled();
    expect(app.release().status).toBe('pr-open');
  });

  it('um pull request abandonado para a Subida', async () => {
    const app = host(fakes({ pullRequestStatus: 'abandoned' }));
    await app.actions.recordConsent(CLIENT);
    await app.actions.createRelease({ taskIds: ['t-4521'] });
    await app.actions.settled();
    await app.actions.tick();
    expect(app.release()).toMatchObject({ status: 'failed', problem: t.promotionWork.abandoned });
    expect(app.task().promotions.prod.status).toBe('not-started');
  });

  it('sem o Git, a Subida não começa', async () => {
    const services = fakes();
    delete (services.repos as { buildRelease?: unknown }).buildRelease;
    const app = host(services);
    await app.actions.recordConsent(CLIENT);
    await expect(app.actions.createRelease({ taskIds: ['t-4521'] })).rejects.toThrow();
  });

  it('o nome da branch é a hora local, e dois na mesma hora não se confundem', async () => {
    expect(releaseName(new Date(2026, 0, 5, 7, 3))).toBe('release/2026-01-05-0703');
    const app = host(fakes());
    await app.actions.recordConsent(CLIENT);
    const first = await app.actions.createRelease({ taskIds: ['t-4521'], scheduledFor: new Date(2026, 10, 26, 8, 0).toISOString() });
    await app.actions.settled();
    await app.actions.cancelRelease(first.id);
    const second = await app.actions.createRelease({ taskIds: ['t-4521'], scheduledFor: new Date(2026, 10, 26, 8, 0).toISOString() });
    expect(second.name).toBe('release/2026-11-26-0800-2');
  });

  it('a Subida e o de acordo ficam guardados no arquivo de dados', async () => {
    const app = host(fakes());
    await app.actions.recordConsent(CLIENT);
    await app.actions.createRelease({ taskIds: ['t-4521'], scheduledFor: new Date(2026, 10, 26, 8, 0).toISOString() });
    const kept = migrate(JSON.parse(JSON.stringify(toPersisted({ ...app.get(), isSampleData: false }, NOW))));
    const back = toSnapshot(kept, [], new Set(), NOW);
    expect(back.releases).toEqual(app.get().releases);
    expect(back.tasks.find((task) => task.id === 't-4521')?.consent).toEqual(app.task().consent);
  });
});

describe('a hora da Subida', () => {
  it('é a de Brasília, esteja o computador onde estiver', () => {
    expect(zonedToIso('2026-12-02T20:00')).toBe('2026-12-02T23:00:00.000Z');
    expect(isoToZoned('2026-12-02T23:00:00.000Z')).toBe('2026-12-02T20:00');
    expect(zonedToIso('2026-12-31T23:30')).toBe('2027-01-01T02:30:00.000Z');
    expect(zonedToIso('nada')).toBeNull();
    expect(typeof machineOutsideZone(new Date())).toBe('boolean');
  });

  it('o computador fica acordado perto da hora, e fechar o app pergunta antes', () => {
    const at = new Date('2026-12-02T23:00:00.000Z');
    const releases = [{ id: 'r', name: 'release/x', createdAt: '', scheduledFor: at.toISOString(), status: 'armed' as const, taskIds: [], branches: [] }];
    const minutes = (n: number): Date => new Date(at.getTime() + n * 60_000);
    expect(releaseKeepsAwake(releases, minutes(-180))).toBe(false);
    expect(releaseKeepsAwake(releases, minutes(-60))).toBe(true);
    expect(releaseKeepsAwake(releases, minutes(20))).toBe(true);
    expect(releaseKeepsAwake(releases, minutes(45))).toBe(false);
    expect(releaseBeforeQuit(releases, minutes(-600))?.id).toBe('r');
    expect(releaseBeforeQuit(releases, minutes(-60 * 30))).toBeUndefined();
    expect(releaseBeforeQuit([{ ...releases[0]!, status: 'canceled' as const }], minutes(-60))).toBeUndefined();
  });
});

describe('o agendador no Azure DevOps', () => {
  async function scheduled(services: Services, start = inHomologation(buildSampleSnapshot(NOW))) {
    const app = host(services, start);
    await app.promotion.findPipelines();
    await app.actions.recordConsent(CLIENT);
    await app.actions.createRelease({ taskIds: ['t-4521'], scheduledFor: new Date(2026, 10, 25, 20, 0).toISOString() });
    await app.actions.settled();
    return app;
  }

  it('recebe a Subida agendada: espera a hora no Azure e sobe sem o app; o app só acompanha', async () => {
    const services = fakes({ pullRequestStatus: 'active' });
    const ensure = vi.spyOn(services.azure!, 'ensureScheduler');
    const queue = vi.spyOn(services.azure!, 'queueScheduler');
    const autoComplete = vi.spyOn(services.azure!, 'setAutoComplete');
    const app = await scheduled(services);

    expect(ensure).toHaveBeenCalledWith(ORG, 'Pagamentos MM');
    const [, project, pipelineId, input] = queue.mock.calls[0]!;
    expect([project, pipelineId, input.delayMinutes, input.pool]).toEqual(['Pagamentos MM', 990, 630, '']);
    const plan = decodePlan(input.plan);
    expect(plan.deadline).toBe(new Date(2026, 10, 25, 20, 30).toISOString());
    expect(plan.mergeWaitMinutes).toBe(60);
    expect(plan.pullRequests).toEqual([{ project: 'Pagamentos MM', repository: 'portal-api', id: expect.any(Number), commit: FAKE_RELEASE_COMMIT }]);
    expect(plan.pipelines).toEqual([{ project: 'Pagamentos MM', id: expect.any(Number), branch: 'main', stagesToSkip: ['DeployDev', 'DeployHml'], pullRequest: 0 }]);
    expect(app.release()).toMatchObject({ status: 'armed', scheduler: { project: 'Pagamentos MM', pipelineId: 990, runId: expect.any(Number) } });
    expect(app.task().history[0]?.text).toBe(t.releaseWork.history.handedOver(app.release().name));

    // Na hora, com o app aberto ou não, quem libera é o agendador: o app não mexe.
    app.at(new Date(2026, 10, 25, 23, 0));
    await app.actions.tick();
    expect(autoComplete).not.toHaveBeenCalled();
    expect(app.release().status).toBe('armed');

    // O agendador terminou: juntou e rodou a pipeline. O app pega a execução e acompanha até o fim.
    vi.spyOn(services.azure!, 'schedulerRun').mockResolvedValue({ state: 'succeeded', tags: ['mharness:merged', 'mharness-run:0:5001', 'mharness:done'], url: 'x' });
    await app.actions.tick();
    expect(app.release()).toMatchObject({ status: 'pipeline-running', runIds: ['azr-5001'] });
    expect(app.get().runs.find((run) => run.id === 'azr-5001')).toMatchObject({ azureRunId: 5001, branch: 'main', status: 'running' });
    await app.actions.tick();
    await app.actions.tick();
    expect(app.release().status).toBe('live');
    expect(app.task()).toMatchObject({ stage: 'done', promotions: { prod: { status: 'live' } } });
  });

  it('o que o agendador diz quando não sobe: tarde demais, sem aprovação, pull request abandonado', async () => {
    for (const [tags, status] of [
      [['mharness:late'], 'missed'],
      [['mharness:not-merged'], 'pr-open'],
      [['mharness:abandoned'], 'failed'],
      [['mharness:moved'], 'failed'],
    ] as const) {
      const services = fakes({ pullRequestStatus: 'active' });
      const app = await scheduled(services);
      vi.spyOn(services.azure!, 'schedulerRun').mockResolvedValue({ state: 'failed', tags: [...tags], url: 'x' });
      await app.actions.tick();
      expect(app.release().status).toBe(status);
    }
  });

  it('sem permissão para criar o agendador, a Subida fica com o app e diz por quê', async () => {
    const services = fakes({ pullRequestStatus: 'active', schedulerRefused: '403 sem permissão' });
    const autoComplete = vi.spyOn(services.azure!, 'setAutoComplete');
    const app = await scheduled(services);
    expect(app.release()).toMatchObject({ status: 'armed', problem: t.releaseWork.schedulerFailed('403 sem permissão') });
    expect(app.release().scheduler).toBeUndefined();
    app.at(new Date(2026, 10, 25, 20, 1));
    await app.actions.tick();
    expect(autoComplete).toHaveBeenCalledOnce();
  });

  it('mudar o horário troca a execução no Azure; cancelar a para', async () => {
    const services = fakes({ pullRequestStatus: 'active' });
    const queue = vi.spyOn(services.azure!, 'queueScheduler');
    const cancel = vi.spyOn(services.azure!, 'cancelRun');
    const app = await scheduled(services);
    const first = app.release().scheduler!.runId;
    await app.actions.rescheduleRelease({ releaseId: app.release().id, scheduledFor: new Date(2026, 10, 26, 21, 0).toISOString() });
    expect(cancel).toHaveBeenCalledWith(ORG, 'Pagamentos MM', first);
    expect(queue).toHaveBeenCalledTimes(2);
    expect(queue.mock.calls[1]![3].delayMinutes).toBe(36 * 60 - 30);
    const second = app.release().scheduler!.runId;
    expect(second).not.toBe(first);
    await app.actions.cancelRelease(app.release().id);
    expect(cancel).toHaveBeenLastCalledWith(ORG, 'Pagamentos MM', second);
    expect(app.release()).toMatchObject({ status: 'canceled' });
  });

  it('não agenda para mais longe do que o Azure espera', async () => {
    const app = host(fakes());
    await app.actions.recordConsent(CLIENT);
    await expect(app.actions.createRelease({ taskIds: ['t-4521'], scheduledFor: new Date(2026, 11, 30, 20, 0).toISOString() })).rejects.toThrow(/29 days/);
  });
});

describe('o congelamento de produção', () => {
  const rules = { weekdays: [5], monthEndDays: 2, dates: ['2026-12-24'] };

  it('sextas, fim de mês e datas, no dia de Brasília', () => {
    expect(freezeReason('2026-11-27T15:00:00.000Z', rules)).toEqual({ kind: 'weekday', weekday: 5 });
    // Quinta 23:30 em Brasília é sexta em UTC: ainda é quinta.
    expect(freezeReason('2026-11-27T02:30:00.000Z', rules)).toBeNull();
    expect(freezeReason('2026-11-29T15:00:00.000Z', rules)).toEqual({ kind: 'month-end', days: 2 });
    expect(freezeReason('2026-11-28T15:00:00.000Z', rules)).toBeNull();
    expect(freezeReason('2026-12-24T15:00:00.000Z', rules)).toEqual({ kind: 'date', date: '2026-12-24' });
    expect(freezeReason('2026-12-23T15:00:00.000Z', { weekdays: [], monthEndDays: 0, dates: [] })).toBeNull();
  });

  it('os feriados nacionais, com Carnaval, Sexta-feira Santa e Corpus Christi', () => {
    const days = nationalHolidays(2026);
    expect(days).toEqual(expect.arrayContaining(['2026-01-01', '2026-02-16', '2026-02-17', '2026-04-03', '2026-04-21', '2026-06-04', '2026-11-20', '2026-12-25']));
    expect(nationalHolidays(2027)).toEqual(expect.arrayContaining(['2027-02-08', '2027-03-26', '2027-05-27']));
  });

  it('recusa subir ou agendar num dia congelado, a não ser com um motivo, que vai no pull request', async () => {
    const services = fakes();
    const created = vi.spyOn(services.azure!, 'createPullRequest');
    const start = inHomologation(buildSampleSnapshot(NOW));
    const app = host(services, { ...start, settings: { ...start.settings, releaseFreeze: rules } });
    await app.actions.recordConsent(CLIENT);
    const friday = new Date(2026, 10, 27, 20, 0).toISOString();
    await expect(app.actions.createRelease({ taskIds: ['t-4521'], scheduledFor: friday })).rejects.toBeInstanceOf(FrozenError);
    expect(app.get().releases).toHaveLength(0);

    await app.actions.createRelease({ taskIds: ['t-4521'], scheduledFor: friday, freezeOverride: 'Correção urgente combinada com o gestor.' });
    await app.actions.settled();
    expect(app.release().freezeOverride).toMatchObject({ reason: 'Correção urgente combinada com o gestor.' });
    expect(created.mock.calls[0]![3].description).toContain('Correção urgente combinada com o gestor.');

    // Remarcar para outro dia congelado também pede o motivo; para um dia livre, não.
    await expect(app.actions.rescheduleRelease({ releaseId: app.release().id, scheduledFor: new Date(2026, 10, 29, 20, 0).toISOString() })).rejects.toBeInstanceOf(FrozenError);
    await app.actions.rescheduleRelease({ releaseId: app.release().id, scheduledFor: new Date(2026, 10, 26, 20, 0).toISOString() });
    expect(app.release()).toMatchObject({ scheduledFor: new Date(2026, 10, 26, 20, 0).toISOString(), freezeOverride: undefined });
  });
});

describe('as janelas de congelamento', () => {
  const fridayNight = { id: 'w1', label: 'Sexta à noite', from: { weekday: 5, time: '18:00' }, to: { weekday: 1, time: '08:00' } };
  const blackFriday = { id: 'p1', label: 'Black Friday', start: '2026-11-27T00:00', end: '2026-11-30T08:00' };
  const rules = { weekdays: [], monthEndDays: 0, dates: [], windows: [fridayNight], periods: [blackFriday] };

  it('uma janela da semana atravessa o fim de semana, no relógio de Brasília', () => {
    // Sexta 04/12: 17:59 em Brasília é livre; 18:00 congela até segunda 08:00.
    expect(freezeReason('2026-12-04T20:59:00.000Z', rules)).toBeNull();
    expect(freezeReason('2026-12-04T21:00:00.000Z', rules)).toEqual({ kind: 'window', label: 'Sexta à noite', until: '2026-12-07T11:00:00.000Z' });
    expect(freezeReason('2026-12-06T15:00:00.000Z', rules)).toMatchObject({ kind: 'window', until: '2026-12-07T11:00:00.000Z' });
    expect(freezeReason('2026-12-07T11:00:00.000Z', rules)).toBeNull();
    // Uma janela dentro do mesmo dia: quarta das 12:00 às 14:00.
    const lunch = { ...rules, periods: [], windows: [{ id: 'w2', label: '', from: { weekday: 3, time: '12:00' }, to: { weekday: 3, time: '14:00' } }] };
    expect(freezeReason('2026-12-09T15:30:00.000Z', lunch)).toEqual({ kind: 'window', label: '', until: '2026-12-09T17:00:00.000Z' });
    expect(freezeReason('2026-12-09T17:00:00.000Z', lunch)).toBeNull();
  });

  it('um período de data crítica vale do começo ao fim, e vem antes do resto', () => {
    expect(freezeReason('2026-11-27T02:59:00.000Z', rules)).toBeNull();
    expect(freezeReason('2026-11-27T03:00:00.000Z', rules)).toEqual({ kind: 'period', label: 'Black Friday', until: '2026-11-30T11:00:00.000Z' });
    expect(freezeReason('2026-11-28T15:00:00.000Z', { ...rules, weekdays: [6] })).toMatchObject({ kind: 'period' });
  });

  it('diz quando produção abre de novo, pulando um congelamento atrás do outro', () => {
    // Sexta 10:00 com a sexta congelada: o dia acaba à meia-noite, mas a janela segue até segunda 08:00.
    expect(nextUnfrozen('2026-12-04T13:00:00.000Z', { ...rules, weekdays: [5] })).toBe('2026-12-07T11:00:00.000Z');
    // E se a segunda for feriado, só na terça.
    expect(nextUnfrozen('2026-12-04T13:00:00.000Z', { ...rules, weekdays: [5], dates: ['2026-12-07'] })).toBe('2026-12-08T03:00:00.000Z');
    expect(nextUnfrozen('2026-12-02T13:00:00.000Z', rules)).toBe('2026-12-02T13:00:00.000Z');
    expect(nextUnfrozen('2026-12-02T13:00:00.000Z', { weekdays: [0, 1, 2, 3, 4, 5, 6], monthEndDays: 0, dates: [] })).toBeNull();
  });

  it('guarda só janelas e períodos que valem', () => {
    const saved = releaseFreeze({
      weekdays: [],
      dates: [],
      windows: [fridayNight, { from: { weekday: 9, time: '18:00' }, to: { weekday: 1, time: '08:00' } }, { from: { weekday: 1, time: '08:00' }, to: { weekday: 1, time: '08:00' } }, { from: { weekday: 1, time: '25:00' }, to: { weekday: 2, time: '08:00' } }],
      periods: [blackFriday, { start: '2026-12-02T10:00', end: '2026-12-01T10:00' }, { start: 'amanhã', end: '2026-12-01T10:00' }],
    });
    expect(saved.windows).toEqual([fridayNight]);
    expect(saved.periods).toEqual([blackFriday]);
    expect(releaseFreeze({ weekdays: [5] })).toMatchObject({ windows: [], periods: [] });
  });

  it('a exceção registra quem decidiu, por quê e qual regra valia', async () => {
    const services = fakes();
    const created = vi.spyOn(services.azure!, 'createPullRequest');
    const start = inHomologation(buildSampleSnapshot(NOW));
    const app = host(services, { ...start, settings: { ...start.settings, releaseFreeze: rules } });
    await app.actions.recordConsent(CLIENT);
    const fridayNightAt = new Date(2026, 10, 27, 20, 0).toISOString();
    await expect(app.actions.createRelease({ taskIds: ['t-4521'], scheduledFor: fridayNightAt })).rejects.toBeInstanceOf(FrozenError);
    await app.actions.createRelease({ taskIds: ['t-4521'], scheduledFor: fridayNightAt, freezeOverride: 'Correção fiscal com prazo legal.' });
    await app.actions.settled();
    expect(app.release().freezeOverride).toEqual({ reason: 'Correção fiscal com prazo legal.', by: expect.any(String), at: NOW.toISOString(), rule: 'Black Friday, até segunda, 30/11 às 08:00' });
    expect(created.mock.calls[0]![3].description).toContain('Exceção ao congelamento (Black Friday, até segunda, 30/11 às 08:00)');
  });

  it('uma Subida agendada que passa a cair num congelamento não sobe: o agendador no Azure para', async () => {
    const services = fakes({ pullRequestStatus: 'active' });
    const cancel = vi.spyOn(services.azure!, 'cancelRun');
    const autoComplete = vi.spyOn(services.azure!, 'setAutoComplete');
    const app = host(services);
    await app.promotion.findPipelines();
    await app.actions.recordConsent(CLIENT);
    await app.actions.createRelease({ taskIds: ['t-4521'], scheduledFor: '2026-11-25T23:00:00.000Z' });
    await app.actions.settled();
    const runId = app.release().scheduler!.runId;

    // Depois de agendar, alguém marca a noite de hoje como data crítica.
    const freeze = { weekdays: [], monthEndDays: 0, dates: [], periods: [{ id: 'p', label: 'Virada do ERP', start: '2026-11-25T18:00', end: '2026-11-26T06:00' }] };
    app.write({ ...app.get(), settings: { ...app.get().settings, releaseFreeze: freeze } });
    await app.actions.tick();
    expect(cancel).toHaveBeenCalledWith(ORG, 'Pagamentos MM', runId);
    expect(app.release()).toMatchObject({ status: 'missed', scheduler: undefined, problem: t.release.freeze.heldNow('Virada do ERP, até quinta, 26/11 às 06:00') });
    expect(app.task().history[0]?.text).toBe(t.release.freeze.heldHistory(app.release().name));

    app.at(new Date('2026-11-25T23:01:00.000Z'));
    await app.actions.tick();
    expect(autoComplete).not.toHaveBeenCalled();
  });

  it('pelo app: na hora marcada, num congelamento, nada sobe', async () => {
    const services = fakes({ pullRequestStatus: 'active' });
    const autoComplete = vi.spyOn(services.azure!, 'setAutoComplete');
    const app = host(services, onTheApp(inHomologation(buildSampleSnapshot(NOW))));
    await app.actions.recordConsent(CLIENT);
    await app.actions.createRelease({ taskIds: ['t-4521'], scheduledFor: '2026-11-25T23:00:00.000Z' });
    await app.actions.settled();
    app.write({ ...app.get(), settings: { ...app.get().settings, releaseFreeze: { weekdays: [3], monthEndDays: 0, dates: [] } } });
    app.at(new Date('2026-11-25T23:01:00.000Z'));
    await app.actions.tick();
    expect(autoComplete).not.toHaveBeenCalled();
    expect(app.release().status).toBe('missed');
    // Com um motivo, a pessoa sobe mesmo assim.
    await app.actions.rescheduleRelease({ releaseId: app.release().id, freezeOverride: 'O gestor liberou.' });
    expect(autoComplete).toHaveBeenCalled();
    expect(app.release().freezeOverride).toMatchObject({ reason: 'O gestor liberou.', rule: 'quarta é dia de congelamento' });
  });
});

describe('a reversão de uma Subida', () => {
  async function live(services: Services) {
    const app = host(services);
    await app.promotion.findPipelines();
    await app.actions.recordConsent(CLIENT);
    await app.actions.createRelease({ taskIds: ['t-4521'] });
    await app.actions.settled();
    await app.actions.tick();
    await app.actions.tick();
    await app.actions.tick();
    expect(app.release().status).toBe('live');
    return app;
  }

  it('abre um pull request que desfaz o merge da Subida em produção e, quando ele entra, sobe produção de novo', async () => {
    const services = fakes();
    const app = await live(services);
    const revert = vi.spyOn(services.repos!, 'prepareRevert');
    const created = vi.spyOn(services.azure!, 'createPullRequest');
    const run = vi.spyOn(services.azure!, 'runPipeline');

    await app.actions.rollbackRelease(app.release().id);
    expect(revert).toHaveBeenCalledWith(expect.objectContaining({ base: 'main', commit: FAKE_MERGE_COMMIT, branch: 'revert/2026-11-25-0930', message: t.rollback.commit('release/2026-11-25-0930') }));
    expect(created).toHaveBeenCalledWith(ORG, 'Pagamentos MM', 'portal-api', expect.objectContaining({ source: 'revert/2026-11-25-0930', target: 'main', workItemIds: [4521], autoComplete: true }));
    expect(app.release().rollback).toMatchObject({ status: 'pr-open', branches: [{ repository: 'portal-api', pullRequest: { id: expect.any(Number) } }] });
    expect(app.task().history[0]?.text).toBe(t.rollback.history.opened('release/2026-11-25-0930'));
    // Um segundo clique não abre outra reversão.
    await app.actions.rollbackRelease(app.release().id);
    expect(revert).toHaveBeenCalledTimes(1);

    await app.actions.tick();
    expect(run).toHaveBeenCalledWith(ORG, 'Pagamentos MM', expect.any(Number), { branch: 'main', stagesToSkip: ['DeployDev', 'DeployHml'], commit: FAKE_MERGE_COMMIT });
    expect(app.release().rollback?.status).toBe('pipeline-running');
    await app.actions.tick();
    await app.actions.tick();
    expect(app.release().rollback?.status).toBe('done');
    expect(app.task().history[0]?.text).toBe(t.rollback.history.done('release/2026-11-25-0930'));
  });

  it('só reverte o que está em produção', async () => {
    const app = host(fakes());
    await app.actions.recordConsent(CLIENT);
    await app.actions.createRelease({ taskIds: ['t-4521'] });
    await app.actions.settled();
    await expect(app.actions.rollbackRelease(app.release().id)).rejects.toThrow();
    expect(app.release().rollback).toBeUndefined();
  });

  it('o pull request da reversão abandonado: a tela diz, e dá para tentar de novo', async () => {
    const services = fakes();
    const app = await live(services);
    vi.spyOn(services.azure!, 'pullRequestInfo').mockResolvedValue({ status: 'abandoned', sourceCommit: FAKE_RELEASE_COMMIT });
    await app.actions.rollbackRelease(app.release().id);
    await app.actions.tick();
    expect(app.release().rollback).toMatchObject({ status: 'failed', problem: t.rollback.abandoned });
    vi.restoreAllMocks();
    await app.actions.rollbackRelease(app.release().id);
    expect(app.release().rollback?.status).toBe('pr-open');
  });
});

describe('as notas de versão da Subida', () => {
  it('a IA escreve a partir das tarefas e dos commits; as notas ficam na Subida e no pull request', async () => {
    const services = fakes();
    const write = vi.spyOn(services.ai!, 'writeReleaseNotes');
    const created = vi.spyOn(services.azure!, 'createPullRequest');
    const app = host(services);
    await app.actions.recordConsent(CLIENT);
    await app.actions.createRelease({ taskIds: ['t-4521'] });
    await app.actions.settled();
    expect(write).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'release/2026-11-25-0930', tasks: [expect.objectContaining({ cardId: 4521, kind: 'User Story', repositories: ['portal-api'], commits: ['fix/4521-20261125: parte 1', 'fix/4521-20261125: parte 2'] })] }),
      expect.anything(),
    );
    expect(app.release().notes).toMatchObject({ by: 'ai', text: expect.stringContaining('(#4521)'), technical: expect.stringContaining('notas técnicas') });
    expect(created.mock.calls[0]?.[3].description).toContain('## Notas de versão (escritas pela IA)');
    expect(created.mock.calls[0]?.[3].description).toContain('**O que entrou:**');
  });

  it('sem resposta da IA, a Subida segue com a lista das tarefas', async () => {
    const services = fakes();
    vi.spyOn(services.ai!, 'writeReleaseNotes').mockRejectedValue(new Error('fora do ar'));
    const app = host(services);
    await app.actions.recordConsent(CLIENT);
    await app.actions.createRelease({ taskIds: ['t-4521'] });
    await app.actions.settled();
    expect(app.release()).toMatchObject({ status: 'pr-open', notes: { by: 'plain', text: expect.stringContaining(app.task().title), technical: expect.stringContaining(app.task().title) } });
  });
});
