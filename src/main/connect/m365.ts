import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ConnectionProblemKind, Meeting, MeetingShowAs } from '@shared/domain';
import { ConnectError } from '@shared/engine/services';
import type { CalendarService, StepReporter } from '@shared/engine/services';
import type { Fetch } from './http';

/**
 * O calendário do Microsoft 365 da pessoa, só lido, pelo Microsoft Graph.
 *
 * O login usa o aplicativo que a TI da empresa cadastrou (o ID dele é a
 * variável M365_CLIENT_ID) como aplicativo de computador. O login da Microsoft
 * abre no navegador, onde valem as regras da empresa para este computador, e
 * volta para um endereço de uso único neste computador (http://localhost,
 * qualquer porta), protegido por um segredo de uso único (PKCE). Com "Usar um
 * código", a pessoa digita, em vez disso, um código no site da Microsoft.
 * Nenhuma senha passa pelo app.
 *
 * O que fica guardado: o login renovável, cifrado junto com os outros segredos.
 * A chave do calendário vive só na memória e dura cerca de uma hora. Nada sobre
 * as reuniões é anotado aqui, nem no diagnóstico: só endereços, status e
 * tempos.
 */

const AUTHORITY = 'https://login.microsoftonline.com';
const GRAPH = 'https://graph.microsoft.com/v1.0';
/** O que o aplicativo aprovado pela TI pode fazer (`.default`), mais saber quem entrou e manter o login. */
const SCOPES = 'openid profile offline_access https://graph.microsoft.com/.default';
/** Qualquer um destes deixa o app ler as reuniões. */
const CALENDAR_SCOPE = /^Calendars\.(ReadBasic|Read|ReadWrite)(\.All|\.Shared)?$/i;
const LOGIN_TIMEOUT_MS = 10 * 60_000;
const REQUEST_TIMEOUT_MS = 30_000;
/** Uma chave prestes a vencer é renovada antes de ser usada. */
const RENEW_BEFORE_MS = 5 * 60_000;
/** O Graph entrega uma lista longa em páginas; um dia tem bem menos reuniões que isso. */
const MAX_PAGES = 20;
const MAX_WAITS = 2;
const MAX_WAIT_MS = 10_000;

export interface M365Options {
  fetch: Fetch;
  /** Onde fica o login da Microsoft. Os testes o apontam para um de mentira. */
  authority?: string;
  /** Onde fica o Microsoft Graph. */
  graph?: string;
  /** O ID do aplicativo que a TI da empresa cadastrou. */
  clientId: () => string | undefined;
  /** O diretório da empresa (AZURE_TENANT_ID). Sem ele, qualquer conta de trabalho. */
  tenant: () => string | undefined;
  openUrl: (url: string) => void;
  /** O login renovável, guardado cifrado. */
  kept: { get(): string | undefined; set(value: string | null): Promise<void> };
  /** Fica sabendo de cada pedido, para o diagnóstico: para onde, o status ou o erro, quanto tempo. Nunca o corpo. */
  note?: (detail: Record<string, unknown>) => void;
  now?: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  loginTimeoutMs?: number;
}

/** O que o login da Microsoft responde. */
interface TokenAnswer {
  access_token?: string;
  refresh_token?: string;
  id_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
  error_codes?: number[];
  // O código para digitar, para o "Usar um código".
  device_code?: string;
  user_code?: string;
  verification_uri?: string;
  interval?: number;
}

/** Uma reunião, do jeito que o Graph a entrega. */
interface GraphEvent {
  id?: string;
  subject?: string | null;
  start?: { dateTime?: string; timeZone?: string };
  end?: { dateTime?: string; timeZone?: string };
  showAs?: string;
  isAllDay?: boolean;
  isCancelled?: boolean;
  responseStatus?: { response?: string };
}

const wait = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => (clearTimeout(timer), reject(signal.reason)), { once: true });
  });

const base64url = (bytes: Buffer): string => bytes.toString('base64url');

/** O meio de um token assinado, lido sem conferir: só para mostrar a conta e ver o que ele pode fazer. */
function claimsOf(token: string | undefined): Record<string, unknown> {
  const middle = token?.split('.')[1];
  if (!middle) return {};
  try {
    const claims: unknown = JSON.parse(Buffer.from(middle, 'base64url').toString('utf8'));
    return claims && typeof claims === 'object' ? (claims as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Os números AADSTS no que a Microsoft disse. */
function codesOf(answer: Pick<TokenAnswer, 'error_codes' | 'error_description'>): number[] {
  const said = [...(answer.error_description ?? '').matchAll(/AADSTS(\d+)/g)].map((match) => Number(match[1]));
  return [...new Set([...(answer.error_codes ?? []), ...said])];
}

/**
 * O que deu errado, como um dos problemas que o cartão explica em palavras
 * simples. Os números são da Microsoft (AADSTS…); as palavras, do OAuth.
 */
export function m365Problem(answer: Pick<TokenAnswer, 'error' | 'error_codes' | 'error_description'>): ConnectionProblemKind {
  const codes = new Set(codesOf(answer));
  const has = (...these: number[]): boolean => these.some((code) => codes.has(code));
  if (has(65001, 90094, 90095)) return 'm365-consent';
  if (has(700016, 90002, 90072)) return 'm365-app-unknown';
  if (has(53000, 53001, 53002, 53003, 53004, 530032, 50097)) return 'm365-blocked';
  if (has(7000218)) return 'm365-public-client';
  if (answer.error === 'invalid_grant' || answer.error === 'interaction_required' || has(50076, 50079, 50173, 70000, 70008, 700082, 54005)) {
    return 'm365-login-again';
  }
  if (answer.error === 'access_denied' || answer.error === 'authorization_declined' || answer.error === 'expired_token' || has(65004)) {
    return 'm365-login-failed';
  }
  return 'unexpected';
}

/** O que vai para o diagnóstico sobre uma recusa: as palavras e os números, nunca a descrição (ela pode dizer o nome da empresa). */
const detailOf = (answer: TokenAnswer, status?: number): string =>
  [status, answer.error, ...codesOf(answer).map((code) => `AADSTS${code}`)].filter(Boolean).join(' ');

const refusal = (answer: TokenAnswer, status?: number): ConnectError => new ConnectError(m365Problem(answer), detailOf(answer, status));

/** Os horários do Graph vêm sem fuso quando pedidos em UTC ("2026-11-25T13:00:00.0000000"). */
function momentOf(value: { dateTime?: string; timeZone?: string } | undefined): string | null {
  const text = value?.dateTime;
  if (!text) return null;
  const trimmed = text.replace(/(\.\d{3})\d+$/, '$1');
  const at = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(trimmed) ? trimmed : `${trimmed}Z`);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

const SHOW_AS: Record<string, MeetingShowAs> = {
  free: 'free',
  tentative: 'tentative',
  busy: 'busy',
  oof: 'oof',
  workingelsewhere: 'elsewhere',
};

/** Uma reunião do jeito que o app guarda, ou nada quando a do Graph não é uma que o app entende. */
export function meetingOf(event: GraphEvent): Meeting | null {
  const start = momentOf(event.start);
  const end = momentOf(event.end);
  if (!event.id || !start || !end || end <= start) return null;
  return {
    id: event.id,
    subject: (event.subject ?? '').trim(),
    start,
    end,
    showAs: SHOW_AS[(event.showAs ?? '').toLowerCase()] ?? 'unknown',
    allDay: event.isAllDay === true,
    cancelled: event.isCancelled === true,
    declined: event.responseStatus?.response === 'declined',
  };
}

/** Se o login deixa o app ler o calendário. Desconhecido (nada dito) conta como sim: se não deixar, o Graph vai dizer não. */
export function mayReadCalendar(answer: Pick<TokenAnswer, 'access_token' | 'scope'>): boolean {
  const scp = claimsOf(answer.access_token)['scp'];
  const granted = [
    ...(typeof scp === 'string' ? scp.split(' ') : []),
    ...(answer.scope ?? '').split(' ').map((scope) => scope.replace(/^https:\/\/graph\.microsoft\.com\//i, '')),
  ].filter(Boolean);
  const meaningful = granted.filter((scope) => !/^(openid|profile|email|offline_access)$/i.test(scope));
  return meaningful.length === 0 || meaningful.some((scope) => CALENDAR_SCOPE.test(scope));
}

/** Quem entrou, do jeito que a Microsoft diz. */
function accountOf(answer: TokenAnswer): string {
  const id = claimsOf(answer.id_token);
  const access = claimsOf(answer.access_token);
  for (const value of [id['preferred_username'], id['email'], access['upn'], access['unique_name'], id['name']]) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

/** A página que o navegador mostra quando o login volta para o app. */
function pageOf(done: boolean): string {
  const [title, text] = done
    ? ['Pronto', 'O mharness já pode ler o seu calendário. Pode fechar esta aba e voltar para o app.']
    : ['O login não terminou', 'Volte para o mharness para ver o que aconteceu.'];
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>mharness</title></head><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;color:#0B1B33"><h1 style="font-size:1.5rem">${title}</h1><p>${text}</p></body></html>`;
}

/** Um endereço de uso único neste computador para o login voltar. Os dois loopbacks: "localhost" pode ser qualquer um deles. */
async function listenForAnswer(): Promise<{ port: number; answer(state: string, signal: AbortSignal, timeoutMs: number): Promise<URLSearchParams>; close(): void }> {
  const servers: Server[] = [];
  let deliver: ((params: URLSearchParams) => void) | null = null;
  let expected = '';

  const handle = (request: IncomingMessage, response: ServerResponse): void => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const params = url.searchParams;
    if (url.pathname !== '/' || !params.get('state')) {
      response.writeHead(404, { Connection: 'close' }).end();
      return;
    }
    if (params.get('state') !== expected) {
      response.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' }).end(pageOf(false));
      return;
    }
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' }).end(pageOf(params.has('code')));
    deliver?.(params);
  };

  const listen = (host: string, port: number): Promise<Server> =>
    new Promise((resolve, reject) => {
      const server = createServer(handle);
      server.once('error', reject);
      server.listen(port, host, () => resolve(server));
    });

  const first = await listen('127.0.0.1', 0);
  servers.push(first);
  const port = (first.address() as AddressInfo).port;
  // Onde o IPv6 está desligado, ou a porta já está ocupada nele, o primeiro basta.
  await listen('::1', port).then((server) => servers.push(server), () => undefined);

  return {
    port,
    answer(state, signal, timeoutMs) {
      expected = state;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new ConnectError('m365-login-failed', 'timeout')), timeoutMs);
        const stop = (): void => {
          clearTimeout(timer);
          deliver = null;
        };
        deliver = (params) => {
          stop();
          resolve(params);
        };
        if (signal.aborted) {
          stop();
          reject(signal.reason);
          return;
        }
        signal.addEventListener('abort', () => (stop(), reject(signal.reason)), { once: true });
      });
    },
    close() {
      for (const server of servers) {
        server.close();
        server.closeAllConnections?.();
      }
    },
  };
}

export function createM365Service(options: M365Options): CalendarService {
  const authority = (options.authority ?? AUTHORITY).replace(/\/+$/, '');
  const graph = (options.graph ?? GRAPH).replace(/\/+$/, '');
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? wait;
  const loginTimeoutMs = options.loginTimeoutMs ?? LOGIN_TIMEOUT_MS;

  /** A chave do calendário, só na memória. */
  let access: { token: string; until: number } | null = null;
  let renewing: Promise<string> | null = null;
  /** Onde o computador não consegue guardar segredos cifrados, o login dura até o app fechar. */
  let keptHere: string | null = null;

  const tenant = (): string => options.tenant()?.trim() || 'organizations';
  const clientId = (): string => {
    const id = options.clientId()?.trim();
    if (!id) throw new ConnectError('m365-app-id-missing');
    return id;
  };
  const endpoint = (path: 'authorize' | 'token' | 'devicecode'): string => `${authority}/${encodeURIComponent(tenant())}/oauth2/v2.0/${path}`;

  const noted = (url: string, started: number, extra: Record<string, unknown>): void =>
    options.note?.({ url: url.replace(/\?.*$/, ''), ...extra, ms: now() - started });

  /** Pergunta ao login da Microsoft, como formulário, como o OAuth quer. Nunca se repete sozinho: um código vale uma vez. */
  async function ask(url: string, form: Record<string, string>, signal?: AbortSignal): Promise<{ status: number; answer: TokenAnswer }> {
    const started = now();
    let response: Response;
    try {
      response = await options.fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: new URLSearchParams(form).toString(),
        signal: AbortSignal.any([AbortSignal.timeout(REQUEST_TIMEOUT_MS), ...(signal ? [signal] : [])]),
      });
    } catch (error) {
      noted(url, started, { error: String((error as Error)?.message ?? error) });
      if (signal?.aborted) throw error;
      throw new ConnectError('offline', (error as Error)?.message);
    }
    const answer = (await response.json().catch(() => ({}))) as TokenAnswer;
    noted(url, started, { status: response.status, ...(answer.error ? { said: detailOf(answer) } : {}) });
    return { status: response.status, answer };
  }

  /** Voltou um login novo ou uma renovação: a chave vai para a memória, o login renovável para o cofre. */
  async function take(answer: TokenAnswer): Promise<string> {
    const token = answer.access_token ?? '';
    access = { token, until: now() + Math.max(60, answer.expires_in ?? 3600) * 1000 };
    if (answer.refresh_token) {
      keptHere = answer.refresh_token;
      await options.kept.set(answer.refresh_token).catch(() => undefined);
    }
    return token;
  }

  const renewable = (): string | undefined => options.kept.get() ?? keptHere ?? undefined;

  async function renew(signal?: AbortSignal): Promise<string> {
    const id = clientId();
    const refresh = renewable();
    if (!refresh) throw new ConnectError('m365-login-again', 'no sign-in kept');
    const { status, answer } = await ask(endpoint('token'), { client_id: id, grant_type: 'refresh_token', refresh_token: refresh, scope: SCOPES }, signal);
    if (status !== 200 || !answer.access_token) {
      const problem = refusal(answer, status);
      // Um login que a Microsoft não aceita mais é esquecido; uma falha passageira o mantém para a próxima tentativa.
      if (problem.kind === 'm365-login-again') await forget();
      if (status >= 500 || status === 429) throw new ConnectError('offline', detailOf(answer, status));
      throw problem;
    }
    return take(answer);
  }

  async function forget(): Promise<void> {
    access = null;
    keptHere = null;
    await options.kept.set(null).catch(() => undefined);
  }

  /** A chave do calendário, renovada quando está para vencer. Uma renovação por vez. */
  function key(signal?: AbortSignal): Promise<string> {
    if (access && access.until - RENEW_BEFORE_MS > now()) return Promise.resolve(access.token);
    renewing ??= renew(signal).finally(() => {
      renewing = null;
    });
    return renewing;
  }

  /** O caminho do navegador: a página da Microsoft, depois de volta a este computador com um código que vale uma vez. */
  async function inTheBrowser(id: string, step: StepReporter, signal: AbortSignal): Promise<TokenAnswer> {
    const verifier = base64url(randomBytes(32));
    const challenge = base64url(createHash('sha256').update(verifier).digest());
    const state = base64url(randomBytes(16));
    const loop = await listenForAnswer();
    try {
      const redirectUri = `http://localhost:${loop.port}`;
      const url = `${endpoint('authorize')}?${new URLSearchParams({
        client_id: id,
        response_type: 'code',
        redirect_uri: redirectUri,
        response_mode: 'query',
        scope: SCOPES,
        state,
        code_challenge: challenge,
        code_challenge_method: 'S256',
        prompt: 'select_account',
      }).toString()}`;
      step({ kind: 'waiting-browser', url });
      options.openUrl(url);
      const params = await loop.answer(state, signal, loginTimeoutMs);
      const code = params.get('code');
      if (!code) {
        throw refusal({
          error: params.get('error') ?? 'access_denied',
          error_description: params.get('error_description') ?? undefined,
        });
      }
      const { status, answer } = await ask(
        endpoint('token'),
        { client_id: id, grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier, scope: SCOPES },
        signal,
      );
      if (status !== 200 || !answer.access_token) throw refusal(answer, status);
      return answer;
    } finally {
      loop.close();
    }
  }

  /** O caminho do código: a pessoa digita um código no site da Microsoft; o app pergunta de tempos em tempos se ela terminou. */
  async function withACode(id: string, step: StepReporter, signal: AbortSignal): Promise<TokenAnswer> {
    const started = await ask(endpoint('devicecode'), { client_id: id, scope: SCOPES }, signal);
    const { device_code: device, user_code: code, verification_uri: url } = started.answer;
    if (started.status !== 200 || !device || !code || !url) throw refusal(started.answer, started.status);
    step({ kind: 'device-code', code, url });
    let every = Math.max(1, started.answer.interval ?? 5) * 1000;
    const until = now() + Math.max(60, started.answer.expires_in ?? 900) * 1000;
    for (;;) {
      await sleep(every, signal);
      if (now() > until) throw new ConnectError('m365-login-failed', 'expired_token');
      const { status, answer } = await ask(
        endpoint('token'),
        { client_id: id, grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: device },
        signal,
      );
      if (status === 200 && answer.access_token) return answer;
      if (answer.error === 'authorization_pending') continue;
      if (answer.error === 'slow_down') {
        every += 5000;
        continue;
      }
      throw refusal(answer, status);
    }
  }

  /** Lê uma página do Graph, esperando quando o Graph pede, com uma chave nova quando a que está em mãos para de funcionar. */
  async function page(url: string, signal?: AbortSignal): Promise<{ value?: GraphEvent[]; '@odata.nextLink'?: string }> {
    let renewed = false;
    for (let waits = 0; ; ) {
      const token = await key(signal);
      const started = now();
      let response: Response;
      try {
        response = await options.fetch(url, {
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', Prefer: 'outlook.timezone="UTC"' },
          signal: AbortSignal.any([AbortSignal.timeout(REQUEST_TIMEOUT_MS), ...(signal ? [signal] : [])]),
        });
      } catch (error) {
        noted(url, started, { error: String((error as Error)?.message ?? error) });
        if (signal?.aborted) throw error;
        throw new ConnectError('offline', (error as Error)?.message);
      }
      noted(url, started, { status: response.status });
      if ((response.status === 429 || response.status === 503) && waits < MAX_WAITS) {
        waits++;
        await response.body?.cancel().catch(() => undefined);
        const seconds = Number(response.headers.get('retry-after'));
        await sleep(Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds * 1000, MAX_WAIT_MS) : 1000, signal);
        continue;
      }
      if (response.status === 401 && !renewed) {
        // A chave foi recusada antes da hora (revogada, por exemplo): uma nova, uma vez só.
        renewed = true;
        access = null;
        await response.body?.cancel().catch(() => undefined);
        continue;
      }
      if (response.status === 401) throw new ConnectError('m365-login-again', '401');
      if (response.status === 403) throw new ConnectError('m365-no-calendar', '403');
      if (response.status === 429 || response.status >= 500) throw new ConnectError('offline', String(response.status));
      if (!response.ok) throw new ConnectError('unexpected', String(response.status));
      try {
        return (await response.json()) as { value?: GraphEvent[]; '@odata.nextLink'?: string };
      } catch (error) {
        throw new ConnectError('unexpected', `not JSON: ${(error as Error).message}`);
      }
    }
  }

  return {
    async signIn({ step, signal, deviceCode }) {
      const id = clientId();
      const answer = deviceCode ? await withACode(id, step, signal) : await inTheBrowser(id, step, signal);
      if (!mayReadCalendar(answer)) throw new ConnectError('m365-no-calendar', 'no calendar scope');
      await take(answer);
      return { account: accountOf(answer), method: deviceCode ? 'm365-code' : 'm365' };
    },

    async meetings({ from, to, signal }) {
      const query = new URLSearchParams({
        startDateTime: from,
        endDateTime: to,
        $select: 'subject,start,end,showAs,isAllDay,isCancelled,responseStatus',
        $orderby: 'start/dateTime',
        $top: '100',
      });
      const items: Meeting[] = [];
      let url: string | undefined = `${graph}/me/calendarView?${query.toString()}`;
      for (let count = 0; url && count < MAX_PAGES; count++) {
        const got = await page(url, signal);
        for (const event of got.value ?? []) {
          const meeting = meetingOf(event);
          if (meeting) items.push(meeting);
        }
        // A próxima página é um endereço do próprio Graph; qualquer outro não é seguido.
        const next = got['@odata.nextLink'];
        url = next && next.startsWith(`${graph}/`) ? next : undefined;
      }
      return items;
    },

    async signOut() {
      await forget();
    },
  };
}
