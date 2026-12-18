// Um Datadog de mentira, para os testes: a API que a Sala lê (busca de
// monitores, contagem e busca de logs) e o servidor MCP que os agentes usam
// (initialize, tools/list, tools/call, com sessão). Ele se comporta como o
// Datadog onde o app depende disso: o token vai no "Authorization: Bearer",
// um token errado recebe 401, um token sem logs_read_data recebe 403 nos logs
// e o MCP recusa com 403 quando a organização não ligou o acesso. Tudo nele é
// inventado.
//
// Importado pelos testes de unidade e pelos testes do app de verdade (`startFakeDatadog`).
import { createHash, randomBytes } from 'node:crypto';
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
 * - `oauth`: o login no navegador (OAuth com PKCE e cadastro dinâmico, como o
 *   do MCP do Datadog). `metadata: false` some com os endereços em
 *   /.well-known (o app usa os de costume); `redirects: false` recusa o
 *   endereço de volta; `deny: true` faz a pessoa recusar na página.
 */
export async function startFakeDatadog(options = {}) {
  const token = options.token ?? FAKE_DATADOG_TOKEN;
  let monitors = options.monitors ?? FAKE_MONITORS;
  const requests = [];
  const sessions = new Set();
  const calls = [];
  const oauth = options.oauth ?? {};
  /** O login no navegador: os clientes cadastrados, os códigos de uso único, as chaves e os logins renováveis dados. */
  const clients = new Map();
  const codes = new Map();
  const accessTokens = new Set();
  const refreshTokens = new Set();
  const authorizations = [];
  const issue = () => {
    const access = `ddoauth_${randomBytes(12).toString('hex')}`;
    const refresh = `ddrefresh_${randomBytes(12).toString('hex')}`;
    accessTokens.add(access);
    refreshTokens.add(refresh);
    return { access_token: access, refresh_token: refresh, token_type: 'Bearer', expires_in: oauth.expiresIn ?? 3600 };
  };

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const path = url.pathname;
    const body = await readBody(request);
    const json = (status, value, headers = {}) => {
      response.writeHead(status, { 'content-type': 'application/json', ...headers });
      response.end(JSON.stringify(value));
    };
    requests.push({ method: request.method, path, auth: request.headers.authorization ?? '' });
    const origin = `http://${request.headers.host}`;

    // O login no navegador: os endereços, o cadastro, a página de autorização e a troca do código.
    if (request.method === 'GET' && path.startsWith('/.well-known/oauth-protected-resource')) {
      if (oauth.metadata === false) return json(404, { errors: ['Not found'] });
      return json(200, { resource: `${origin}/v1/mcp`, authorization_servers: [origin], scopes_supported: ['mcp_read'] });
    }
    if (request.method === 'GET' && path === '/.well-known/oauth-authorization-server') {
      if (oauth.metadata === false) return json(404, { errors: ['Not found'] });
      return json(200, {
        issuer: origin,
        authorization_endpoint: `${origin}/oauth2/v1/authorize`,
        token_endpoint: `${origin}/oauth2/v1/token`,
        registration_endpoint: `${origin}/api/v2/oauth2/register`,
        scopes_supported: ['mcp_read', 'mcp_write', 'monitors_read', 'logs_read_data'],
        code_challenge_methods_supported: ['S256'],
      });
    }
    if (request.method === 'POST' && path === '/api/v2/oauth2/register') {
      const asked = JSON.parse(body || '{}');
      const uris = Array.isArray(asked.redirect_uris) ? asked.redirect_uris : [];
      if (oauth.redirects === false || uris.length === 0 || uris.some((uri) => !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(uri))) {
        return json(400, { error: 'invalid_redirect_uri', error_description: 'redirect URI is not allowed' });
      }
      if (asked.token_endpoint_auth_method && asked.token_endpoint_auth_method !== 'none') return json(400, { error: 'invalid_client_metadata', error_description: 'Only none is supported' });
      const id = randomBytes(8).toString('hex');
      clients.set(id, { redirect_uris: uris, scope: asked.scope ?? '' });
      return json(201, { client_id: id, client_name: asked.client_name, redirect_uris: uris, grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' });
    }
    if (request.method === 'GET' && path === '/oauth2/v1/authorize') {
      const q = url.searchParams;
      authorizations.push(Object.fromEntries(q));
      const client = clients.get(q.get('client_id'));
      const redirect = q.get('redirect_uri') ?? '';
      if (!client || !client.redirect_uris.includes(redirect)) return json(400, { error: 'invalid_request', error_description: 'unknown client or redirect URI' });
      const back = new URL(redirect);
      back.searchParams.set('state', q.get('state') ?? '');
      if (oauth.deny) back.searchParams.set('error', 'access_denied');
      else if (q.get('code_challenge_method') !== 'S256' || !q.get('code_challenge')) back.searchParams.set('error', 'invalid_request');
      else {
        const code = randomBytes(10).toString('hex');
        codes.set(code, { client: q.get('client_id'), redirect, challenge: q.get('code_challenge') });
        back.searchParams.set('code', code);
        back.searchParams.set('domain', 'datadoghq.com');
      }
      response.writeHead(302, { location: back.toString() }).end();
      return;
    }
    if (request.method === 'POST' && path === '/oauth2/v1/token') {
      const form = new URLSearchParams(body);
      if (form.get('grant_type') === 'authorization_code') {
        const given = codes.get(form.get('code') ?? '');
        codes.delete(form.get('code') ?? '');
        const verifier = form.get('code_verifier') ?? '';
        const challenge = createHash('sha256').update(verifier).digest('base64url');
        if (!given || given.client !== form.get('client_id') || given.redirect !== form.get('redirect_uri') || given.challenge !== challenge) {
          return json(400, { error: 'invalid_grant', error_description: 'bad code' });
        }
        return json(200, issue());
      }
      if (form.get('grant_type') === 'refresh_token') {
        const refresh = form.get('refresh_token') ?? '';
        if (!refreshTokens.has(refresh) || !clients.has(form.get('client_id'))) return json(400, { error: 'invalid_grant', error_description: 'refresh token revoked' });
        refreshTokens.delete(refresh);
        return json(200, issue());
      }
      return json(400, { error: 'unsupported_grant_type' });
    }

    const bearer = (request.headers.authorization ?? '').replace(/^Bearer /, '');
    if (request.headers.authorization !== `Bearer ${token}` && !accessTokens.has(bearer)) return json(401, { errors: ['Unauthorized'] });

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
      const slice = monitors.slice(page * perPage, page * perPage + perPage).map(({ groups: _groups, ...rest }) => rest);
      return json(200, { monitors: slice, metadata: { page, per_page: perPage, page_count: Math.max(1, Math.ceil(monitors.length / perPage)), total_count: monitors.length } });
    }

    // Um monitor com os grupos dele (a fila, a função…): `groups` no monitor do teste.
    const one = request.method === 'GET' ? /^\/api\/v1\/monitor\/(\d+)$/.exec(path) : null;
    if (one) {
      const monitor = monitors.find((each) => String(each.id) === one[1]);
      if (!monitor) return json(404, { errors: ['Monitor not found'] });
      const { groups, ...rest } = monitor;
      return json(200, { ...rest, state: { groups: groups ?? {} } });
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
    /** O login no navegador: o que foi pedido na página de autorização, e como cancelar tudo o que foi dado. */
    oauth: {
      authorizations,
      clients,
      revoke() {
        accessTokens.clear();
        refreshTokens.clear();
      },
      /** Só as chaves: o login renovável continua valendo. */
      expireAccess() {
        accessTokens.clear();
      },
    },
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
