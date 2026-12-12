// Um Datadog de mentira, para os testes: a API que a Sala lê (busca de
// monitores, contagem e busca de logs) e o servidor MCP que os agentes usam
// (initialize, tools/list, tools/call, com sessão). Ele se comporta como o
// Datadog onde o app depende disso: o token vai no "Authorization: Bearer",
// um token errado recebe 401, um token sem logs_read_data recebe 403 nos logs
// e o MCP recusa com 403 quando a organização não ligou o acesso. Tudo nele é
// inventado.
//
// Importado pelos testes de unidade e pelos testes do app de verdade (`startFakeDatadog`).
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';

export const FAKE_DATADOG_TOKEN = 'ddpat_fake_token_for_tests_only';

/** Os monitores de sempre: um em alerta no pagamentos, os outros bem. */
export const FAKE_MONITORS = [
  { id: 101, name: 'Pagamentos: erro 5xx acima de 2%', status: 'Alert', tags: ['service:pagamentos', 'env:prod'], last_triggered_ts: 1765530000, query: 'sum(last_5m):sum:trace.http.request.errors{service:pagamentos} > 20' },
  { id: 102, name: 'Portal: latência p95', status: 'OK', tags: ['service:portal', 'env:prod'], query: 'avg(last_10m):p95:trace.http.request{service:portal} > 1.5' },
  { id: 103, name: 'Fila de boletos parada', status: 'Warn', tags: ['service:boletos'], query: 'avg(last_15m):avg:aws.sqs.approximate_age_of_oldest_message{queue:boletos} > 600' },
];

const TOOLS = [
  { name: 'search_datadog_monitors', description: 'Busca monitores.', annotations: { readOnlyHint: true }, inputSchema: { type: 'object', properties: { query: { type: 'string' } } } },
  { name: 'get_datadog_logs', description: 'Lê logs.', annotations: { readOnlyHint: true }, inputSchema: { type: 'object', properties: { query: { type: 'string' } } } },
  { name: 'create_datadog_notebook', description: 'Cria um notebook.', annotations: { readOnlyHint: false }, inputSchema: { type: 'object', properties: {} } },
];

const readBody = (request) =>
  new Promise((resolve) => {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });

/**
 * Liga o Datadog de mentira.
 *
 * - `token`: o token aceito (o padrão é FAKE_DATADOG_TOKEN).
 * - `monitors`: os monitores da busca.
 * - `logs`: false faz os logs responderem 403 (token sem logs_read_data).
 * - `mcp`: false faz o MCP responder 403 (organização sem "MCP Access").
 */
export async function startFakeDatadog(options = {}) {
  const token = options.token ?? FAKE_DATADOG_TOKEN;
  let monitors = options.monitors ?? FAKE_MONITORS;
  const requests = [];
  const sessions = new Set();
  const calls = [];

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const path = url.pathname;
    const body = await readBody(request);
    const json = (status, value, headers = {}) => {
      response.writeHead(status, { 'content-type': 'application/json', ...headers });
      response.end(JSON.stringify(value));
    };
    requests.push({ method: request.method, path, auth: request.headers.authorization ?? '' });

    if (request.headers.authorization !== `Bearer ${token}`) return json(401, { errors: ['Unauthorized'] });

    if (path === '/v1/mcp') {
      if (options.mcp === false) return json(403, { errors: ['MCP access is not enabled for this organization'] });
      if (request.method === 'DELETE') {
        sessions.delete(request.headers['mcp-session-id']);
        response.writeHead(204).end();
        return;
      }
      const message = JSON.parse(body || '{}');
      if (message.method === 'initialize') {
        const id = randomBytes(8).toString('hex');
        sessions.add(id);
        return json(200, { jsonrpc: '2.0', id: message.id, result: { protocolVersion: message.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'datadog-mcp-fake', version: '1.0.0' } } }, { 'mcp-session-id': id });
      }
      if (!sessions.has(request.headers['mcp-session-id'])) return json(404, { jsonrpc: '2.0', id: message.id ?? null, error: { code: -32001, message: 'Session not found' } });
      if (message.method === 'notifications/initialized') {
        response.writeHead(202).end();
        return;
      }
      if (message.method === 'tools/list') return json(200, { jsonrpc: '2.0', id: message.id, result: { tools: TOOLS } });
      if (message.method === 'tools/call') {
        calls.push(message.params);
        const text = message.params?.name === 'search_datadog_monitors' ? JSON.stringify(monitors.map(({ id, name, status }) => ({ id, name, status }))) : 'nenhum log';
        return json(200, { jsonrpc: '2.0', id: message.id, result: { content: [{ type: 'text', text }] } });
      }
      return json(200, { jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Method not found' } });
    }

    if (request.method === 'GET' && path === '/api/v1/monitor/search') {
      const page = Number(url.searchParams.get('page') ?? 0);
      const perPage = Number(url.searchParams.get('per_page') ?? 30);
      const slice = monitors.slice(page * perPage, page * perPage + perPage);
      return json(200, { monitors: slice, metadata: { page, per_page: perPage, page_count: Math.max(1, Math.ceil(monitors.length / perPage)), total_count: monitors.length } });
    }

    if (request.method === 'POST' && path === '/api/v2/logs/analytics/aggregate') {
      if (options.logs === false) return json(403, { errors: ['Forbidden: logs_read_data'] });
      return json(200, { data: { buckets: [{ by: { service: 'pagamentos' }, computes: { c0: 37 } }, { by: { service: 'portal' }, computes: { c0: 2 } }] } });
    }

    if (request.method === 'POST' && path === '/api/v2/logs/events/search') {
      if (options.logs === false) return json(403, { errors: ['Forbidden: logs_read_data'] });
      return json(200, { data: [{ attributes: { message: 'TimeoutError: gateway do PIX não respondeu em 5s' } }, { attributes: { message: 'TimeoutError: gateway do PIX não respondeu em 5s' } }], meta: { page: {} } });
    }

    json(404, { errors: ['Not found'] });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const origin = `http://127.0.0.1:${port}`;
  return {
    url: origin,
    mcp: `${origin}/v1/mcp`,
    requests,
    calls,
    setMonitors(list) {
      monitors = list;
    },
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
