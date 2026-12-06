import { describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { Release, Variable } from '@shared/domain/model';
import { healthActions } from '@shared/application/delivery/health';
import type { CloudWatchAlarm, HealthService, Services } from '@shared/application/ports';
import { healthConfig, judgeHealth, shouldStartWatching } from '@shared/domain/delivery/health';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { awsProblem, createCloudWatchService, parseAlarms } from '../../src/main/adapters/aws/cloudwatch';

const LIVE_AT = new Date('2026-12-02T14:00:00.000Z');
const minutes = (n: number): Date => new Date(LIVE_AT.getTime() + n * 60_000);

const variables = (values: Record<string, string>): Variable[] =>
  Object.entries(values).map(([name, value]) => ({ name, value, set: true, source: 'you' as const }));

function liveRelease(extra: Partial<Release> = {}): Release {
  return {
    id: 'rel-1',
    name: 'release/2026-12-02-1100',
    createdAt: '2026-12-02T13:00:00.000Z',
    status: 'live',
    taskIds: ['t-4521'],
    branches: [],
    updatedAt: LIVE_AT.toISOString(),
    ...extra,
  };
}

function fakeAws(over: Partial<HealthService> = {}): HealthService & { alarms: ReturnType<typeof vi.fn>; logErrors: ReturnType<typeof vi.fn> } {
  return {
    available: () => true,
    alarms: vi.fn(async (): Promise<CloudWatchAlarm[]> => [{ name: 'prod-api-5xx', state: 'OK' }]),
    logErrors: vi.fn(async () => ({ count: 0, samples: [], more: false })),
    ...over,
  } as never;
}

function host(health: HealthService | undefined, release = liveRelease(), values: Record<string, string> = { SAUDE_LOGS: '/ecs/portal-prod', SAUDE_ALARMES: 'prod-' }) {
  let snapshot: Snapshot = { ...buildSampleSnapshot(LIVE_AT), releases: [release], variables: variables(values) };
  let clock = minutes(1);
  const services: Services = health ? { health } : {};
  const actions = healthActions({
    read: () => snapshot,
    write: (next) => {
      snapshot = next;
    },
    context: () => ({ now: clock.toISOString(), newId: (prefix: string) => `${prefix}-new` }),
    services,
  });
  return {
    actions,
    at: (when: Date) => {
      clock = when;
    },
    health: () => snapshot.releases[0]!.health!,
    history: () => snapshot.tasks.find((task) => task.id === 't-4521')!.history.map((entry) => entry.text),
  };
}

describe('as regras da saúde de produção', () => {
  it('lê a configuração de Administração, com os padrões', () => {
    expect(healthConfig([])).toMatchObject({ minutes: 30, alarmPrefixes: [], logGroups: [], errorLimit: 20, errorPattern: '?ERROR ?Error ?Exception' });
    expect(healthConfig(variables({ SAUDE_JANELA_MINUTOS: '45', SAUDE_LOGS: '/a, /b;/a', SAUDE_ALARMES: 'prod-,api-' }))).toMatchObject({
      minutes: 45,
      logGroups: ['/a', '/b'],
      alarmPrefixes: ['prod-', 'api-'],
    });
  });

  it('só começa a olhar uma Subida que ficou no ar dentro da janela', () => {
    expect(shouldStartWatching(liveRelease(), minutes(5).toISOString(), 30)).toBe(true);
    expect(shouldStartWatching(liveRelease(), minutes(31).toISOString(), 30)).toBe(false);
    expect(shouldStartWatching(liveRelease(), minutes(5).toISOString(), 0)).toBe(false);
    expect(shouldStartWatching(liveRelease({ status: 'pipeline-running' }), minutes(5).toISOString(), 30)).toBe(false);
  });

  it('um alarme que disparou depois da Subida é ruim; um que já estava, atenção', () => {
    const startedAt = LIVE_AT.toISOString();
    const after = { name: 'prod-api-5xx', since: minutes(3).toISOString() };
    const before = { name: 'prod-disk', since: minutes(-60).toISOString() };
    expect(judgeHealth({ firing: [after], errors: [], startedAt, errorLimit: 20 })).toBe('bad');
    expect(judgeHealth({ firing: [before], errors: [], startedAt, errorLimit: 20 })).toBe('attention');
    expect(judgeHealth({ firing: [], errors: [{ group: '/a', count: 3, samples: [] }], startedAt, errorLimit: 20 })).toBe('attention');
    expect(judgeHealth({ firing: [], errors: [{ group: '/a', count: 21, samples: [] }], startedAt, errorLimit: 20 })).toBe('bad');
    expect(judgeHealth({ firing: [], errors: [{ group: '/a', count: 0, samples: [] }], startedAt, errorLimit: 20 })).toBe('ok');
  });
});

describe('a conferida da saúde depois da Subida', () => {
  it('olha os alarmes e os logs desde que a Subida ficou no ar e termina saudável no fim da janela', async () => {
    const aws = fakeAws();
    const app = host(aws);
    await app.actions.tick();
    expect(app.health()).toMatchObject({ status: 'watching', startedAt: LIVE_AT.toISOString(), minutes: 30, checks: 1, verdict: 'ok', alarmsWatched: 1 });
    expect(aws.alarms).toHaveBeenCalledWith(['prod-']);
    expect(aws.logErrors).toHaveBeenCalledWith({ group: '/ecs/portal-prod', pattern: '?ERROR ?Error ?Exception', from: LIVE_AT.toISOString(), to: minutes(1).toISOString() });
    expect(app.history()[0]).toContain('conferindo a saúde de produção por 30 min');

    // Um minuto depois ainda é cedo para perguntar de novo.
    app.at(minutes(2));
    await app.actions.tick();
    expect(aws.alarms).toHaveBeenCalledTimes(1);

    app.at(minutes(31));
    await app.actions.tick();
    expect(app.health()).toMatchObject({ status: 'done', worst: 'ok', checks: 2 });
    // Os erros contam só até o fim da janela.
    expect(aws.logErrors).toHaveBeenLastCalledWith(expect.objectContaining({ to: minutes(30).toISOString() }));
    expect(app.history()[0]).toContain('Produção saudável nos 30 min');

    await app.actions.tick();
    expect(aws.alarms).toHaveBeenCalledTimes(2);
  });

  it('avisa uma vez quando produção fica ruim, e o pior visto fica', async () => {
    const aws = fakeAws();
    aws.alarms.mockResolvedValue([{ name: 'prod-api-5xx', state: 'ALARM', reason: 'Threshold Crossed', since: minutes(4).toISOString() }]);
    aws.logErrors.mockResolvedValue({ count: 42, samples: ['ERROR NullPointerException at Pedido.salvar'], more: true });
    const app = host(aws);
    app.at(minutes(5));
    await app.actions.tick();
    expect(app.health()).toMatchObject({
      verdict: 'bad',
      worst: 'bad',
      warnedAt: minutes(5).toISOString(),
      firing: [{ name: 'prod-api-5xx', reason: 'Threshold Crossed' }],
      firedAfter: ['prod-api-5xx'],
      errors: [{ group: '/ecs/portal-prod', count: 42, more: true, samples: ['ERROR NullPointerException at Pedido.salvar'] }],
    });
    expect(app.history()[0]).toBe('Produção com problema depois de release/2026-12-02-1100: o alarme prod-api-5xx disparou; 42+ erros em /ecs/portal-prod.');

    // Voltou ao normal: agora está bem, mas o pior visto e o aviso ficam.
    aws.alarms.mockResolvedValue([{ name: 'prod-api-5xx', state: 'OK' }]);
    aws.logErrors.mockResolvedValue({ count: 0, samples: [], more: false });
    app.at(minutes(8));
    await app.actions.tick();
    expect(app.health()).toMatchObject({ verdict: 'ok', worst: 'bad', warnedAt: minutes(5).toISOString(), firedAfter: ['prod-api-5xx'] });
    expect(app.history().filter((text) => text.startsWith('Produção com problema'))).toHaveLength(1);
  });

  it('uma conferida que não deu guarda o motivo e espera a próxima', async () => {
    const aws = fakeAws();
    aws.alarms.mockRejectedValue(new Error('AccessDenied: not authorized to perform cloudwatch:DescribeAlarms'));
    aws.logErrors.mockRejectedValue(new Error('ResourceNotFoundException: The specified log group does not exist.'));
    const app = host(aws);
    await app.actions.tick();
    expect(app.health()).toMatchObject({ status: 'watching', checks: 0, problem: expect.stringContaining('AccessDenied') });
    expect(app.health().verdict).toBeUndefined();
  });

  it('sem a AWS conectada, a Subida diz que a saúde não foi conferida', async () => {
    const app = host(fakeAws({ available: () => false }));
    await app.actions.tick();
    expect(app.health()).toMatchObject({ status: 'unavailable', checks: 0 });
    expect(app.history()[0]).toContain('a AWS não está conectada');
  });

  it('com a janela em 0, nada é conferido', async () => {
    const aws = fakeAws();
    const app = host(aws, liveRelease(), { SAUDE_JANELA_MINUTOS: '0' });
    await app.actions.tick();
    expect(aws.alarms).not.toHaveBeenCalled();
  });
});

describe('o CloudWatch de verdade', () => {
  const XML = `<DescribeAlarmsResponse xmlns="http://monitoring.amazonaws.com/doc/2010-08-01/">
  <DescribeAlarmsResult>
    <MetricAlarms>
      <member>
        <AlarmName>prod-api-5xx</AlarmName>
        <StateValue>ALARM</StateValue>
        <StateReason>Threshold Crossed: 1 datapoint [12.0] was greater than the threshold (5.0) &amp; more.</StateReason>
        <StateUpdatedTimestamp>2026-12-02T14:06:00.000Z</StateUpdatedTimestamp>
        <StateTransitionedTimestamp>2026-12-02T14:04:00.000Z</StateTransitionedTimestamp>
        <Dimensions><member><Name>ApiName</Name><Value>portal</Value></member></Dimensions>
      </member>
      <member>
        <AlarmName>prod-disk</AlarmName>
        <StateValue>OK</StateValue>
      </member>
    </MetricAlarms>
    <CompositeAlarms/>
    <NextToken>abc==</NextToken>
  </DescribeAlarmsResult>
</DescribeAlarmsResponse>`;

  it('lê os alarmes da resposta em XML', () => {
    expect(parseAlarms(XML)).toEqual({
      alarms: [
        { name: 'prod-api-5xx', state: 'ALARM', reason: 'Threshold Crossed: 1 datapoint [12.0] was greater than the threshold (5.0) & more.', since: '2026-12-02T14:04:00.000Z' },
        { name: 'prod-disk', state: 'OK' },
      ],
      nextToken: 'abc==',
    });
  });

  it('diz o que a AWS disse quando recusa', () => {
    expect(awsProblem(400, '{"__type":"com.amazon#ResourceNotFoundException","message":"The specified log group does not exist."}')).toBe(
      'ResourceNotFoundException: The specified log group does not exist.',
    );
    expect(awsProblem(403, '<ErrorResponse><Error><Code>AccessDenied</Code><Message>not authorized</Message></Error></ErrorResponse>')).toBe('AccessDenied: not authorized');
  });

  it('pergunta assinado e conta os erros por página', async () => {
    const calls: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
    const pages = [
      { events: [{ message: 'ERROR a' }, { message: 'ERROR b' }], nextToken: 'p2' },
      { events: [{ message: 'ERROR c' }] },
    ];
    const fetch = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, headers: init.headers as Record<string, string>, body: String(init.body) });
      if (url.startsWith('https://monitoring.')) return new Response(XML.replace('<NextToken>abc==</NextToken>', ''), { status: 200 });
      return new Response(JSON.stringify(pages.shift()), { status: 200 });
    });
    const service = createCloudWatchService({
      settings: () => ({ region: 'sa-east-1' }),
      connected: () => true,
      fetch: fetch as never,
      credentials: async () => ({ accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'secret' }),
    });
    expect(service.available()).toBe(true);
    const alarms = await service.alarms(['prod-']);
    expect(alarms.map((alarm) => alarm.name)).toEqual(['prod-api-5xx', 'prod-disk']);
    expect(calls[0]!.url).toBe('https://monitoring.sa-east-1.amazonaws.com/');
    expect(calls[0]!.body).toContain('Action=DescribeAlarms');
    expect(calls[0]!.body).toContain('AlarmNamePrefix=prod-');
    expect(calls[0]!.headers['authorization']).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/\d{8}\/sa-east-1\/monitoring\/aws4_request/);

    const found = await service.logErrors({ group: '/ecs/portal-prod', pattern: '?ERROR', from: LIVE_AT.toISOString(), to: minutes(10).toISOString() });
    expect(found).toEqual({ count: 3, samples: ['ERROR a', 'ERROR b', 'ERROR c'], more: false });
    const logs = calls.filter((call) => call.url.startsWith('https://logs.'));
    expect(logs).toHaveLength(2);
    expect(logs[0]!.headers['x-amz-target']).toBe('Logs_20140328.FilterLogEvents');
    expect(JSON.parse(logs[1]!.body)).toMatchObject({ logGroupName: '/ecs/portal-prod', filterPattern: '?ERROR', startTime: LIVE_AT.getTime(), nextToken: 'p2' });
  });

  it('uma chave só do Bedrock não assina', () => {
    const service = createCloudWatchService({ settings: () => ({ region: 'us-east-1', bedrockKeyOnly: true }), connected: () => true, fetch: vi.fn() as never });
    expect(service.available()).toBe(false);
  });
});
