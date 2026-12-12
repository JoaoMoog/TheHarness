// Um login da Microsoft e um calendário do Microsoft Graph de mentira, para os
// testes. Ele se comporta como eles onde o app depende disso: o login pelo
// navegador manda o navegador de volta para o endereço do próprio app com um
// código que só vale uma vez e só com o segredo certo (PKCE); o login por código
// diz "ainda não" algumas vezes; uma renovação entrega um novo login renovável;
// o Graph entrega as reuniões em páginas, em UTC sem fuso, e às vezes pede para
// esperar. Tudo nele é inventado.
//
// Importado pelos testes de unidade e pelos testes do app de verdade (`startFakeM365`).
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';

export const FAKE_CLIENT_ID = '7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f';
export const FAKE_M365_ACCOUNT = 'voce@empresa.example';
export const FAKE_USER_CODE = 'HKQ7M2XP';

const base64url = (value) => Buffer.from(value).toString('base64url');
/** Um token no formato do da Microsoft (três partes), sem assinatura nenhuma: o app só lê o meio dele. */
const tokenOf = (claims) => `${base64url(JSON.stringify({ alg: 'none', typ: 'JWT' }))}.${base64url(JSON.stringify(claims))}.${randomBytes(8).toString('base64url')}`;

/** O jeito do Graph de escrever um instante quando pedem UTC: sem fuso, sete casas decimais. */
const graphMoment = (iso) => ({ dateTime: `${iso.replace(/Z$/, '').replace(/\.\d{3}$/, '')}.0000000`, timeZone: 'UTC' });

/** Uma reunião como o Graph a entrega, a partir de uma descrição curta. */
export function graphEvent({ id, subject, start, end, showAs = 'busy', isAllDay = false, isCancelled = false, response = 'accepted' }) {
  return { id, subject, start: graphMoment(start), end: graphMoment(end), showAs, isAllDay, isCancelled, responseStatus: { response, time: '0001-01-01T00:00:00Z' } };
}

/** Quem entrou (o "oid" do token): as mensagens dele mesmo não viram pedido. */
export const FAKE_ME = 'me-0001';

const recent = () => new Date(Date.now() - 10 * 60_000).toISOString();

/** As conversas de sempre: o grupo de homologação e uma conversa com a Ana. */
export const FAKE_CHATS = [
  {
    id: '19:homologacao-portal@thread.v2',
    topic: 'Homologação Portal',
    chatType: 'group',
    webUrl: 'https://teams.microsoft.com/l/chat/19:homologacao-portal@thread.v2/0',
    get lastUpdatedDateTime() {
      return recent();
    },
    get lastMessagePreview() {
      return { createdDateTime: recent(), from: { user: { id: 'ana-0002', displayName: 'Ana Souza' } } };
    },
    members: [
      { userId: FAKE_ME, displayName: 'Você' },
      { userId: 'ana-0002', displayName: 'Ana Souza' },
      { userId: 'bruno-0003', displayName: 'Bruno Lima' },
    ],
  },
  {
    id: '19:ana-voce@unq.gbl.spaces',
    topic: null,
    chatType: 'oneOnOne',
    get lastMessagePreview() {
      return { createdDateTime: recent(), from: { user: { id: 'ana-0002', displayName: 'Ana Souza' } } };
    },
    members: [
      { userId: FAKE_ME, displayName: 'Você' },
      { userId: 'ana-0002', displayName: 'Ana Souza' },
    ],
  },
];

export const FAKE_CHAT_MESSAGES = {
  '19:ana-voce@unq.gbl.spaces': [
    {
      id: 'msg-1',
      messageType: 'message',
      get createdDateTime() {
        return recent();
      },
      from: { user: { id: 'ana-0002', displayName: 'Ana Souza' } },
      body: { contentType: 'html', content: '<p>Consegue ver por que o boleto não gera no portal?</p>' },
    },
  ],
};

/**
 * Liga o serviço de mentira.
 *
 * - `scopes`: o que o aplicativo registrado pela TI pode fazer (`Calendars.ReadBasic`, por exemplo).
 * - `meetings`: os eventos do Graph (veja `graphEvent`); `pageSize` os divide em páginas.
 * - `authorizeError`: o login pelo navegador volta com este erro ({ error, error_description }).
 * - `tokenError`: a resposta do token é esta recusa ({ status, body }).
 * - `pending`: quantas vezes o login por código diz "ainda não" antes de terminar.
 * - `waitOnce`: o Graph pede para esperar (429) na primeira vez que é chamado.
 */
export async function startFakeM365(options = {}) {
  const scopes = options.scopes ?? 'Calendars.ReadBasic User.Read';
  const pageSize = options.pageSize ?? 50;
  let meetings = options.meetings ?? [];
  let pending = options.pending ?? 2;
  let waitOnce = options.waitOnce ?? false;
  const codes = new Map();
  const devices = new Map();
  const refreshTokens = new Set();
  const accessTokens = new Set();
  /** O que o app pediu, para os testes conferirem: onde e como, nunca um segredo. */
  const requests = [];
  /** As conversas do Teams ("Homologação Portal" é um grupo) e as mensagens de cada uma. */
  const chats = options.chats ?? FAKE_CHATS;
  const chatMessages = options.chatMessages ?? FAKE_CHAT_MESSAGES;
  /** O que o app postou no Teams e mandou para o OneDrive. */
  const posted = [];
  const uploads = [];

  function issue(response) {
    const access = tokenOf({ aud: 'https://graph.microsoft.com', scp: scopes, upn: FAKE_M365_ACCOUNT, oid: FAKE_ME, exp: Math.floor(Date.now() / 1000) + 3600 });
    const refresh = `fake-refresh-${randomBytes(12).toString('hex')}`;
    accessTokens.add(access);
    refreshTokens.add(refresh);
    send(response, 200, {
      token_type: 'Bearer',
      scope: scopes
        .split(' ')
        .map((scope) => `https://graph.microsoft.com/${scope}`)
        .concat(['openid', 'profile'])
        .join(' '),
      expires_in: 3600,
      access_token: access,
      refresh_token: refresh,
      id_token: tokenOf({ preferred_username: FAKE_M365_ACCOUNT, name: 'Você da Silva', tid: 'fake-tenant' }),
    });
  }

  function send(response, status, body, headers = {}) {
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
    response.end(JSON.stringify(body));
  }

  const refuse = (response, status, error, code, description = '') =>
    send(response, status, { error, error_description: `AADSTS${code}: ${description} Trace ID: 0000.`, error_codes: [code] });

  const readForm = (request) =>
    new Promise((resolve) => {
      let text = '';
      request.on('data', (chunk) => (text += chunk));
      request.on('end', () => resolve(new URLSearchParams(text)));
    });

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const path = url.pathname;

    // O login pelo navegador: nunca tratado pelo próprio app, só pelo "navegador" dos testes.
    if (request.method === 'GET' && /\/oauth2\/v2\.0\/authorize$/.test(path)) {
      const params = url.searchParams;
      requests.push({ what: 'authorize', clientId: params.get('client_id'), redirectUri: params.get('redirect_uri'), method: params.get('code_challenge_method') });
      if (params.get('client_id') !== FAKE_CLIENT_ID) {
        // A Microsoft mostra a própria página de erro e nunca volta para o app.
        response.writeHead(400, { 'Content-Type': 'text/html' }).end('<p>AADSTS700016: Application not found in the directory.</p>');
        return;
      }
      const back = new URL(params.get('redirect_uri') ?? '');
      back.searchParams.set('state', params.get('state') ?? '');
      if (options.authorizeError) {
        back.searchParams.set('error', options.authorizeError.error);
        back.searchParams.set('error_description', options.authorizeError.error_description ?? '');
      } else {
        const code = `fake-code-${randomBytes(8).toString('hex')}`;
        codes.set(code, { challenge: params.get('code_challenge'), redirectUri: params.get('redirect_uri') });
        back.searchParams.set('code', code);
      }
      response.writeHead(302, { Location: back.toString() }).end();
      return;
    }

    if (request.method === 'POST' && /\/oauth2\/v2\.0\/devicecode$/.test(path)) {
      const form = await readForm(request);
      requests.push({ what: 'devicecode', clientId: form.get('client_id') });
      if (form.get('client_id') !== FAKE_CLIENT_ID) return refuse(response, 400, 'unauthorized_client', 700016, 'Application not found.');
      const device = `fake-device-${randomBytes(8).toString('hex')}`;
      devices.set(device, true);
      return send(response, 200, {
        device_code: device,
        user_code: FAKE_USER_CODE,
        verification_uri: 'https://microsoft.com/devicelogin',
        expires_in: 900,
        interval: 1,
        message: `To sign in, use a web browser to open the page https://microsoft.com/devicelogin and enter the code ${FAKE_USER_CODE} to authenticate.`,
      });
    }

    if (request.method === 'POST' && /\/oauth2\/v2\.0\/token$/.test(path)) {
      const form = await readForm(request);
      const grant = form.get('grant_type');
      requests.push({ what: 'token', grant });
      if (options.tokenError) return send(response, options.tokenError.status, options.tokenError.body);
      if (form.get('client_id') !== FAKE_CLIENT_ID) return refuse(response, 400, 'unauthorized_client', 700016, 'Application not found.');
      if (grant === 'authorization_code') {
        const kept = codes.get(form.get('code'));
        codes.delete(form.get('code'));
        const verifier = form.get('code_verifier') ?? '';
        const challenge = createHash('sha256').update(verifier).digest('base64url');
        if (!kept || kept.challenge !== challenge || kept.redirectUri !== form.get('redirect_uri')) {
          return refuse(response, 400, 'invalid_grant', 70008, 'The provided authorization code or refresh token has expired or was used.');
        }
        return issue(response);
      }
      if (grant === 'refresh_token') {
        const refresh = form.get('refresh_token');
        if (!refreshTokens.has(refresh)) return refuse(response, 400, 'invalid_grant', 70008, 'The refresh token has expired.');
        refreshTokens.delete(refresh);
        return issue(response);
      }
      if (grant === 'urn:ietf:params:oauth:grant-type:device_code') {
        if (!devices.has(form.get('device_code'))) return refuse(response, 400, 'expired_token', 70020, 'The device code expired.');
        if (pending > 0) {
          pending--;
          return refuse(response, 400, 'authorization_pending', 70016, 'The user has not finished.');
        }
        devices.delete(form.get('device_code'));
        return issue(response);
      }
      return refuse(response, 400, 'unsupported_grant_type', 70003, '');
    }

    // O bloco do modo foco: criado (POST) e encurtado (PATCH). Só quem pode escrever no calendário consegue.
    if ((request.method === 'POST' && path.endsWith('/me/events')) || (request.method === 'PATCH' && /\/me\/events\/[^/]+$/.test(path))) {
      const token = (request.headers.authorization ?? '').replace(/^Bearer /, '');
      if (!accessTokens.has(token)) return send(response, 401, { error: { code: 'InvalidAuthenticationToken', message: 'Access token has expired.' } });
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      requests.push({ what: request.method === 'POST' ? 'createEvent' : 'updateEvent', path, body: JSON.stringify(body) });
      if (!/Calendars\.ReadWrite/.test(scopes)) return send(response, 403, { error: { code: 'ErrorAccessDenied', message: 'Access is denied.' } });
      if (request.method === 'PATCH') return send(response, 200, { id: decodeURIComponent(path.split('/').pop() ?? '') });
      return send(response, 201, { id: 'fake-event-1', ...body });
    }

    if (request.method === 'GET' && path.endsWith('/me/calendarView')) {
      const token = (request.headers.authorization ?? '').replace(/^Bearer /, '');
      requests.push({ what: 'calendarView', prefer: request.headers.prefer ?? '', start: url.searchParams.get('startDateTime'), end: url.searchParams.get('endDateTime') });
      if (!accessTokens.has(token)) return send(response, 401, { error: { code: 'InvalidAuthenticationToken', message: 'Access token has expired.' } });
      if (waitOnce) {
        waitOnce = false;
        return send(response, 429, { error: { code: 'TooManyRequests', message: 'Too many requests.' } }, { 'Retry-After': '1' });
      }
      const from = Number(url.searchParams.get('$skiptoken') ?? 0);
      const slice = meetings.slice(from, from + pageSize);
      const next = from + pageSize < meetings.length ? new URL(url.toString().replace('http://localhost', fake.origin)) : null;
      next?.searchParams.set('$skiptoken', String(from + pageSize));
      return send(response, 200, { value: slice, ...(next ? { '@odata.nextLink': next.toString() } : {}) });
    }

    // O Teams: as conversas, as mensagens, o post no grupo de homologação e a planilha no OneDrive.
    if (/\/v1\.0\/(me\/chats|chats\/|me\/drive\/)/.test(path)) {
      const token = (request.headers.authorization ?? '').replace(/^Bearer /, '');
      if (!accessTokens.has(token)) return send(response, 401, { error: { code: 'InvalidAuthenticationToken', message: 'Access token has expired.' } });
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const raw = Buffer.concat(chunks);
      const may = (scope) => scopes.split(' ').some((each) => each.toLowerCase().startsWith(scope.toLowerCase()));
      const denied = () => send(response, 403, { error: { code: 'Forbidden', message: 'Missing scope permissions on the request.' } });

      if (request.method === 'GET' && path.endsWith('/me/chats')) {
        requests.push({ what: 'chats', filter: url.searchParams.get('$filter') });
        if (!may('Chat.Read')) return denied();
        const groupsOnly = /chatType eq 'group'/.test(url.searchParams.get('$filter') ?? '');
        return send(response, 200, { value: chats.filter((chat) => !groupsOnly || chat.chatType === 'group') });
      }
      const messagesOf = /\/me\/chats\/([^/]+)\/messages$/.exec(path);
      if (request.method === 'GET' && messagesOf) {
        requests.push({ what: 'messages', chat: decodeURIComponent(messagesOf[1]) });
        if (!may('Chat.Read')) return denied();
        return send(response, 200, { value: (chatMessages[decodeURIComponent(messagesOf[1])] ?? []).slice().reverse() });
      }
      const postTo = /\/chats\/([^/]+)\/messages$/.exec(path);
      if (request.method === 'POST' && postTo && !path.includes('/me/chats/')) {
        const body = JSON.parse(raw.toString('utf8') || '{}');
        requests.push({ what: 'post', chat: decodeURIComponent(postTo[1]) });
        if (!may('ChatMessage.Send') && !may('Chat.ReadWrite')) return denied();
        const id = `fake-post-${posted.length + 1}`;
        posted.push({ id, chatId: decodeURIComponent(postTo[1]), html: body.body?.content ?? '', attachments: body.attachments ?? [] });
        return send(response, 201, { id });
      }
      const oneMessage = /\/chats\/([^/]+)\/messages\/([^/]+)$/.exec(path);
      if (request.method === 'GET' && oneMessage) {
        const found = posted.find((post) => post.id === decodeURIComponent(oneMessage[2]));
        return found ? send(response, 200, { id: found.id, reactions: found.reactions ?? [] }) : send(response, 404, { error: { code: 'NotFound', message: 'Not found.' } });
      }
      const upload = /\/me\/drive\/root:\/(.+):\/content$/.exec(path);
      if (request.method === 'PUT' && upload) {
        requests.push({ what: 'upload', path: decodeURIComponent(upload[1]) });
        if (!may('Files.ReadWrite')) return denied();
        const id = `fake-item-${uploads.length + 1}`;
        const name = decodeURIComponent(upload[1]).split('/').pop();
        uploads.push({ id, name, size: raw.length });
        return send(response, 201, { id, name, webUrl: `https://empresa.sharepoint.example/personal/voce/Documents/${encodeURIComponent(name)}` });
      }
      if (request.method === 'POST' && /\/me\/drive\/items\/[^/]+\/createLink$/.test(path)) {
        return send(response, 200, { link: { webUrl: `https://empresa.sharepoint.example/:x:/g/personal/voce/${randomBytes(6).toString('hex')}` } });
      }
      return send(response, 404, { error: { code: 'itemNotFound', message: 'Not found.' } });
    }

    response.writeHead(404).end();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const fake = {
    origin,
    /** Onde o app é mandado procurar o login da Microsoft. */
    authority: origin,
    /** Onde o app é mandado procurar o Microsoft Graph. */
    graph: `${origin}/v1.0`,
    requests,
    posted,
    uploads,
    setMeetings(next) {
      meetings = next;
    },
    /** Toda chave entregue para de funcionar (foi tomada de volta ou venceu). */
    expireAccess() {
      accessTokens.clear();
    },
    /** Todo login renovável para de funcionar (a pessoa trocou a senha, por exemplo). */
    revoke() {
      refreshTokens.clear();
    },
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
  return fake;
}
