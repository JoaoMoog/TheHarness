import { describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { DatadogMonitor, Variable } from '@shared/domain/model';
import { datadogActions } from '@shared/application/delivery/datadog';
import { incidentActions } from '@shared/application/delivery/incidents';
import { connectedActions } from '@shared/application/connections/connected';
import { ConnectError } from '@shared/application/ports';
import type { DatadogService, Services } from '@shared/application/ports';
import { appBase, datadogAlarms, datadogConfig, firingTitles, groupTags, monitorTitle, errorQuery, errorsRising, mcpUrl, monitorLink, monitorState, serviceLogsLink, servicesHealth, servicesOfTags } from '@shared/domain/delivery/datadog';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { migrate, toPersisted } from '@shared/application/persisted';
import { authHeaders, createDatadogService, datadogProblem, isReadOnlyTool, parseCounts, parseMonitors, timeOf } from '../../src/main/adapters/datadog/datadog';
import { McpHttpError, createMcpClient, parseEventStream, toolText } from '../../src/main/adapters/datadog/mcp';
import { clipResult, externalToolsNote, EXTERNAL_RESULT_LIMIT } from '../../src/main/adapters/ai/external-tools';

const NOW = new Date('2026-12-12T11:00:00.000Z');
const ago = (minutes: number): string => new Date(NOW.getTime() - minutes * 60_000).toISOString();

const variables = (values: Record<string, string>): Variable[] =>
  Object.entries(values).map(([name, value]) => ({ name, value, set: true, source: 'you' as const }));

const monitor = (extra: Partial<DatadogMonitor> & Pick<DatadogMonitor, 'id' | 'name'>): DatadogMonitor => ({ state: 'ok', services: [], ...extra });

describe('as regras do Datadog', () => {
  it('lê o site, o ambiente, os serviços e o filtro de Administração', () => {
    expect(datadogConfig([])).toEqual({ site: 'datadoghq.com', app: 'https://app.datadoghq.com', services: [], monitorQuery: '' });
    expect(datadogConfig(variables({ DATADOG_SITE: 'datadoghq.eu', DATADOG_AMBIENTE: ' prod ', DATADOG_SERVICOS: 'portal-api, boletos-worker;', DATADOG_MONITORES: 'team:pagamentos' }))).toEqual({
      site: 'datadoghq.eu',
      app: 'https://app.datadoghq.eu',
      env: 'prod',
      services: ['portal-api', 'boletos-worker'],
      monitorQuery: 'team:pagamentos',
    });
    // Um site que não existe vale o padrão.
    expect(datadogConfig(variables({ DATADOG_SITE: 'ddog-gov.com' })).site).toBe('datadoghq.com');
  });

  it('monta os endereços de cada site', () => {
    expect(mcpUrl('datadoghq.com')).toBe('https://mcp.datadoghq.com/v1/mcp?toolsets=core,alerting,apm,error-tracking');
    expect(mcpUrl('us3.datadoghq.com')).toMatch(/^https:\/\/mcp\.us3\.datadoghq\.com\/v1\/mcp\?/);
    expect(mcpUrl('datadoghq.eu')).toMatch(/^https:\/\/mcp\.datadoghq\.eu\/v1\/mcp\?/);
    expect(appBase('datadoghq.com')).toBe('https://app.datadoghq.com');
    expect(appBase('datadoghq.eu')).toBe('https://app.datadoghq.eu');
    expect(appBase('us5.datadoghq.com')).toBe('https://us5.datadoghq.com');
    expect(monitorLink('datadoghq.com', 42)).toBe('https://app.datadoghq.com/monitors/42');
    expect(serviceLogsLink('datadoghq.com', 'portal-api', 'prod')).toBe(`https://app.datadoghq.com/logs?query=${encodeURIComponent('status:error env:prod service:portal-api')}`);
    expect(errorQuery()).toBe('status:error');
  });

  it('entende o estado e os serviços de um monitor', () => {
    expect(['Alert', 'Warn', 'No Data', 'OK', 'Ignored', undefined].map(monitorState)).toEqual(['alert', 'warn', 'nodata', 'ok', 'other', 'other']);
    expect(servicesOfTags(['env:prod', 'service:portal-api', 'Service:boletos', 'service:portal-api', 'service:'])).toEqual(['portal-api', 'boletos']);
  });

  it('junta a saúde por serviço: o pior monitor, os erros, e os que pedem atenção primeiro', () => {
    const health = servicesHealth({
      monitors: [
        monitor({ id: 1, name: 'latência', state: 'warn', services: ['portal-api'] }),
        monitor({ id: 2, name: '5xx', state: 'ok', services: ['portal-api'] }),
        monitor({ id: 3, name: 'fila parada', state: 'alert', services: ['boletos-worker'] }),
        monitor({ id: 4, name: 'sem tráfego', state: 'nodata', services: ['approver-api'] }),
        monitor({ id: 5, name: 'silenciado', state: 'other', services: ['approver-api'] }),
      ],
      errors: { 'portal-api': 40, 'boletos-worker': 3, 'so-nos-logs': 9 },
      errorsBefore: { 'portal-api': 10 },
    });
    expect(health.map((each) => [each.name, each.state, each.errors])).toEqual([
      ['boletos-worker', 'alert', 3],
      ['portal-api', 'warn', 40],
      ['approver-api', 'nodata', 0],
      ['so-nos-logs', 'ok', 9],
    ]);
    expect(health[0]!.firing).toEqual(['fila parada']);
    expect(health[1]).toMatchObject({ monitors: 2, firing: ['latência'], errorsBefore: 10 });
    expect(health[2]!.monitors).toBe(2);
    expect(errorsRising(health[1]!)).toBe(true);
    expect(errorsRising({ errors: 3, errorsBefore: 0 })).toBe(false);
    expect(errorsRising({ errors: 30, errorsBefore: 20 })).toBe(false);
  });

  it('sem acesso aos logs, os serviços vêm sem a contagem; com uma lista, só os dela', () => {
    const monitors = [monitor({ id: 1, name: 'a', state: 'alert', services: ['portal-api'] }), monitor({ id: 2, name: 'b', services: ['gateway'] })];
    expect(servicesHealth({ monitors })[0]).not.toHaveProperty('errors');
    expect(servicesHealth({ monitors, only: ['Gateway'] }).map((each) => each.name)).toEqual(['gateway']);
  });

  it('os monitores em alerta viram alarmes no formato do erro em produção, com o endereço', () => {
    const alarms = datadogAlarms('datadoghq.eu', [
      monitor({ id: 7, name: 'fila', state: 'alert', services: ['boletos'], triggeredAt: ago(5), query: 'max(last_5m):x > 1' }),
      monitor({ id: 8, name: 'latência', state: 'warn' }),
      monitor({ id: 9, name: 'sem dados', state: 'nodata' }),
    ]);
    expect(alarms).toEqual([
      { name: 'fila', state: 'ALARM', reason: 'max(last_5m):x > 1', since: ago(5), link: 'https://app.datadoghq.eu/monitors/7', services: ['boletos'] },
      { name: 'latência', state: 'OK', link: 'https://app.datadoghq.eu/monitors/8', services: [] },
      { name: 'sem dados', state: 'INSUFFICIENT_DATA', link: 'https://app.datadoghq.eu/monitors/9', services: [] },
    ]);
  });

  it('as variáveis do nome ({{queuename.name}}) viram os valores do grupo que disparou', () => {
    expect(groupTags('queuename:pedidos-dlq,functionname:pagar,url:http://x')).toEqual({ queuename: 'pedidos-dlq', functionname: 'pagar', url: 'http://x' });
    expect(groupTags('*')).toEqual({});
    const name = 'Visible message em DLQ {{queuename.name}} ({{ functionName.name }})';
    expect(monitorTitle(name, 'queuename:pedidos-dlq,functionname:pagar')).toBe('Visible message em DLQ pedidos-dlq (pagar)');
    // Sem o grupo, as variáveis saem sem deixar parênteses vazios.
    expect(monitorTitle(name)).toBe('Visible message em DLQ');
    expect(monitorTitle('{{#is_alert}}Erro{{/is_alert}} em {{host.name}} - {{value}}', 'host:web-01')).toBe('Erro em web-01');
    // O nome sem variáveis ganha os valores do grupo, para dois grupos não parecerem o mesmo erro.
    expect(monitorTitle('Fila com mensagens', 'queuename:a,env:prod')).toBe('Fila com mensagens · a');
    expect(monitorTitle('CPU alta', '*')).toBe('CPU alta');
  });

  it('um monitor com grupos vira um alarme por grupo, e a saúde diz cada fila', () => {
    const dlq = monitor({
      id: 5,
      name: 'Visible message em DLQ {{queuename.name}}',
      state: 'alert',
      services: ['filas'],
      triggeredAt: ago(2),
      groups: [
        { name: 'queuename:pedidos-dlq,service:pedidos', state: 'alert', triggeredAt: ago(3) },
        { name: 'queuename:pix-dlq', state: 'warn', triggeredAt: ago(30) },
        { name: 'queuename:boletos-dlq', state: 'ok' },
      ],
    });
    expect(datadogAlarms('datadoghq.com', [dlq])).toEqual([
      { name: 'Visible message em DLQ pedidos-dlq', state: 'ALARM', since: ago(3), link: 'https://app.datadoghq.com/monitors/5', services: ['filas', 'pedidos'] },
      { name: 'Visible message em DLQ pix-dlq', state: 'OK', since: ago(30), link: 'https://app.datadoghq.com/monitors/5', services: ['filas'] },
      { name: 'Visible message em DLQ boletos-dlq', state: 'OK', since: ago(2), link: 'https://app.datadoghq.com/monitors/5', services: ['filas'] },
    ]);
    expect(firingTitles(dlq)).toEqual(['Visible message em DLQ pedidos-dlq', 'Visible message em DLQ pix-dlq']);
    expect(servicesHealth({ monitors: [dlq] })[0]!.firing).toEqual(['Visible message em DLQ pedidos-dlq', 'Visible message em DLQ pix-dlq']);
    // Sem os grupos lidos, um alarme só, sem as chaves.
    expect(datadogAlarms('datadoghq.com', [{ ...dlq, groups: undefined }]).map((alarm) => alarm.name)).toEqual(['Visible message em DLQ']);
  });
});

/* ------------------------------------------------------------- o MCP de mentira */

interface Seen {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: { id?: number; method?: string; params?: { name?: string; arguments?: unknown; cursor?: string } } | null;
}

/** Um servidor MCP de mentira: responde initialize, tools/list (em duas páginas) e tools/call, em JSON ou em eventos. */
function fakeMcp(options: { sse?: boolean; status?: number; body?: string; forgetSessionOnce?: boolean } = {}) {
  const seen: Seen[] = [];
  let forgot = false;
  const tools = [
    { name: 'search_datadog_logs', description: 'Searches logs', inputSchema: { type: 'object', properties: { query: { type: 'string' } } } },
    { name: 'get_datadog_metric', description: 'Queries metrics', inputSchema: { type: 'object', properties: {} } },
    { name: 'create_datadog_monitor', description: 'Creates a monitor', inputSchema: { type: 'object' } },
    { name: 'upsert_datadog_dashboard', description: 'Writes a dashboard', inputSchema: { type: 'object' } },
    { name: 'mystery_tool', description: 'Unknown', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
    { name: 'get_something_risky', description: 'Says it is not read-only', inputSchema: { type: 'object' }, annotations: { readOnlyHint: false } },
  ];
  const fetch = vi.fn(async (url: string, init?: RequestInit): Promise<Response> => {
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([key, value]) => [key.toLowerCase(), value]));
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Seen['body']) : null;
    seen.push({ url, method: init?.method ?? 'GET', headers, body });
    if (options.status) return new Response(options.body ?? '', { status: options.status });
    if (init?.method === 'DELETE') return new Response(null, { status: 204 });
    if (body?.method === 'notifications/initialized') return new Response(null, { status: 202 });
    if (body?.method !== 'initialize' && options.forgetSessionOnce && !forgot) {
      forgot = true;
      return new Response('session not found', { status: 404 });
    }
    let result: unknown;
    if (body?.method === 'initialize') result = { protocolVersion: '2025-06-18', serverInfo: { name: 'datadog-mcp', version: '1.0' }, capabilities: { tools: {} } };
    else if (body?.method === 'tools/list') result = body.params?.cursor ? { tools: tools.slice(3) } : { tools: tools.slice(0, 3), nextCursor: 'p2' };
    else if (body?.method === 'tools/call') result = { content: [{ type: 'text', text: `resposta de ${body.params?.name}` }] };
    const message = { jsonrpc: '2.0', id: body?.id, result };
    const responseHeaders = { 'mcp-session-id': 'sessao-1', 'content-type': options.sse ? 'text/event-stream' : 'application/json' };
    const text = options.sse ? `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/progress' })}\n\nevent: message\ndata: ${JSON.stringify(message)}\n\n` : JSON.stringify(message);
    return new Response(text, { status: 200, headers: responseHeaders });
  });
  return { fetch, seen };
}

describe('o cliente MCP', () => {
  it('lê as mensagens de um fluxo de eventos, ignorando o que não é JSON', () => {
    expect(parseEventStream('data: {"jsonrpc":"2.0","id":1,"result":{}}\n\n: ping\n\ndata: oi\n\n')).toEqual([{ jsonrpc: '2.0', id: 1, result: {} }]);
    expect(toolText({ content: [{ type: 'text', text: 'a' }, { type: 'image' }, { type: 'text', text: 'b' }] })).toEqual({ text: 'a\nb', isError: false });
    expect(toolText({ structuredContent: { ok: 1 }, isError: true })).toEqual({ text: '{"ok":1}', isError: true });
  });

  for (const sse of [false, true]) {
    it(`abre a sessão, lista as ferramentas em páginas e chama uma (${sse ? 'eventos' : 'JSON'})`, async () => {
      const server = fakeMcp({ sse });
      const client = createMcpClient({ url: () => 'https://mcp.test/v1/mcp', headers: () => ({ authorization: 'Bearer t' }), fetch: server.fetch });
      expect(await client.connect()).toEqual({ server: 'datadog-mcp 1.0', protocol: '2025-06-18' });
      expect((await client.listTools()).map((tool) => tool.name)).toHaveLength(6);
      expect(await client.callTool('search_datadog_logs', { query: 'status:error' })).toEqual({ text: 'resposta de search_datadog_logs', isError: false });
      const methods = server.seen.map((each) => each.body?.method);
      expect(methods).toEqual(['initialize', 'notifications/initialized', 'tools/list', 'tools/list', 'tools/call']);
      // Depois de aberta, a sessão e a versão vão em todo pedido; o token também.
      expect(server.seen[4]!.headers).toMatchObject({ 'mcp-session-id': 'sessao-1', 'mcp-protocol-version': '2025-06-18', authorization: 'Bearer t', accept: 'application/json, text/event-stream' });
      expect(server.seen[0]!.headers['mcp-session-id']).toBeUndefined();
      await client.close();
      expect(server.seen.at(-1)).toMatchObject({ method: 'DELETE', headers: { 'mcp-session-id': 'sessao-1' } });
    });
  }

  it('uma sessão esquecida pelo servidor (404) é aberta de novo, uma vez', async () => {
    const server = fakeMcp({ forgetSessionOnce: true });
    const client = createMcpClient({ url: () => 'https://mcp.test/v1/mcp', headers: () => ({}), fetch: server.fetch });
    await client.connect();
    expect(await client.callTool('get_datadog_metric', {})).toMatchObject({ text: 'resposta de get_datadog_metric' });
    expect(server.seen.filter((each) => each.body?.method === 'initialize')).toHaveLength(2);
  });

  it('um "não" do servidor vira um erro com o status', async () => {
    const server = fakeMcp({ status: 401, body: '{"errors":["Unauthorized"]}' });
    const client = createMcpClient({ url: () => 'https://mcp.test/v1/mcp', headers: () => ({}), fetch: server.fetch });
    await expect(client.connect()).rejects.toBeInstanceOf(McpHttpError);
  });
});

/* -------------------------------------------------------- o Datadog de verdade */

/** A API e o MCP do Datadog de mentira, no mesmo fetch. */
function fakeDatadog(options: { api?: (path: string, body: unknown) => Response; mcpStatus?: number } = {}) {
  const mcp = fakeMcp(options.mcpStatus ? { status: options.mcpStatus, body: '{"errors":["MCP access is not enabled for this organization"]}' } : {});
  const apiCalls: Array<{ path: string; body: unknown; headers: Record<string, string> }> = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit): Promise<Response> => {
    if (url.startsWith('https://mcp.')) return mcp.fetch(url, init);
    const path = url.replace(/^https:\/\/api\.[^/]+/, '');
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
    apiCalls.push({ path, body, headers: (init?.headers ?? {}) as Record<string, string> });
    if (options.api) return options.api(path, body);
    if (path.startsWith('/api/v1/monitor/search')) {
      return Response.json({
        monitors: [
          { id: 11, name: '[prod] fila parada', status: 'Alert', tags: ['service:boletos-worker', 'env:prod'], last_triggered_ts: Math.floor(NOW.getTime() / 1000) - 600, query: 'max(last_10m):x > 900' },
          { id: 12, name: '[prod] latência', status: 'OK', tags: ['service:portal-api'], last_triggered_ts: null },
          { name: 'sem id' },
        ],
        metadata: { page: 0, page_count: 1, per_page: 100, total_count: 2 },
      });
    }
    if (path === '/api/v1/monitor/11?group_states=all') {
      return Response.json({
        id: 11,
        state: {
          groups: {
            'queuename:pix-dlq': { status: 'OK', last_triggered_ts: 0 },
            'queuename:boletos-dlq,functionname:gerar-boleto': { name: 'queuename:boletos-dlq,functionname:gerar-boleto', status: 'Alert', last_triggered_ts: Math.floor(NOW.getTime() / 1000) - 300 },
          },
        },
      });
    }
    if (path === '/api/v2/logs/analytics/aggregate') return Response.json({ data: { buckets: [{ by: { service: 'portal-api' }, computes: { c0: 41 } }, { by: { service: '' }, computes: { c0: 3 } }] } });
    if (path === '/api/v2/logs/events/search') return Response.json({ data: [{ attributes: { message: ' ERROR um ' } }, { attributes: { message: 'ERROR dois' } }], meta: { page: { after: 'x' } } });
    return new Response('{}', { status: 404 });
  });
  return { fetch, mcp, apiCalls };
}

describe('o Datadog de verdade', () => {
  it('só um token ou as duas chaves entram; o token vai no Bearer', () => {
    expect(authHeaders({ site: 'datadoghq.com', token: 'ddpat_x' })).toEqual({ authorization: 'Bearer ddpat_x' });
    expect(authHeaders({ site: 'datadoghq.com', apiKey: 'a', appKey: 'b' })).toEqual({ 'dd-api-key': 'a', 'dd-application-key': 'b' });
    expect(() => authHeaders({ site: 'datadoghq.com', apiKey: 'a' })).toThrow(ConnectError);
  });

  it('diz cada "não" do Datadog em palavras que a tela sabe dizer', () => {
    expect((datadogProblem(401, '{"errors":["Unauthorized"]}', 'api') as ConnectError).kind).toBe('datadog-credentials');
    expect((datadogProblem(403, '{"errors":["Forbidden"]}', 'mcp') as ConnectError).kind).toBe('datadog-no-mcp');
    expect((datadogProblem(403, '{"errors":[{"detail":"missing monitors_read"}]}', 'api') as ConnectError).detail).toBe('missing monitors_read');
    expect((datadogProblem(404, '', 'mcp') as ConnectError).kind).toBe('datadog-site');
    expect(datadogProblem(500, 'oops', 'api')).not.toBeInstanceOf(ConnectError);
  });

  it('lê os monitores, a contagem por serviço e os momentos em segundos ou milissegundos', () => {
    const { monitors, pages } = parseMonitors({ monitors: [{ id: 1, name: 'x', status: 'Warn', tags: ['service:a', 3], last_triggered_ts: 1_700_000_000 }], metadata: { page_count: 4 } });
    expect(pages).toBe(4);
    expect(monitors).toEqual([{ id: 1, name: 'x', state: 'warn', services: ['a'], triggeredAt: new Date(1_700_000_000_000).toISOString() }]);
    expect(timeOf(1_700_000_000_000)).toBe(new Date(1_700_000_000_000).toISOString());
    expect(timeOf(null)).toBeUndefined();
    expect(parseCounts({ data: { buckets: [{ by: { service: 'a' }, computes: { c0: 2 } }, { by: { service: 'a' }, computes: { c0: 3 } }, { by: {}, computes: { c0: 9 } }] } })).toEqual({ a: 5 });
  });

  it('só ferramentas de leitura vão para os agentes', () => {
    expect(isReadOnlyTool({ name: 'search_datadog_logs' })).toBe(true);
    expect(isReadOnlyTool({ name: 'apm_get_service_health' })).toBe(true);
    expect(isReadOnlyTool({ name: 'create_datadog_monitor' })).toBe(false);
    expect(isReadOnlyTool({ name: 'execute_code' })).toBe(false);
    expect(isReadOnlyTool({ name: 'get_x_and_update', annotations: { readOnlyHint: true } })).toBe(false);
    expect(isReadOnlyTool({ name: 'mystery', annotations: { readOnlyHint: true } })).toBe(true);
    expect(isReadOnlyTool({ name: 'mystery' })).toBe(false);
    expect(isReadOnlyTool({ name: 'get_x', annotations: { destructiveHint: true } })).toBe(false);
  });

  it('"Conectar" abre o MCP, conta as ferramentas de leitura e prova a API', async () => {
    const fake = fakeDatadog();
    const datadog = createDatadogService({ settings: () => ({ site: 'datadoghq.eu', token: 'ddpat_x' }), fetch: fake.fetch });
    expect(await datadog.signIn({ signal: new AbortController().signal })).toEqual({ account: 'datadoghq.eu', method: 'datadog-token', tools: 3 });
    expect(fake.mcp.seen[0]!.url).toBe('https://mcp.datadoghq.eu/v1/mcp?toolsets=core,alerting,apm,error-tracking');
    expect(fake.apiCalls[0]!.path).toBe('/api/v1/monitor/search?page=0&per_page=1');
    expect(fake.apiCalls[0]!.headers).toMatchObject({ authorization: 'Bearer ddpat_x' });
  });

  it('sem token, nem tenta; com o MCP fechado, diz que é o MCP', async () => {
    const none = createDatadogService({ settings: () => ({ site: 'datadoghq.com' }), fetch: fakeDatadog().fetch });
    await expect(none.signIn({ signal: new AbortController().signal })).rejects.toMatchObject({ kind: 'datadog-credentials' });
    const closed = createDatadogService({ settings: () => ({ site: 'datadoghq.com', token: 't' }), fetch: fakeDatadog({ mcpStatus: 403 }).fetch });
    await expect(closed.signIn({ signal: new AbortController().signal })).rejects.toMatchObject({ kind: 'datadog-no-mcp' });
  });

  it('lê os monitores, os erros por serviço e os logs perto de um disparo', async () => {
    const fake = fakeDatadog();
    const datadog = createDatadogService({ settings: () => ({ site: 'datadoghq.com', apiKey: 'a', appKey: 'b' }), fetch: fake.fetch });
    const monitors = await datadog.monitors({ query: 'team:pagamentos' });
    expect(monitors).toEqual([
      {
        id: 11,
        name: '[prod] fila parada',
        state: 'alert',
        services: ['boletos-worker'],
        triggeredAt: ago(10),
        query: 'max(last_10m):x > 900',
        groups: [
          { name: 'queuename:boletos-dlq,functionname:gerar-boleto', state: 'alert', triggeredAt: ago(5) },
          { name: 'queuename:pix-dlq', state: 'ok' },
        ],
      },
      { id: 12, name: '[prod] latência', state: 'ok', services: ['portal-api'] },
    ]);
    expect(fake.apiCalls[0]!.path).toBe('/api/v1/monitor/search?page=0&per_page=100&query=team%3Apagamentos');
    // Os grupos só dos que pedem atenção.
    expect(fake.apiCalls.map((call) => call.path).filter((path) => path.includes('group_states'))).toEqual(['/api/v1/monitor/11?group_states=all']);
    expect(await datadog.errorCounts({ query: 'status:error', from: ago(60), to: ago(0) })).toEqual({ 'portal-api': 41 });
    expect(fake.apiCalls[2]!.body).toMatchObject({ filter: { query: 'status:error', from: ago(60), to: ago(0) }, group_by: [{ facet: 'service' }] });
    expect(await datadog.errorLogs({ query: 'status:error service:x', from: ago(60), to: ago(0) })).toEqual({ count: 2, samples: ['ERROR um', 'ERROR dois'], more: true });
  });

  it('sem a permissão de ler logs, a contagem volta vazia em vez de falhar', async () => {
    const datadog = createDatadogService({
      settings: () => ({ site: 'datadoghq.com', token: 't' }),
      fetch: fakeDatadog({ api: () => new Response('{"errors":["Forbidden"]}', { status: 403 }) }).fetch,
    });
    expect(await datadog.errorCounts({ query: 'status:error', from: ago(60), to: ago(0) })).toBeNull();
  });

  it('os agentes recebem só as de leitura, e cada uma chama o MCP', async () => {
    const fake = fakeDatadog();
    const datadog = createDatadogService({ settings: () => ({ site: 'datadoghq.com', token: 't' }), fetch: fake.fetch });
    const tools = await datadog.agentTools();
    expect(tools.map((tool) => tool.name)).toEqual(['search_datadog_logs', 'get_datadog_metric', 'mystery_tool']);
    expect(await tools[0]!.run({ query: 'status:error' })).toEqual({ text: 'resposta de search_datadog_logs', isError: false });
    expect(fake.mcp.seen.at(-1)!.body).toMatchObject({ method: 'tools/call', params: { name: 'search_datadog_logs', arguments: { query: 'status:error' } } });
    // Sem token, nenhuma ferramenta.
    expect(await createDatadogService({ settings: () => ({ site: 'datadoghq.com' }), fetch: fake.fetch }).agentTools()).toEqual([]);
  });

  it('o que a IA lê é cortado, e o aviso das ferramentas só aparece com elas', () => {
    expect(clipResult('x'.repeat(EXTERNAL_RESULT_LIMIT + 10))).toMatch(/cortado/);
    expect(clipResult('curto')).toBe('curto');
    expect(externalToolsNote([])).toBe('');
    expect(externalToolsNote([{ name: 'a', description: '', input_schema: {}, source: 'datadog', run: async () => ({ text: '', isError: false }) }])).toMatch(/Datadog/);
  });
});

/* ----------------------------------------------------------------- no motor */

function fakeService(extra: Partial<DatadogService> = {}): DatadogService {
  return {
    signIn: vi.fn(async () => ({ account: 'datadoghq.com', method: 'datadog-token' as const, tools: 12 })),
    monitors: vi.fn(async () => [
      monitor({ id: 11, name: '[prod] fila parada', state: 'alert', services: ['boletos-worker', 'portal-api'], triggeredAt: ago(10), query: 'max(last_10m):x > 900' }),
      monitor({ id: 12, name: '[prod] latência', state: 'warn', services: ['portal-api'] }),
    ]),
    errorCounts: vi.fn(async ({ from }: { from: string }): Promise<Record<string, number> | null> => (from === ago(60) ? { 'boletos-worker': 63, 'portal-api': 5 } : { 'boletos-worker': 2 })),
    errorLogs: vi.fn(async () => ({ count: 4, samples: ['ERROR CNAB240 linha 418'], more: false })),
    signOut: vi.fn(async () => undefined),
    ...extra,
  };
}

function host(datadog: DatadogService, values: Record<string, string> = {}, connected = true) {
  const sample = buildSampleSnapshot(NOW);
  let snapshot: Snapshot = {
    ...sample,
    variables: variables({ DATADOG_AMBIENTE: 'prod', ...values }),
    connections: sample.connections.map((each) => (each.id === 'datadog' ? { ...each, status: connected ? ('connected' as const) : ('disconnected' as const) } : each)),
  };
  const services: Services = { datadog };
  let id = 0;
  const context = () => ({ now: NOW.toISOString(), newId: (prefix: string) => `${prefix}-${++id}` });
  const read = () => snapshot;
  const write = (next: Snapshot) => {
    snapshot = next;
  };
  return { read, write, context, services };
}

describe('o Datadog no motor', () => {
  it('a leitura põe no Dashboard a saúde de cada serviço, com os erros desta hora e da anterior', async () => {
    const datadog = fakeService();
    const h = host(datadog);
    await datadogActions(h).refreshDatadog();
    expect(h.read().datadog).toMatchObject({ readAt: NOW.toISOString(), site: 'datadoghq.com', env: 'prod', logs: 'ok' });
    expect(h.read().datadog!.services.map((each) => [each.name, each.state, each.errors, each.errorsBefore])).toEqual([
      ['boletos-worker', 'alert', 63, 2],
      ['portal-api', 'alert', 5, 0],
    ]);
    expect(datadog.errorCounts).toHaveBeenCalledWith({ query: 'status:error env:prod', from: ago(60), to: NOW.toISOString() });
  });

  it('desconectado, não pergunta nada; sem acesso aos logs, mostra só os monitores', async () => {
    const off = fakeService();
    await datadogActions(host(off, {}, false)).refreshDatadog();
    expect(off.monitors).not.toHaveBeenCalled();
    const noLogs = fakeService({ errorCounts: vi.fn(async () => null) });
    const h = host(noLogs);
    await datadogActions(h).refreshDatadog();
    expect(h.read().datadog!.logs).toBe('no-access');
    expect(h.read().datadog!.services[0]).not.toHaveProperty('errors');
  });

  it('um token que venceu põe o cartão do Datadog em atenção e guarda a leitura anterior', async () => {
    const h = host(fakeService({ monitors: vi.fn(async () => Promise.reject(new ConnectError('datadog-credentials', 'unauthorized'))) }));
    h.write({ ...h.read(), datadog: { readAt: ago(5), site: 'datadoghq.com', services: [{ name: 'a', state: 'ok', firing: [], monitors: 1 }], logs: 'ok' } });
    await expect(datadogActions(h).refreshDatadog()).rejects.toThrow();
    expect(h.read().datadog).toMatchObject({ readAt: ago(5), problem: 'datadog-credentials: unauthorized' });
    expect(h.read().connections.find((each) => each.id === 'datadog')).toMatchObject({ status: 'attention', problem: { kind: 'datadog-credentials' } });
  });

  it('um monitor em alerta vira erro em produção do Datadog, com o link e os logs do serviço', async () => {
    const datadog = fakeService();
    const h = host(datadog, { PRODUCAO_ERRO_CARD: 'propor' });
    const createCard = vi.fn(async () => undefined);
    const runBugFlow = vi.fn(async () => undefined);
    const actions = incidentActions({ ...h, createCard, runBugFlow });
    await actions.tick();
    const found = h.read().incidents!.find((each) => each.alarm === '[prod] fila parada')!;
    expect(found).toMatchObject({ source: 'datadog', link: 'https://app.datadoghq.com/monitors/11', since: ago(10), status: 'new', reason: 'max(last_10m):x > 900' });
    expect(found.logs).toEqual([
      { group: 'service:boletos-worker', count: 4, samples: ['ERROR CNAB240 linha 418'] },
      { group: 'service:portal-api', count: 4, samples: ['ERROR CNAB240 linha 418'] },
    ]);
    // O sistema vem dos serviços do monitor: portal-api é do Portal.
    expect(found.systemId).toBe('portal');
    expect(datadog.errorLogs).toHaveBeenCalledWith({ query: 'status:error env:prod service:boletos-worker', from: ago(25), to: NOW.toISOString() });
    // O monitor em aviso não vira erro em produção.
    expect(h.read().incidents!.some((each) => each.alarm === '[prod] latência')).toBe(false);

    await actions.makeIncidentCard(found.id);
    const made = h.read().incidents!.find((each) => each.id === found.id)!;
    const task = h.read().tasks.find((each) => each.id === made.taskId)!;
    expect(task.summary).toContain('O monitor [prod] fila parada do Datadog entrou em alerta');
    expect(task.summary).toContain('Ver no Datadog: https://app.datadoghq.com/monitors/11');
    expect(task.history[0]!.text).toBe('Criada a partir do monitor do Datadog "[prod] fila parada".');
    expect(runBugFlow).toHaveBeenCalledWith(made.taskId);
  });

  it('o erro do Datadog fica guardado com a origem e o link', () => {
    const snapshot = { ...buildSampleSnapshot(NOW), incidents: [{ id: 'i', alarm: 'a', source: 'datadog' as const, link: 'https://app.datadoghq.com/monitors/1', since: ago(1), detectedAt: ago(1), logs: [], status: 'new' as const }] };
    const back = migrate(JSON.parse(JSON.stringify(toPersisted(snapshot, NOW))));
    expect(back.incidents![0]).toMatchObject({ source: 'datadog', link: 'https://app.datadoghq.com/monitors/1' });
    expect(back.connections.find((each) => each.id === 'datadog')).toMatchObject({ connected: true, method: 'datadog-token' });
  });

  it('"Conectar" guarda o site escolhido e diz quantas ferramentas os agentes têm', async () => {
    const datadog = fakeService();
    const h = host(datadog, {}, false);
    const actions = connectedActions({ ...h });
    await actions.connect('datadog', { datadogSite: 'datadoghq.eu' });
    expect(h.read().variables.find((each) => each.name === 'DATADOG_SITE')?.value).toBe('datadoghq.eu');
    expect(h.read().connections.find((each) => each.id === 'datadog')).toMatchObject({ status: 'connected', method: 'datadog-token', detail: '12 ferramentas do MCP para os agentes' });

    const failing = host(fakeService({ signIn: vi.fn(async () => Promise.reject(new ConnectError('datadog-no-mcp'))) }), {}, false);
    await connectedActions({ ...failing }).connect('datadog');
    expect(failing.read().connections.find((each) => each.id === 'datadog')).toMatchObject({ status: 'attention', problem: { kind: 'datadog-no-mcp' } });
  });
});
