import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { AuditEntry, Promotion, Task } from '@shared/domain/model';
import { migrate, toPersisted, toSnapshot } from '@shared/application/persisted';
import { promotionActions } from '@shared/application/delivery/promotion';
import { releaseActions } from '@shared/application/delivery/release';
import type { Services } from '@shared/application/ports';
import { auditChanges, auditCsv, filterAudit, recoverAudit, withAudit } from '@shared/domain/delivery/audit';
import { environmentsBoard } from '@shared/domain/delivery/environments';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';

const NOW = new Date(2026, 10, 25, 9, 30);

const fakes = (): Services => createFakeServices({ delayMs: 0, projects: () => buildSampleSnapshot(NOW).azureProjects });

/** A tarefa 4521 pronta para subir: no ar em homologação, ou ainda em lugar nenhum. */
function withTask(snapshot: Snapshot, promotions: Task['promotions']): Snapshot {
  return {
    ...snapshot,
    releases: [],
    audit: [],
    tasks: snapshot.tasks.map((task) =>
      task.id === 't-4521'
        ? {
            ...task,
            stage: 'homologation' as const,
            clientValidation: 'waiting' as const,
            consent: undefined,
            repositories: [{ repositoryId: 'portal-api', branch: 'fix/4521-20261125', unsentChanges: 0, changedFiles: 2 }],
            promotions,
          }
        : task,
    ),
  };
}

/** Um motor pequeno, com o histórico ligado do mesmo jeito que no app: cada gravação passa por `withAudit`. */
function host(start: Snapshot) {
  let snapshot = start;
  let clock = NOW;
  let sequence = 0;
  const context = () => ({ now: clock.toISOString(), newId: (prefix: string) => `${prefix}-${++sequence}` });
  const base = {
    read: () => snapshot,
    write: (next: Snapshot) => {
      snapshot = withAudit(snapshot, next, context());
    },
    context,
    services: fakes(),
  };
  const promotion = promotionActions(base);
  const release = releaseActions({ ...base, refreshRun: promotion.refreshRun });
  return {
    promotion,
    release,
    get: () => snapshot,
    audit: (): AuditEntry[] => snapshot.audit,
    at: (when: Date) => {
      clock = when;
    },
  };
}

describe('o histórico das subidas', () => {
  it('registra cada passo de uma subida para Desenvolvimento: quem abriu e o que o Azure fez', async () => {
    const app = host(withTask(buildSampleSnapshot(NOW), { dev: { status: 'not-started' }, hml: { status: 'not-started' }, prod: { status: 'not-started' } }));
    await app.promotion.findPipelines();
    await app.promotion.promote({ taskId: 't-4521', environment: 'dev' });
    for (let round = 0; round < 4; round += 1) await app.promotion.tick();

    const steps = [...app.audit()].reverse().map((entry) => [entry.environment, entry.status, entry.how]);
    expect(steps).toEqual([
      // Com a revisão da IA, o pull request abre e a IA revisa antes de juntar.
      ['dev', 'reviewing', 'person'],
      ['dev', 'pipeline-running', 'azure'],
      ['dev', 'live', 'azure'],
    ]);
    const [live, , opened] = app.audit();
    // Quem abriu é a conta do Azure; o que o Azure fez não tem uma pessoa.
    expect(opened).toMatchObject({ by: 'voce@empresa.com.br', tasks: [{ id: 't-4521', cardId: 4521 }], repositories: ['portal-api'] });
    expect(live?.by).toBeUndefined();
    expect(live?.approvals).toEqual([{ kind: 'pull-request', by: '', taskId: 't-4521' }]);
    expect(live?.links?.some((link) => link.label.startsWith('PR '))).toBe(true);
  });

  it('uma subida marcada que começa sozinha conta como do agendamento', async () => {
    const app = host(withTask(buildSampleSnapshot(NOW), { dev: { status: 'not-started' }, hml: { status: 'not-started' }, prod: { status: 'not-started' } }));
    await app.promotion.promote({ taskId: 't-4521', environment: 'dev', scheduledFor: new Date(2026, 10, 25, 18, 0).toISOString() });
    app.at(new Date(2026, 10, 25, 18, 1));
    await app.promotion.tick();
    expect(app.audit().slice(0, 2).map((entry) => [entry.status, entry.how])).toEqual([
      ['reviewing', 'schedule'],
      ['scheduled', 'person'],
    ]);
  });

  it('produção: o de acordo e a Subida inteira, com a aprovação e a evidência de cada tarefa', async () => {
    const app = host(withTask(buildSampleSnapshot(NOW), { dev: { status: 'live' }, hml: { status: 'live' }, prod: { status: 'not-started' } }));
    await app.promotion.findPipelines();
    await app.release.recordConsent({ taskId: 't-4521', kind: 'client', by: 'Marina Duarte', evidence: 'Pode subir. token: ghp_abcdefghijklmnopqrstuvwxyz0123456789' });
    await app.release.createRelease({ taskIds: ['t-4521'] });
    await app.release.settled();
    for (let round = 0; round < 3; round += 1) await app.release.tick();

    const audit = app.audit();
    // Produção anda pela Subida: um registro por passo dela, nunca um a mais por tarefa.
    expect(audit.filter((entry) => entry.environment === 'prod' && entry.kind === 'promotion')).toEqual([]);
    expect(audit.find((entry) => entry.kind === 'consent')).toMatchObject({ how: 'person', approvals: [{ kind: 'client', by: 'Marina Duarte' }] });
    expect(audit.find((entry) => entry.kind === 'client-validation')).toMatchObject({ status: 'approved', environment: 'hml' });
    const live = audit.find((entry) => entry.kind === 'release' && entry.status === 'live');
    expect(live).toMatchObject({ release: 'release/2026-11-25-0930', how: 'azure', tasks: [{ id: 't-4521' }], approvals: [{ kind: 'client', by: 'Marina Duarte' }] });
    // A evidência vai sem segredo.
    expect(JSON.stringify(audit)).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz0123456789');
    const statuses = audit.filter((entry) => entry.kind === 'release').map((entry) => entry.status).reverse();
    expect(statuses).toEqual(['preparing', 'pr-open', 'pipeline-running', 'live']);
  });

  it('uma Subida cancelada fica registrada como da pessoa', async () => {
    const app = host(withTask(buildSampleSnapshot(NOW), { dev: { status: 'live' }, hml: { status: 'live' }, prod: { status: 'not-started' } }));
    await app.release.recordConsent({ taskId: 't-4521', kind: 'developer', by: 'João', evidence: 'Urgente.' });
    const release = await app.release.createRelease({ taskIds: ['t-4521'], scheduledFor: new Date(2026, 10, 26, 8, 0).toISOString() });
    // A Subida agendada já monta a branch e abre o pull request, e espera a hora.
    await app.release.settled();
    await app.release.cancelRelease(release.id);
    expect(app.audit().slice(0, 4).map((entry) => [entry.status, entry.how])).toEqual([
      ['canceled', 'person'],
      ['armed', 'azure'],
      ['preparing', 'person'],
      ['scheduled', 'person'],
    ]);
  });

  it('nada muda, nada é registrado', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const context = { now: NOW.toISOString(), newId: (prefix: string) => `${prefix}-1` };
    expect(withAudit(snapshot, { ...snapshot, inbox: [] }, context).audit).toBe(snapshot.audit);
    const renamed = { ...snapshot, tasks: snapshot.tasks.map((task) => ({ ...task, title: `${task.title}!` })) };
    expect(withAudit(snapshot, renamed, context).audit).toBe(snapshot.audit);
  });

  it('fica guardado no arquivo de dados, e quem já usava o app ganha o que as tarefas já dizem', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const back = toSnapshot(migrate(JSON.parse(JSON.stringify(toPersisted(snapshot, NOW)))), [], new Set(), NOW);
    expect(back.audit).toEqual(snapshot.audit);

    const { audit: _gone, ...before } = toPersisted(snapshot, NOW);
    const recovered = toSnapshot(migrate(JSON.parse(JSON.stringify(before))), [], new Set(), NOW).audit;
    expect(recovered.length).toBeGreaterThan(0);
    expect(recovered.every((entry) => entry.how === 'recovered' && entry.status === 'live' && entry.by === undefined)).toBe(true);
    expect(recovered).toEqual(recoverAudit(snapshot));
  });

  it('um registro estragado no arquivo fica de fora, e os outros ficam', () => {
    const state = toPersisted(buildSampleSnapshot(NOW), NOW);
    const raw = JSON.parse(JSON.stringify(state));
    raw.audit = [{ id: 'x' }, ...raw.audit];
    expect(migrate(raw).audit).toEqual(state.audit);
  });

  it('filtra por ambiente, pelo que chegou e por texto', () => {
    const audit = buildSampleSnapshot(NOW).audit;
    expect(filterAudit(audit, { environment: 'prod' }).every((entry) => entry.environment === 'prod')).toBe(true);
    expect(filterAudit(audit, { onlyOutcomes: true }).every((entry) => entry.status === 'live')).toBe(true);
    const byCard = filterAudit(audit, { text: '4412' });
    expect(byCard.length).toBeGreaterThan(0);
    expect(byCard.every((entry) => entry.tasks.some((task) => task.cardId === 4412))).toBe(true);
    expect(filterAudit(audit, { text: 'juros calculo' }).length).toBe(byCard.length);
  });

  it('o CSV abre no Excel: ponto e vírgula, aspas quando precisa e nenhuma fórmula', () => {
    const entry: AuditEntry = {
      id: 'a',
      at: '2026-11-25T12:00:00.000Z',
      kind: 'promotion',
      environment: 'hml',
      status: 'live',
      how: 'person',
      tasks: [{ id: 't', title: '=HYPERLINK("x"); "aspas"', cardId: 1 }],
    };
    const csv = auditCsv([entry], {
      header: ['Quando', 'Ambiente', 'O que', 'Tarefas', 'Subida', 'Repositórios', 'Quem', 'Aprovação', 'Links', 'Problema'],
      environment: () => 'Homologação',
      what: () => 'No ar',
      how: () => 'Você',
      approval: () => '',
    });
    const [header, row] = csv.trimEnd().split('\r\n');
    expect(header?.split(';')).toHaveLength(10);
    expect(row).toContain('"1 =HYPERLINK(""x""); ""aspas"""');
    expect(csvFormula('=SUM(A1)')).toBe("'=SUM(A1)");
  });
});

function csvFormula(title: string): string {
  const entry: AuditEntry = { id: 'a', at: 'x', kind: 'promotion', environment: 'dev', status: 'live', how: 'person', tasks: [{ id: 't', title }] };
  return auditCsv([entry], { header: [], environment: () => '', what: () => '', how: () => '', approval: () => '' }).split('\r\n')[1]!.split(';')[3]!;
}

describe('o painel de ambientes', () => {
  it('mostra, lado a lado, o que está no ar em cada ambiente, o que está subindo e o que espera', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const [portal] = environmentsBoard(snapshot, 'portal');
    expect(portal?.system?.id).toBe('portal');
    const [dev, hml, prod] = portal!.columns;
    expect([dev?.environment, hml?.environment, prod?.environment]).toEqual(['dev', 'hml', 'prod']);
    expect(dev?.live.map((each) => each.task.id)).toContain('t-4521');
    // A 4521 está marcada para homologação.
    expect(hml?.moving.find((each) => each.task.id === 't-4521')).toMatchObject({ status: 'scheduled' });
    expect(prod?.live.map((each) => each.task.id)).toContain('t-4412');
    // As mais novas primeiro.
    const dates = prod!.live.map((each) => each.at ?? '');
    expect([...dates].sort().reverse()).toEqual(dates);
    // Cada repositório do sistema, com a branch do ambiente.
    expect(prod?.branches.map((branch) => branch.repository)).toEqual(['portal-api', 'portal-web', 'portal-conciliacao']);
    expect(prod?.lastLanding?.at).toBeTruthy();
  });

  it('uma tarefa no ar em homologação e ainda não em produção espera produção', () => {
    const snapshot = withTask(buildSampleSnapshot(NOW), { dev: { status: 'live' }, hml: { status: 'live' }, prod: { status: 'not-started' } });
    const [portal] = environmentsBoard(snapshot, 'portal');
    expect(portal?.columns[2]?.waiting.map((task) => task.id)).toContain('t-4521');
    expect(portal?.columns[0]?.waiting).toEqual([]);
  });

  it('sem filtro, mostra todos os sistemas', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const boards = environmentsBoard(snapshot);
    expect(boards.map((board) => board.system?.id)).toEqual(expect.arrayContaining(snapshot.systems.map((system) => system.id)));
  });
});

describe('quem fez', () => {
  it('subir agora uma subida marcada para mais tarde é da pessoa, não do agendamento', async () => {
    const app = host(withTask(buildSampleSnapshot(NOW), { dev: { status: 'not-started' }, hml: { status: 'not-started' }, prod: { status: 'not-started' } }));
    await app.promotion.promote({ taskId: 't-4521', environment: 'dev', scheduledFor: new Date(2026, 10, 25, 18, 0).toISOString() });
    await app.promotion.promote({ taskId: 't-4521', environment: 'dev' });
    expect(app.audit()[0]).toMatchObject({ status: 'reviewing', how: 'person', by: 'voce@empresa.com.br' });
  });
});

describe('quem fez, com a revisão da IA', () => {
  const task = (status: Promotion['status'], extra: Partial<Promotion> = {}) => {
    const snapshot = withTask(buildSampleSnapshot(NOW), { dev: { status, ...extra }, hml: { status: 'not-started' }, prod: { status: 'not-started' } });
    return snapshot;
  };
  const how = (from: Snapshot, to: Snapshot) =>
    auditChanges(from, to, { now: NOW.toISOString(), newId: (prefix) => `${prefix}-1` }).map((entry) => [entry.status, entry.how]);

  it('subir mesmo assim, com a IA segurando, é da pessoa; a IA liberar é do Azure', () => {
    expect(how(task('review-blocked'), task('pr-open', { aiReview: { runId: 'rv', status: 'done', startedAt: NOW.toISOString(), findings: [], overriddenAt: NOW.toISOString() } }))).toEqual([['pr-open', 'person']]);
    expect(how(task('reviewing'), task('pr-open'))).toEqual([['pr-open', 'azure']]);
    expect(how(task('review-blocked'), task('reviewing'))).toEqual([['reviewing', 'person']]);
  });
});
