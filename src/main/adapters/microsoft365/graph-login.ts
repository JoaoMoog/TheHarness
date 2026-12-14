import { createHash, randomBytes } from 'node:crypto';
import type { ConnectionProblemKind } from '@shared/domain/model';
import { ConnectError } from '@shared/application/ports';
import type { StepReporter } from '@shared/application/ports';
import type { Fetch } from '../http';
import { listenForAnswer } from '../loopback';

/**
 * O login da Microsoft da própria pessoa no aplicativo que a empresa cadastrou
 * no Entra ID, e as leituras do Microsoft Graph com ele. Um login só serve ao
 * calendário e às mensagens do Teams (a conexão "Microsoft 365"): a pessoa
 * entra uma vez e o que o aplicativo pode fazer vale para os dois.
 *
 * O login abre no navegador, onde valem as regras da empresa para este
 * computador, e volta para um endereço de uso único neste computador
 * (http://localhost, qualquer porta), protegido por um segredo de uso único
 * (PKCE). Com "Usar um código", a pessoa digita, em vez disso, um código no
 * site da Microsoft. Nenhuma senha passa pelo app.
 *
 * O que fica guardado: o login renovável, cifrado junto com os outros segredos.
 * A chave do Graph vive só na memória e dura cerca de uma hora. Nada do que o
 * Graph responde vai para o diagnóstico: só endereços, status e tempos.
 */

const AUTHORITY = 'https://login.microsoftonline.com';
export const GRAPH = 'https://graph.microsoft.com/v1.0';
/** O que o aplicativo aprovado pode fazer (`.default`), mais saber quem entrou e manter o login. */
const SCOPES = 'openid profile offline_access https://graph.microsoft.com/.default';
const LOGIN_TIMEOUT_MS = 10 * 60_000;
const REQUEST_TIMEOUT_MS = 30_000;
/** Uma chave prestes a vencer é renovada antes de ser usada. */
const RENEW_BEFORE_MS = 5 * 60_000;
const MAX_WAITS = 2;
const MAX_WAIT_MS = 10_000;

export interface GraphLoginOptions {
  fetch: Fetch;
  /** Onde fica o login da Microsoft. Os testes o apontam para um de mentira. */
  authority?: string;
  /** Onde fica o Microsoft Graph. */
  graph?: string;
  /** O ID do aplicativo que a empresa cadastrou. */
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

/** O que muda de um uso para o outro: o que a aba do navegador diz no fim e o problema de um 403. */
export interface GraphLoginWords {
  done: string;
  /** O problema de quando o Graph diz que o aplicativo não pode ler aquilo (403). */
  forbidden: ConnectionProblemKind;
}

/** O que o login da Microsoft responde. */
export interface TokenAnswer {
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

export const wait = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => (clearTimeout(timer), reject(signal.reason)), { once: true });
  });

const base64url = (bytes: Buffer): string => bytes.toString('base64url');

/** O meio de um token assinado, lido sem conferir: só para mostrar a conta e ver o que ele pode fazer. */
export function claimsOf(token: string | undefined): Record<string, unknown> {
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

/** As permissões que um login deu, sem as de sempre (entrar, perfil, manter o login). Vazio quando nada foi dito. */
export function grantedScopes(answer: Pick<TokenAnswer, 'access_token' | 'scope'>): string[] {
  const scp = claimsOf(answer.access_token)['scp'];
  const granted = [
    ...(typeof scp === 'string' ? scp.split(' ') : []),
    ...(answer.scope ?? '').split(' ').map((scope) => scope.replace(/^https:\/\/graph\.microsoft\.com\//i, '')),
  ].filter(Boolean);
  return granted.filter((scope) => !/^(openid|profile|email|offline_access)$/i.test(scope));
}

/** Quem entrou, do jeito que a Microsoft diz. */
export function accountOf(answer: TokenAnswer): string {
  const id = claimsOf(answer.id_token);
  const access = claimsOf(answer.access_token);
  for (const value of [id['preferred_username'], id['email'], access['upn'], access['unique_name'], id['name']]) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

export interface GraphLogin {
  /** Entra pelo navegador (ou por um código) e guarda o login. Devolve o que a Microsoft respondeu, para conferir as permissões. */
  signIn(input: { step: StepReporter; signal: AbortSignal; deviceCode?: boolean }): Promise<TokenAnswer>;
  /** Lê um endereço do Graph, esperando quando ele pede, com uma chave nova quando a que está em mãos para de funcionar. */
  get<T>(url: string, signal?: AbortSignal, headers?: Record<string, string>): Promise<T>;
  /** Escreve no Graph (POST ou PATCH com JSON), com as mesmas esperas e a mesma renovação do `get`. */
  send<T>(method: 'POST' | 'PATCH', url: string, body: unknown, signal?: AbortSignal, forbidden?: ConnectionProblemKind): Promise<T>;
  /** Manda um arquivo (PUT com os bytes crus), como o OneDrive quer. */
  upload<T>(url: string, bytes: Uint8Array, signal?: AbortSignal, forbidden?: ConnectionProblemKind): Promise<T>;
  /** Lê um arquivo como bytes; `null` quando ele não existe mais. */
  bytes(url: string, signal?: AbortSignal): Promise<Uint8Array | null>;
  /** A chave de agora, renovada quando está para vencer: para ler quem entrou. */
  key(signal?: AbortSignal): Promise<string>;
  /** Esquece o login. */
  forget(): Promise<void>;
  /** Onde fica o Graph (sem a barra no fim): uma próxima página só é seguida quando é daqui. */
  graph: string;
  /**
   * O mesmo login (a mesma chave, o mesmo login guardado), com outro problema
   * para um 403: o calendário e o Teams dividem um login só, e cada um diz o
   * que falta do seu jeito.
   */
  withForbidden(forbidden: ConnectionProblemKind): GraphLogin;
}

export function createGraphLogin(options: GraphLoginOptions, words: GraphLoginWords): GraphLogin {
  const authority = (options.authority ?? AUTHORITY).replace(/\/+$/, '');
  const graph = (options.graph ?? GRAPH).replace(/\/+$/, '');
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? wait;
  const loginTimeoutMs = options.loginTimeoutMs ?? LOGIN_TIMEOUT_MS;

  /** A chave do Graph, só na memória. */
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

  /** A chave do Graph, renovada quando está para vencer. Uma renovação por vez. */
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
    const loop = await listenForAnswer({
      done: words.done,
      timeout: () => new ConnectError('m365-login-failed', 'timeout'),
    });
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

  interface RequestOptions {
    /** O problema de um 403. */
    forbidden: ConnectionProblemKind;
    raw?: Uint8Array;
    binary?: boolean;
  }

  async function request<T>(
    method: 'GET' | 'POST' | 'PATCH' | 'PUT',
    url: string,
    body: unknown,
    signal: AbortSignal | undefined,
    headers: Record<string, string>,
    extra: RequestOptions,
  ): Promise<T> {
    const forbiddenNow = extra.forbidden;
    let renewed = false;
    for (let waits = 0; ; ) {
      const token = await key(signal);
      const started = now();
      let response: Response;
      try {
        response = await options.fetch(url, {
          method,
          ...(extra.raw ? { body: extra.raw } : body === undefined ? {} : { body: JSON.stringify(body) }),
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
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
      if (response.status === 403) throw new ConnectError(forbiddenNow, '403');
      if (extra.binary && response.status === 404) return null as T;
      if (extra.binary && response.ok) return new Uint8Array(await response.arrayBuffer()) as T;
      if (response.status === 429 || response.status >= 500) throw new ConnectError('offline', String(response.status));
      if (!response.ok) throw new ConnectError('unexpected', String(response.status));
      // Um PATCH pode voltar sem corpo.
      if (response.status === 204) return undefined as T;
      try {
        return (await response.json()) as T;
      } catch (error) {
        throw new ConnectError('unexpected', `not JSON: ${(error as Error).message}`);
      }
    }
  }

  /** O login visto por quem usa: o que um 403 quer dizer muda de um uso para o outro; o resto é o mesmo. */
  function view(forbidden: ConnectionProblemKind): GraphLogin {
    return {
      async signIn({ step, signal, deviceCode }) {
        const id = clientId();
        const answer = deviceCode ? await withACode(id, step, signal) : await inTheBrowser(id, step, signal);
        await take(answer);
        return answer;
      },
      get: <T>(url: string, signal?: AbortSignal, headers: Record<string, string> = {}): Promise<T> => request<T>('GET', url, undefined, signal, headers, { forbidden }),
      send: <T>(method: 'POST' | 'PATCH', url: string, body: unknown, signal?: AbortSignal, said?: ConnectionProblemKind): Promise<T> =>
        request<T>(method, url, body, signal, {}, { forbidden: said ?? forbidden }),
      upload: <T>(url: string, bytes: Uint8Array, signal?: AbortSignal, said?: ConnectionProblemKind): Promise<T> =>
        request<T>('PUT', url, undefined, signal, { 'Content-Type': 'application/octet-stream' }, { forbidden: said ?? forbidden, raw: bytes }),
      bytes: (url: string, signal?: AbortSignal): Promise<Uint8Array | null> => request<Uint8Array | null>('GET', url, undefined, signal, {}, { forbidden, binary: true }),
      key,
      forget,
      graph,
      withForbidden: view,
    };
  }

  return view(words.forbidden);
}
