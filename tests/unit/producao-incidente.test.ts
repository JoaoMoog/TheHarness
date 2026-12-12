import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProductionIncident, Release, Variable } from '@shared/domain/model';
import { createSampleApi } from '@shared/adapters/sample/api';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { sampleAwsCost } from '@shared/adapters/sample/production';
import { incidentTimeline, openedWar, rulesReport, statusDue, statusEveryMinutes, statusMessage } from '@shared/domain/delivery/war-room';
import { hotfixBranchName, hotfixBranchOf } from '@shared/domain/delivery/hotfix';
import type { Task } from '@shared/domain/model';
import { bancoVolta, dbRollbackText, dbScripts, isUndoScript, missingReverts, revertKey, rollbackScripts, undoOf } from '@shared/domain/delivery/db-revert';
import { costBySystem, costConfig, costJumps, costPeriod, readCostGroups, systemOfTag } from '@shared/domain/delivery/aws-cost';
import { parseCostAnswer } from '../../src/main/adapters/aws/cloudwatch';
import { migrate, toPersisted } from '@shared/application/persisted';

const NOW = new Date('2026-12-12T12:00:00.000Z');
const ago = (minutes: number): string => new Date(NOW.getTime() - minutes * 60_000).toISOString();
const variables = (values: Record<string, string>): Variable[] => Object.entries(values).map(([name, value]) => ({ name, value, set: true, source: 'you' as const }));

const incident = (extra: Partial<ProductionIncident> = {}): ProductionIncident => ({
  id: 'inc-1',
  alarm: 'prod-portal-api-5xx',
  since: ago(40),
  detectedAt: ago(39),
  logs: [{ group: '/ecs/portal-api-prod', count: 12, samples: ['ERROR NullReferenceException'] }],
  status: 'started',
  systemId: 'portal',
  ...extra,
});

describe('a sala de guerra do incidente', () => {
  const snapshot = buildSampleSnapshot(NOW);

  it('abre uma vez só e guarda quem abriu', () => {
    const opened = openedWar(incident(), ago(30), 'joao');
    expect(opened.war).toMatchObject({ openedAt: ago(30), by: 'joao', notes: [], updates: [] });
    expect(openedWar(opened, ago(1)).war!.openedAt).toBe(ago(30));
  });

  it('monta a linha do tempo em ordem: alarme, detecção, sala aberta, anotações', () => {
    const open = openedWar(incident(), ago(30));
    const withNote = { ...open, war: { ...open.war!, notes: [{ id: 'n1', at: ago(10), text: 'Olhando os logs', by: 'joao' }] } };
    const kinds = incidentTimeline(snapshot, withNote).map((entry) => entry.kind);
    expect(kinds.slice(0, 3)).toEqual(['fired', 'detected', 'opened']);
    expect(kinds).toContain('note');
    const times = incidentTimeline(snapshot, withNote).map((entry) => entry.at);
    expect([...times].sort()).toEqual(times);
  });

  it('a mensagem de status sai a cada N minutos (30 se nada foi dito, nunca menos de 10)', () => {
    expect(statusEveryMinutes([])).toBe(30);
    expect(statusEveryMinutes(variables({ INCIDENTE_STATUS_MIN: '15' }))).toBe(15);
    expect(statusEveryMinutes(variables({ INCIDENTE_STATUS_MIN: '2' }))).toBe(30);
    const open = openedWar(incident(), ago(31));
    expect(statusDue(open, 30, NOW)?.due).toBe(true);
    expect(statusDue({ ...open, war: { ...open.war!, updates: [{ at: ago(5) }] } } as ProductionIncident, 30, NOW)?.due).toBe(false);
    expect(statusDue(incident(), 30, NOW)).toBeNull();
    const message = statusMessage(snapshot, open, 30, NOW);
    expect(message).toContain('prod-portal-api-5xx');
    expect(message.split('\n').length).toBeGreaterThanOrEqual(4);
  });

  it('sem IA, o relatório sai pelas regras, com ações', () => {
    let id = 0;
    const closed = { ...openedWar(incident(), ago(30)), clearedAt: ago(2) };
    const report = rulesReport(snapshot, closed, NOW.toISOString(), (prefix) => `${prefix}-${++id}`);
    expect(report).toMatchObject({ status: 'done', by: 'rules' });
    expect(report.summary.length).toBeGreaterThan(0);
    expect(report.actions.length).toBeGreaterThan(0);
  });
});

describe('o hotfix guiado', () => {
  it('a branch leva o número do card e o título sem acento', () => {
    expect(hotfixBranchName({ id: 't-1', cardId: 4512, title: 'Erro na segunda via: juros' })).toMatch(/^hotfix\/4512-erro-segunda-via-juros/);
    expect(hotfixBranchName({ id: 't-1', title: 'Ação' })).toMatch(/^hotfix\/t-1-acao/);
  });

  it('sobe a branch do hotfix, ou a do agente só quando ela saiu de produção', () => {
    const repository = { id: 'r1', name: 'portal-api' };
    const base = { id: 't-1', cardId: 7, title: 'Boleto', hotfix: { startedAt: ago(5), bases: [{ repositoryId: 'r1', base: 'main' }] } };
    const own = hotfixBranchName(base);
    const task = (branch: string, fixBase?: string) =>
      ({ ...base, repositories: [{ repositoryId: 'r1', branch, unsentChanges: 0, changedFiles: 0 }], ...(fixBase ? { fix: { runId: 'f', status: 'done', startedAt: ago(4), branches: [{ repository: 'portal-api', branch, base: fixBase, changedFiles: ['a.cs'] }] } } : {}) }) as unknown as Task;
    expect(hotfixBranchOf(task(own), repository)).toBe(own);
    expect(hotfixBranchOf(task('fix/7-20261212', 'main'), repository)).toBe('fix/7-20261212');
    // O agente começou antes do hotfix, a partir da dev: essa branch não vai para produção.
    expect(hotfixBranchOf(task('fix/7-20261212', 'develop'), repository)).toBe(own);
    expect(hotfixBranchOf(task('feature/7'), repository)).toBe(own);
  });
});

describe('o script de banco com volta', () => {
  const file = (path: string, added = 10) => ({ repository: 'portal-api', path, added, removed: 0 });

  it('reconhece o script que desfaz pelo nome', () => {
    expect(isUndoScript('db/001_cria_tabela.down.sql')).toBe(true);
    expect(isUndoScript('db/rollback/001_cria_tabela.sql')).toBe(true);
    expect(isUndoScript('db/migrations/U3__juros.sql')).toBe(true);
    expect(isUndoScript('db/001_cria_tabela.sql')).toBe(false);
    expect(undoOf('db/migrations/V3__juros.sql', ['db/migrations/V3__juros.sql', 'db/migrations/U3__juros.sql'])).toBe('db/migrations/U3__juros.sql');
    expect(undoOf('db/001_cria.sql', ['db/001_cria.sql', 'db/001_cria.down.sql'])).toBe('db/001_cria.down.sql');
  });

  it('cada script fica com a volta dele: par, EF, escrita pela pessoa ou faltando', () => {
    const files = [file('db/001_cria.sql'), file('db/001_cria.down.sql'), file('src/Migrations/20261212_Juros.cs'), file('db/002_juros.sql'), file('db/003_indice.sql')];
    const given = { [revertKey('portal-api', 'db/003_indice.sql')]: { script: 'DROP INDEX ix;', by: 'person' as const, at: ago(1) } };
    const scripts = dbScripts('portal-api', files, given);
    const kinds = Object.fromEntries(scripts.map((each) => [each.path, each.coverage.kind]));
    expect(kinds).toEqual({ 'db/001_cria.sql': 'pair', 'src/Migrations/20261212_Juros.cs': 'framework', 'db/002_juros.sql': 'missing', 'db/003_indice.sql': 'given' });
    expect(missingReverts(scripts).map((each) => each.path)).toEqual(['db/002_juros.sql']);
    // A volta é na ordem contrária: o último a subir é o primeiro a voltar; o que falta não entra.
    const back = rollbackScripts(scripts);
    expect(back.map((each) => each.path)).toEqual(['db/003_indice.sql', 'src/Migrations/20261212_Juros.cs', 'db/001_cria.sql']);
    expect(dbRollbackText(back)).toContain('DROP INDEX ix;');
  });

  it('exige a volta se nada foi dito', () => {
    expect(bancoVolta([])).toBe('exigir');
    expect(bancoVolta(variables({ BANCO_VOLTA: 'avisar' }))).toBe('avisar');
  });
});

describe('o custo da AWS por sistema', () => {
  const snapshot = buildSampleSnapshot(NOW);

  it('só liga com a tag; o aviso começa em 30%', () => {
    expect(costConfig([])).toEqual({ alertPercent: 30 });
    expect(costConfig(variables({ AWS_CUSTO_TAG: 'sistema', AWS_CUSTO_ALERTA: '50' }))).toEqual({ tagKey: 'sistema', alertPercent: 50 });
  });

  it('pede desde o dia 1 do mês passado, para comparar os meses', () => {
    expect(costPeriod(NOW)).toEqual({ start: '2026-11-01', end: '2026-12-12' });
    expect(costPeriod(new Date('2026-03-31T10:00:00Z'))).toEqual({ start: '2026-02-01', end: '2026-03-31' });
  });

  it('acha o sistema pelo valor da tag', () => {
    expect(systemOfTag('portal', snapshot)?.id).toBe('portal');
    expect(systemOfTag('', snapshot)).toBeUndefined();
  });

  it('lê a resposta do Cost Explorer e separa por sistema, o mais caro primeiro', () => {
    const answer = parseCostAnswer(
      JSON.stringify({
        NextPageToken: 'p2',
        ResultsByTime: [
          {
            TimePeriod: { Start: '2026-12-10' },
            Estimated: true,
            Groups: [
              { Keys: ['sistema$portal'], Metrics: { UnblendedCost: { Amount: '12.5', Unit: 'USD' } } },
              { Keys: ['sistema$'], Metrics: { UnblendedCost: { Amount: '1.25', Unit: 'USD' } } },
            ],
          },
        ],
      }),
    );
    expect(answer).toMatchObject({ unit: 'USD', nextPageToken: 'p2' });
    expect(answer.results[0]).toMatchObject({ day: '2026-12-10', estimated: true });
    const days = readCostGroups(answer.results, 'sistema');
    expect(days[0]!.costs).toEqual({ portal: 12.5, '': 1.25 });

    const reading = sampleAwsCost(NOW);
    const costs = costBySystem(reading, snapshot);
    expect(costs[0]!.week).toBeGreaterThanOrEqual(costs[costs.length - 1]!.week);
    expect(costs.every((each) => each.daily.length <= 14)).toBe(true);
  });

  it('avisa quando o custo sobe depois de uma Subida do sistema', () => {
    const reading = sampleAwsCost(NOW);
    const portalTask = snapshot.tasks.find((task) => task.systemId === 'portal')!;
    const live: Release = { id: 'rel-x', name: 'release/x', createdAt: ago(5 * 24 * 60), updatedAt: ago(4 * 24 * 60), status: 'live', taskIds: [portalTask.id], branches: [] };
    const jumps = costJumps(reading, { ...snapshot, releases: [live] }, 30, NOW);
    expect(jumps.some((jump) => jump.tag === 'portal' && jump.percent >= 30)).toBe(true);
    expect(costJumps(reading, { ...snapshot, releases: [] }, 30, NOW)).toEqual([]);
  });
});

describe('guardar e ler de novo', () => {
  it('a sala de guerra, o hotfix e o custo sobrevivem a fechar o app', () => {
    const base = buildSampleSnapshot(NOW);
    const war = openedWar(incident(), ago(30), 'joao');
    const snapshot = {
      ...base,
      incidents: [{ ...war, war: { ...war.war!, notes: [{ id: 'n1', at: ago(3), text: 'Rollback pedido' }], impact: 'Segunda via fora do ar' } }],
      tasks: base.tasks.map((task, index) => (index === 0 ? { ...task, hotfix: { startedAt: ago(20), incidentId: 'inc-1', bases: [{ repositoryId: 'r1', base: 'main' }] } } : task)),
      awsCost: sampleAwsCost(NOW),
    };
    const back = migrate(JSON.parse(JSON.stringify(toPersisted(snapshot))));
    expect(back?.incidents?.[0]?.war).toMatchObject({ by: 'joao', impact: 'Segunda via fora do ar', notes: [{ text: 'Rollback pedido' }] });
    expect(back?.tasks?.[0]?.hotfix).toMatchObject({ incidentId: 'inc-1', bases: [{ base: 'main' }] });
    expect(back?.awsCost?.tagKey).toBe('sistema');
  });
});

describe('no app de exemplo, do alarme ao relatório', () => {
  afterEach(() => vi.useRealTimers());

  it('aceitar o erro abre a sala de guerra; encerrar escreve o relatório e cria os cards das ações', async () => {
    const api = createSampleApi({ agentDelayMs: 5, stageDelayMs: 5 });
    const first = api.getSnapshot().incidents!.find((each) => each.status === 'new')!;
    await api.makeIncidentCard(first.id);
    let current = api.getSnapshot().incidents!.find((each) => each.id === first.id)!;
    expect(current.war?.openedAt).toBeTruthy();

    await api.addIncidentNote(first.id, 'Pedi o rollback');
    await api.incidentStatusSent(first.id, 'status');
    current = api.getSnapshot().incidents!.find((each) => each.id === first.id)!;
    expect(current.war!.notes[0]!.text).toBe('Pedi o rollback');
    expect(current.war!.updates).toHaveLength(1);

    await api.closeIncident(first.id, { impact: 'Segunda via fora por 20 minutos' });
    await vi.waitFor(() => expect(api.getSnapshot().incidents!.find((each) => each.id === first.id)!.war!.report?.status).toBe('done'), { timeout: 3000 });
    current = api.getSnapshot().incidents!.find((each) => each.id === first.id)!;
    expect(current.war!.closedAt).toBeTruthy();
    expect(current.war!.report!.actions.length).toBeGreaterThan(0);

    const tasksBefore = api.getSnapshot().tasks.length;
    await api.makeIncidentActionCards(first.id);
    const report = api.getSnapshot().incidents!.find((each) => each.id === first.id)!.war!.report!;
    expect(report.actions.every((action) => action.taskId || action.problem)).toBe(true);
    expect(api.getSnapshot().tasks.length).toBeGreaterThan(tasksBefore);
  });

  it('o hotfix começa numa branch de produção e sobe fora da data com o motivo', async () => {
    const api = createSampleApi({ agentDelayMs: 5, stageDelayMs: 5 });
    const first = api.getSnapshot().incidents!.find((each) => each.status === 'new')!;
    const { taskId } = await api.startHotfix({ incidentId: first.id });
    const task = api.getSnapshot().tasks.find((each) => each.id === taskId)!;
    expect(task.hotfix?.incidentId).toBe(first.id);
    expect(task.repositories.every((each) => each.branch?.startsWith('hotfix/'))).toBe(true);
    await expect(api.shipHotfix({ taskId, reason: '' })).rejects.toThrow();
    await api.shipHotfix({ taskId, reason: 'Segunda via fora do ar' });
    const release = api.getSnapshot().releases.find((each) => each.hotfix);
    expect(release?.hotfix?.reason).toBe('Segunda via fora do ar');
    expect(release?.freezeOverride?.reason).toBe('Segunda via fora do ar');
  });

  it('o custo da AWS de exemplo aparece e pode ser lido de novo', async () => {
    const api = createSampleApi({ agentDelayMs: 5, stageDelayMs: 5 });
    expect(api.getSnapshot().awsCost?.days.length).toBeGreaterThan(0);
  });
});
