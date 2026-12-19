import { describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { ProductionIncident, Release, Variable } from '@shared/domain/model';
import { incidentActions } from '@shared/application/delivery/incidents';
import type { CloudWatchAlarm, HealthService, Services } from '@shared/application/ports';
import { causeOf, incidentConfig, incidentDraft, incidentGroups, isIncidentActive, keepIncidents, needsYou, newFirings, suspectRelease, systemOfIncident, withCleared, withTemplatesFilled } from '@shared/domain/delivery/incident';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { migrate, toPersisted } from '@shared/application/persisted';

const NOW = new Date('2026-12-11T22:40:00.000Z');
const ago = (minutes: number): string => new Date(NOW.getTime() - minutes * 60_000).toISOString();

const variables = (values: Record<string, string>): Variable[] =>
  Object.entries(values).map(([name, value]) => ({ name, value, set: true, source: 'you' as const }));

function release(extra: Partial<Release> = {}): Release {
  return {
    id: 'rel-1',
    name: 'release/2026-12-11-2200',
    createdAt: ago(120),
    status: 'live',
    taskIds: ['t-4498'],
    branches: [
      {
        repository: 'portal-api',
        branch: 'release/2026-12-11-2200',
        base: 'main',
        picked: [
          {
            taskId: 't-4498',
            commits: [
              { sha: 'aaa1111', subject: 'Ajusta o cálculo de juros da segunda via' },
              { sha: 'bbb2222', subject: 'Texto novo no e-mail' },
            ],
          },
        ],
        leftOut: [],
      },
    ],
    updatedAt: ago(40),
    ...extra,
  };
}

const incident = (extra: Partial<ProductionIncident> = {}): ProductionIncident => ({
  id: 'inc-1',
  alarm: 'prod-portal-api-5xx',
  since: ago(10),
  detectedAt: ago(9),
  logs: [{ group: '/ecs/portal-api-prod', count: 12, samples: ['ERROR NullReferenceException ao calcular os juros da segunda via'] }],
  status: 'new',
  systemId: 'portal',
  ...extra,
});

describe('as regras do erro em produção', () => {
  it('lê o modo de Administração: "propor" se nada foi dito', () => {
    expect(incidentConfig([]).mode).toBe('propor');
    expect(incidentConfig(variables({ PRODUCAO_ERRO_CARD: 'fazer', SAUDE_ALARMES: 'prod-' }))).toMatchObject({ mode: 'fazer', alarmPrefixes: ['prod-'] });
    expect(incidentConfig(variables({ PRODUCAO_ERRO_CARD: 'qualquer' })).mode).toBe('propor');
  });

  it('um disparo novo é um alarme em alarme que ainda não virou erro; o mesmo disparo não volta', () => {
    const alarms = [
      { name: 'prod-portal-api-5xx', state: 'ALARM' as const, since: ago(10) },
      { name: 'prod-disco', state: 'OK' as const, since: ago(500) },
      { name: 'prod-fila', state: 'ALARM' as const, since: ago(3000) },
    ];
    const fresh = newFirings(alarms, [], NOW.toISOString(), ago(24 * 60));
    expect(fresh.map((each) => each.name)).toEqual(['prod-portal-api-5xx']);
    expect(newFirings(alarms, [incident()], NOW.toISOString(), ago(24 * 60))).toEqual([]);
    // O mesmo alarme disparando de novo, mais tarde, é outro erro.
    expect(newFirings([{ name: 'prod-portal-api-5xx', state: 'ALARM', since: ago(1) }], [incident()], NOW.toISOString())).toHaveLength(1);
  });

  it('um alarme que voltou ao normal marca o erro como resolvido sozinho', () => {
    const cleared = withCleared([incident()], [{ name: 'prod-portal-api-5xx', state: 'OK' }], NOW.toISOString());
    expect(cleared[0]!.clearedAt).toBe(NOW.toISOString());
    expect(needsYou(cleared[0]!)).toBe(false);
    // Um alarme que não veio na lista (outro prefixo) não diz nada.
    expect(withCleared([incident()], [], NOW.toISOString())[0]!.clearedAt).toBeUndefined();
  });

  it('um monitor do Datadog sem nenhum grupo em alarme fecha os erros dele, pelo endereço', () => {
    const link = 'https://app.datadoghq.com/monitors/5';
    const fila = incident({ alarm: 'DLQ pedidos-dlq', link, source: 'datadog' });
    expect(withCleared([fila], [{ name: 'DLQ', state: 'OK', link }], NOW.toISOString())[0]!.clearedAt).toBe(NOW.toISOString());
    // Outro grupo do mesmo monitor ainda em alarme não segura este, que voltou ao normal.
    const alarms = [
      { name: 'DLQ pedidos-dlq', state: 'OK' as const, link },
      { name: 'DLQ pix-dlq', state: 'ALARM' as const, link },
    ];
    expect(withCleared([fila], alarms, NOW.toISOString())[0]!.clearedAt).toBe(NOW.toISOString());
  });

  it('o erro guardado com "{{queuename.name}}" ganha o nome do grupo em alarme', () => {
    const link = 'https://app.datadoghq.com/monitors/5';
    const old = incident({ alarm: 'DLQ {{queuename.name}}', link, source: 'datadog' });
    const alarms = [{ name: 'DLQ pedidos-dlq', state: 'ALARM' as const, since: ago(4), link }];
    const [filled] = withTemplatesFilled([old], alarms, NOW.toISOString());
    expect(filled).toMatchObject({ alarm: 'DLQ pedidos-dlq', since: ago(4) });
    expect(filled!.clearedAt).toBeUndefined();
    // Já tem erro aberto para esse grupo: o antigo se fecha.
    const twice = withTemplatesFilled([old, incident({ id: 'inc-2', alarm: 'DLQ pedidos-dlq', link, source: 'datadog' })], alarms, NOW.toISOString());
    expect(twice[0]!.clearedAt).toBe(NOW.toISOString());
    // E o mesmo disparo não vira outro erro.
    expect(newFirings(alarms, [filled!], NOW.toISOString())).toEqual([]);
  });

  it('a provável causa é a última Subida antes do disparo, há até três dias, e o commit que combina com os erros', () => {
    expect(suspectRelease([release()], ago(10))?.id).toBe('rel-1');
    expect(suspectRelease([release({ updatedAt: ago(5) })], ago(10))).toBeUndefined();
    expect(suspectRelease([release({ updatedAt: ago(4 * 24 * 60) })], ago(10))).toBeUndefined();
    const cause = causeOf({ releases: [release()], alarm: 'prod-portal-api-5xx', since: ago(10), logs: incident().logs, at: NOW.toISOString() });
    expect(cause).toMatchObject({ releaseId: 'rel-1', suspect: { sha: 'aaa1111' } });
    expect(causeOf({ releases: [], alarm: 'x', since: ago(10), logs: [], at: NOW.toISOString() })).toBeUndefined();
  });

  it('o sistema vem da Subida suspeita; sem ela, do nome do alarme', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const withRelease = { ...snapshot, releases: [release()] };
    expect(systemOfIncident(withRelease, { alarm: 'qualquer', logs: [], cause: { releaseId: 'rel-1', release: 'r', liveAt: ago(40) } })?.id).toBe(snapshot.tasks.find((task) => task.id === 't-4498')!.systemId);
    expect(systemOfIncident(snapshot, { alarm: 'prod-approver-api-latencia', logs: [] })?.id).toBe('approver');
    expect(systemOfIncident(snapshot, { alarm: 'nada-a-ver', logs: [] })).toBeUndefined();
  });

  it('a tarefa de bug leva o alarme, os erros dos logs, a provável causa e critérios verificáveis', () => {
    const draft = incidentDraft(incident({ cause: { releaseId: 'rel-1', release: 'release/2026-12-11-2200', liveAt: ago(40), suspect: { repository: 'portal-api', sha: 'aaa1111', subject: 'Ajusta juros' }, confidence: 'high' } }));
    expect(draft).toMatchObject({ title: 'Erro em produção: prod-portal-api-5xx', priority: 1, cardType: 'Bug', systemId: 'portal' });
    expect(draft.summary).toContain('NullReferenceException');
    expect(draft.summary).toContain('release/2026-12-11-2200');
    expect(draft.summary).toContain('aaa1111');
    expect(draft.acceptance.join(' ')).toContain('prod-portal-api-5xx');
  });

  it('guarda só os 30 mais novos', () => {
    const many = Array.from({ length: 40 }, (_, index) => incident({ id: `inc-${index}`, detectedAt: ago(index) }));
    const kept = keepIncidents(many);
    expect(kept).toHaveLength(30);
    expect(kept[0]!.id).toBe('inc-0');
  });
});

function fakeAws(alarms: CloudWatchAlarm[]): HealthService {
  return {
    available: () => true,
    alarms: vi.fn(async () => alarms),
    logErrors: vi.fn(async () => ({ count: 7, samples: ['ERROR NullReferenceException em Juros.cs:58'], more: false })),
  };
}

function host(mode: string, alarms: CloudWatchAlarm[]) {
  let snapshot: Snapshot = { ...buildSampleSnapshot(NOW), releases: [release()], variables: variables({ PRODUCAO_ERRO_CARD: mode, SAUDE_LOGS: '/ecs/portal-api-prod' }) };
  const services: Services = { health: fakeAws(alarms) };
  const createCard = vi.fn(async () => undefined);
  const runBugFlow = vi.fn(async () => undefined);
  let id = 0;
  const actions = incidentActions({
    read: () => snapshot,
    write: (next) => {
      snapshot = next;
    },
    context: () => ({ now: NOW.toISOString(), newId: (prefix: string) => `${prefix}-${++id}` }),
    services,
    createCard,
    runBugFlow,
  });
  return { actions, createCard, runBugFlow, snapshot: () => snapshot };
}

describe('o erro em produção, com a AWS', () => {
  const firing: CloudWatchAlarm[] = [{ name: 'prod-portal-api-5xx', state: 'ALARM', since: ago(10), reason: 'Threshold Crossed' }];

  it('em "propor", o alarme vira um erro esperando a pessoa, com os logs e a causa; nada é criado', async () => {
    const { actions, createCard, snapshot } = host('propor', firing);
    await actions.tick();
    const [found] = snapshot().incidents!;
    expect(found).toMatchObject({ alarm: 'prod-portal-api-5xx', status: 'new', cause: { releaseId: 'rel-1' } });
    expect(found!.logs[0]!.count).toBe(7);
    expect(createCard).not.toHaveBeenCalled();
    // A segunda olhada não repete o mesmo disparo.
    await actions.tick();
    expect(snapshot().incidents).toHaveLength(1);
  });

  it('"Criar card e chamar o agente" faz a tarefa de bug, o card e o fluxo de bug', async () => {
    const { actions, createCard, runBugFlow, snapshot } = host('propor', firing);
    await actions.tick();
    const incidentId = snapshot().incidents![0]!.id;
    const before = snapshot().tasks.length;
    await actions.makeIncidentCard(incidentId);
    const made = snapshot().incidents![0]!;
    expect(made.status).toBe('started');
    expect(snapshot().tasks).toHaveLength(before + 1);
    const task = snapshot().tasks.find((each) => each.id === made.taskId)!;
    expect(task).toMatchObject({ title: 'Erro em produção: prod-portal-api-5xx', priority: 1, cardType: 'Bug' });
    expect(createCard).toHaveBeenCalledWith(made.taskId);
    expect(runBugFlow).toHaveBeenCalledWith(made.taskId);
    // De novo: nada muda.
    await actions.makeIncidentCard(incidentId);
    expect(snapshot().tasks).toHaveLength(before + 1);
  });

  it('em "fazer", tudo começa sozinho; em "desligado", nada é olhado', async () => {
    const doing = host('fazer', firing);
    await doing.actions.tick();
    expect(doing.snapshot().incidents![0]!.status).toBe('started');
    expect(doing.runBugFlow).toHaveBeenCalledTimes(1);
    const off = host('desligado', firing);
    await off.actions.tick();
    expect(off.snapshot().incidents).toBeUndefined();
  });

  it('o card recusado fica dito, com a tarefa já criada', async () => {
    const { actions, createCard, snapshot } = host('propor', firing);
    createCard.mockRejectedValueOnce(new Error('TF401320: campo obrigatório'));
    await actions.tick();
    await actions.makeIncidentCard(snapshot().incidents![0]!.id);
    const found = snapshot().incidents![0]!;
    expect(found.status).toBe('failed');
    expect(found.problem).toContain('TF401320');
    expect(found.taskId).toBeDefined();
  });

  it('"Não é nada" deixa de lado, e o erro sobrevive a fechar e abrir o app', async () => {
    const { actions, snapshot } = host('propor', firing);
    await actions.tick();
    await actions.ignoreIncident(snapshot().incidents![0]!.id);
    expect(snapshot().incidents![0]!.status).toBe('ignored');
    const again = migrate(JSON.parse(JSON.stringify(toPersisted(snapshot(), NOW))));
    expect(again.incidents?.[0]).toMatchObject({ alarm: 'prod-portal-api-5xx', status: 'ignored' });
  });
});

describe('a lista de erros no Dashboard (incidentGroups)', () => {
  const base = (extra: Partial<ProductionIncident>): ProductionIncident => ({ id: 'x', alarm: 'a', since: ago(10), detectedAt: ago(10), logs: [], status: 'new', ...extra });

  it('junta o mesmo monitor que disparou de novo numa linha, e os que pedem atenção vêm primeiro', () => {
    const groups = incidentGroups([
      base({ id: 'old', alarm: 'quieto', status: 'ignored', since: ago(5) }),
      base({ id: 'dd-1', alarm: 'checkout 5xx', source: 'datadog', since: ago(60) }),
      base({ id: 'dd-2', alarm: 'checkout 5xx', source: 'datadog', since: ago(20) }),
      base({ id: 'cw', alarm: 'checkout 5xx', since: ago(30) }),
      base({ id: 'cleared', alarm: 'voltou', clearedAt: ago(1) }),
    ]);
    expect(groups.map((each) => each.latest.id)).toEqual(['dd-2', 'cw', 'cleared', 'old']);
    expect(groups[0]!.items.map((each) => each.id)).toEqual(['dd-2', 'dd-1']);
    expect(groups[0]!.waiting).toBe(2);
    expect(groups.filter((each) => each.active)).toHaveLength(2);
    expect(isIncidentActive(base({ status: 'started', war: { openedAt: ago(5), closedAt: ago(1) } as ProductionIncident['war'] }))).toBe(false);
  });
});
