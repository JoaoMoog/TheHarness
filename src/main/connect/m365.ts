import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ConnectionProblemKind, Meeting, MeetingShowAs } from '@shared/domain';
import { ConnectError } from '@shared/engine/services';
import type { CalendarService, StepReporter } from '@shared/engine/services';
import type { Fetch } from './http';

/**
 * The person's Microsoft 365 calendar, only read, through Microsoft Graph.
 *
 * Signing in uses the app the company's IT registered (its ID is the variable
 * M365_CLIENT_ID) as a desktop app. Microsoft's sign-in opens in the browser,
 * where the company's rules for this computer apply, and comes back to a
 * one-off address on this computer (http://localhost, any port), protected
 * by a one-off secret (PKCE). With "Usar um código", the person types a code
 * on Microsoft's site instead. No password passes through the app.
 *
 * What is kept: the renewable sign-in, encrypted with the other secrets. The
 * key to the calendar lives only in memory and lasts about an hour. Nothing
 * about the meetings is written down here, not even in the diagnostics: only
 * addresses, statuses and times.
 */

const AUTHORITY = 'https://login.microsoftonline.com';
const GRAPH = 'https://graph.microsoft.com/v1.0';
/** What the app the IT approved may do (`.default`), plus who signed in and staying signed in. */
const SCOPES = 'openid profile offline_access https://graph.microsoft.com/.default';
/** Any of these lets the app read the meetings. */
const CALENDAR_SCOPE = /^Calendars\.(ReadBasic|Read|ReadWrite)(\.All|\.Shared)?$/i;
const LOGIN_TIMEOUT_MS = 10 * 60_000;
const REQUEST_TIMEOUT_MS = 30_000;
/** A key about to expire is renewed before it is used. */
const RENEW_BEFORE_MS = 5 * 60_000;
/** Graph hands a long list out in pages; a day has far fewer meetings than this. */
const MAX_PAGES = 20;
const MAX_WAITS = 2;
const MAX_WAIT_MS = 10_000;

export interface M365Options {
  fetch: Fetch;
  /** Where Microsoft's sign-in is. The tests point it at a stand-in. */
  authority?: string;
  /** Where Microsoft Graph is. */
  graph?: string;
  /** The ID of the app the company's IT registered. */
  clientId: () => string | undefined;
  /** The company's directory (AZURE_TENANT_ID). Without one, any work account. */
  tenant: () => string | undefined;
  openUrl: (url: string) => void;
  /** The renewable sign-in, kept encrypted. */
  kept: { get(): string | undefined; set(value: string | null): Promise<void> };
  /** Told about every request, for the diagnostics: where, the status or the error, how long. Never the body. */
  note?: (detail: Record<string, unknown>) => void;
  now?: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  loginTimeoutMs?: number;
}

/** What Microsoft's sign-in answers. */
interface TokenAnswer {
  access_token?: string;
  refresh_token?: string;
  id_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
  error_codes?: number[];
  // The code to type, for "Usar um código".
  device_code?: string;
  user_code?: string;
  verification_uri?: string;
  interval?: number;
}

/** One meeting, as Graph hands it out. */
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

/** The middle of a signed token, read without checking it: only to show the account and see what it may do. */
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

/** The AADSTS numbers in what Microsoft said. */
function codesOf(answer: Pick<TokenAnswer, 'error_codes' | 'error_description'>): number[] {
  const said = [...(answer.error_description ?? '').matchAll(/AADSTS(\d+)/g)].map((match) => Number(match[1]));
  return [...new Set([...(answer.error_codes ?? []), ...said])];
}

/**
 * What went wrong, as one of the problems the card explains in plain words.
 * The numbers are Microsoft's (AADSTS…); the words, OAuth's.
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

/** What goes into the diagnostics about a refusal: the words and numbers, never the description (it can name the company). */
const detailOf = (answer: TokenAnswer, status?: number): string =>
  [status, answer.error, ...codesOf(answer).map((code) => `AADSTS${code}`)].filter(Boolean).join(' ');

const refusal = (answer: TokenAnswer, status?: number): ConnectError => new ConnectError(m365Problem(answer), detailOf(answer, status));

/** Graph's moments come without a zone when asked in UTC ("2026-11-25T13:00:00.0000000"). */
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

/** One meeting as the app keeps it, or nothing when Graph's is not one the app understands. */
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

/** Whether the sign-in lets the app read the calendar. Unknown (nothing said) counts as yes: Graph will say no if not. */
export function mayReadCalendar(answer: Pick<TokenAnswer, 'access_token' | 'scope'>): boolean {
  const scp = claimsOf(answer.access_token)['scp'];
  const granted = [
    ...(typeof scp === 'string' ? scp.split(' ') : []),
    ...(answer.scope ?? '').split(' ').map((scope) => scope.replace(/^https:\/\/graph\.microsoft\.com\//i, '')),
  ].filter(Boolean);
  const meaningful = granted.filter((scope) => !/^(openid|profile|email|offline_access)$/i.test(scope));
  return meaningful.length === 0 || meaningful.some((scope) => CALENDAR_SCOPE.test(scope));
}

/** Who signed in, as Microsoft says it. */
function accountOf(answer: TokenAnswer): string {
  const id = claimsOf(answer.id_token);
  const access = claimsOf(answer.access_token);
  for (const value of [id['preferred_username'], id['email'], access['upn'], access['unique_name'], id['name']]) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

/** The page the browser shows once the sign-in comes back to the app. */
function pageOf(done: boolean): string {
  const [title, text] = done
    ? ['Pronto', 'O Harness já pode ler o seu calendário. Pode fechar esta aba e voltar para o app.']
    : ['O login não terminou', 'Volte para o Harness para ver o que aconteceu.'];
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Harness</title></head><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;color:#0B1B33"><h1 style="font-size:1.5rem">${title}</h1><p>${text}</p></body></html>`;
}

/** A one-off address on this computer for the sign-in to come back to. Both loopbacks: "localhost" may be either. */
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
  // Where IPv6 is off, or the port is taken there, the first one is enough.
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

  /** The key to the calendar, only in memory. */
  let access: { token: string; until: number } | null = null;
  let renewing: Promise<string> | null = null;
  /** Where the computer cannot keep secrets encrypted, the sign-in lasts until the app closes. */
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

  /** Asks Microsoft's sign-in, form-encoded, as OAuth wants. Never repeated by itself: a code works once. */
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

  /** A fresh sign-in or a renewal came back: the key goes to memory, the renewable sign-in to the safe. */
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
      // A sign-in Microsoft no longer takes is forgotten; a passing failure keeps it for the next try.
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

  /** The key to the calendar, renewed when it is about to expire. One renewal at a time. */
  function key(signal?: AbortSignal): Promise<string> {
    if (access && access.until - RENEW_BEFORE_MS > now()) return Promise.resolve(access.token);
    renewing ??= renew(signal).finally(() => {
      renewing = null;
    });
    return renewing;
  }

  /** The browser way: Microsoft's page, then back to this computer with a code that works once. */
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

  /** The code way: the person types a code on Microsoft's site; the app asks now and then whether they are done. */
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

  /** Reads one page of Graph, waiting when Graph asks to, with a fresh key when the one in hand stops working. */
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
        // The key was turned down before its time (taken back, say): one fresh one, once.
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
        // The next page is Graph's own address; anything else is not followed.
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
