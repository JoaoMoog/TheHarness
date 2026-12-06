import { createHash, randomBytes } from 'node:crypto';
import type { ConnectionProblemKind, ConnectionStep } from '@shared/domain/model';
import { ConnectError } from '@shared/application/ports';
import type { Fetch } from '../http';
import { listenForAnswer } from '../loopback';

/**
 * O login da Microsoft da própria pessoa para o Azure DevOps, como a extensão
 * do Azure e o Git Credential Manager fazem: o navegador abre a página da
 * Microsoft (com as regras e o MFA da empresa), a pessoa entra com a conta
 * dela, e o app recebe um token que vale com as permissões dela no Azure
 * DevOps. Nenhuma senha passa pelo app, e nenhum token pessoal (PAT) é criado.
 *
 * O aplicativo que pede o login é o do Visual Studio, o mesmo que o Git
 * Credential Manager usa para o Azure DevOps (a TI pode trocar em
 * AZURE_DEVOPS_CLIENT_ID). Ele aceita contas da empresa (Entra ID) e, pela
 * autoridade "organizations", também as organizações de contas pessoais da
 * Microsoft.
 *
 * O que fica guardado: o login renovável, cifrado pelo Windows junto com os
 * outros segredos, com o diretório e a conta. O token de acesso vive só na
 * memória, dura cerca de uma hora e é renovado sozinho, sem abrir nada.
 */

const AUTHORITY = 'https://login.microsoftonline.com';
/** O Visual Studio: o aplicativo que o Git Credential Manager usa para o Azure DevOps. */
export const AZURE_DEVOPS_CLIENT_ID = '872cd9fa-d31f-45e0-9eab-6e460a02d1f1';
/** O Azure DevOps, como recurso do Entra ID: o que a pessoa pode fazer nele, sem pedir mais nada. */
export const AZURE_DEVOPS_SCOPE = '499b84ac-1321-427f-aa17-267ca6975798/.default';
const SCOPES = `${AZURE_DEVOPS_SCOPE} openid profile offline_access`;
const NO_TENANT = '00000000-0000-0000-0000-000000000000';
const LOGIN_TIMEOUT_MS = 10 * 60_000;
const REQUEST_TIMEOUT_MS = 30_000;
/** Um token prestes a vencer é renovado antes de ser usado. */
const RENEW_BEFORE_MS = 5 * 60_000;

export interface EntraLoginOptions {
  fetch: Fetch;
  /** Onde fica o login da Microsoft. Os testes o apontam para um de mentira. */
  authority?: string;
  /** O aplicativo que pede o login: o do Visual Studio, ou o que a TI disse. */
  clientId: () => string | undefined;
  openUrl: (url: string) => void;
  /** O login renovável, guardado cifrado. */
  kept: { get(): string | undefined; set(value: string | null): Promise<void> };
  /** Fica sabendo de cada pedido, para o diagnóstico: para onde, o status ou o erro, quanto tempo. Nunca o corpo. */
  note?: (detail: Record<string, unknown>) => void;
  now?: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  loginTimeoutMs?: number;
}

export interface EntraToken {
  token: string;
  /** Milissegundos desde 1970. */
  expiresAt: number;
}

export interface EntraSignIn extends EntraToken {
  /** Quem entrou, como a Microsoft diz (em geral o e-mail). */
  account: string;
  /** O diretório em que o login foi feito, quando é o de uma empresa. */
  tenant?: string;
}

export interface EntraLogin {
  /** Abre o login da Microsoft no navegador (ou com um código) e espera a pessoa terminar. */
  signIn(input: { tenant?: string; step: (step: ConnectionStep) => void; signal: AbortSignal; deviceCode?: boolean }): Promise<EntraSignIn>;
  /** Um token que ainda vale, renovado sem abrir nada. Lança `az-login-failed` quando a pessoa precisa entrar de novo. */
  token(signal?: AbortSignal): Promise<EntraToken>;
  /** Se há um login guardado para renovar. */
  signedIn(): boolean;
  /** Esquece o login: o token, e o login renovável guardado. */
  signOut(): Promise<void>;
}

/** O que o login da Microsoft responde. */
interface TokenAnswer {
  access_token?: string;
  refresh_token?: string;
  id_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
  error_codes?: number[];
  device_code?: string;
  user_code?: string;
  verification_uri?: string;
  interval?: number;
}

/** O que fica guardado, cifrado. */
interface Kept {
  refresh: string;
  tenant?: string;
  account?: string;
}

const wait = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => (clearTimeout(timer), reject(signal.reason)), { once: true });
  });

/** O meio de um token assinado, lido sem conferir: só para mostrar a conta e o diretório. */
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

function codesOf(answer: Pick<TokenAnswer, 'error_codes' | 'error_description'>): number[] {
  const said = [...(answer.error_description ?? '').matchAll(/AADSTS(\d+)/g)].map((match) => Number(match[1]));
  return [...new Set([...(answer.error_codes ?? []), ...said])];
}

/** O que deu errado, como um dos problemas que o cartão do Azure DevOps já explica. */
export function entraProblem(answer: Pick<TokenAnswer, 'error' | 'error_codes' | 'error_description'>): ConnectionProblemKind {
  const codes = new Set(codesOf(answer));
  const has = (...these: number[]): boolean => these.some((code) => codes.has(code));
  // Bloqueado de propósito pelas regras do cliente: entrar de novo não ajudaria.
  if (has(53000, 53001, 53002, 53003, 53004, 530032, 50097, 65001, 7000112, 700016)) return 'blocked-by-company';
  // A conta não pertence àquele diretório, ou o diretório não existe.
  if (has(50020, 50034, 90072, 90002, 900023, 50128, 50059)) return 'no-access';
  return 'az-login-failed';
}

/** Para o diagnóstico: as palavras e os números, nunca a descrição (ela pode dizer o nome da empresa). */
const detailOf = (answer: TokenAnswer, status?: number): string =>
  [status, answer.error, ...codesOf(answer).map((code) => `AADSTS${code}`)].filter(Boolean).join(' ');

const refusal = (answer: TokenAnswer, status?: number): ConnectError => new ConnectError(entraProblem(answer), detailOf(answer, status));

/** Quem entrou, do jeito que a Microsoft diz. */
function whoOf(answer: TokenAnswer): { account: string } {
  const id = claimsOf(answer.id_token);
  const access = claimsOf(answer.access_token);
  let account = '';
  for (const value of [id['preferred_username'], id['email'], access['upn'], access['unique_name'], id['name']]) {
    if (typeof value === 'string' && value.trim()) {
      account = value.trim();
      break;
    }
  }
  return { account };
}

function readKept(text: string | undefined): Kept | null {
  if (!text) return null;
  try {
    const kept = JSON.parse(text) as Partial<Kept>;
    return typeof kept.refresh === 'string' && kept.refresh ? (kept as Kept) : null;
  } catch {
    return null;
  }
}

export function createEntraLogin(options: EntraLoginOptions): EntraLogin {
  const authority = (options.authority ?? AUTHORITY).replace(/\/+$/, '');
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? wait;
  const loginTimeoutMs = options.loginTimeoutMs ?? LOGIN_TIMEOUT_MS;

  let access: EntraToken | null = null;
  let renewing: Promise<EntraToken> | null = null;
  /** Onde o computador não consegue guardar segredos cifrados, o login dura até o app fechar. */
  let keptHere: Kept | null = null;

  const clientId = (): string => options.clientId()?.trim() || AZURE_DEVOPS_CLIENT_ID;
  // Sem diretório (uma organização de contas pessoais da Microsoft): "organizations", como o Git Credential Manager.
  const endpoint = (tenant: string | undefined, path: 'authorize' | 'token' | 'devicecode'): string =>
    `${authority}/${encodeURIComponent(tenant && tenant !== NO_TENANT ? tenant : 'organizations')}/oauth2/v2.0/${path}`;

  const noted = (url: string, started: number, extra: Record<string, unknown>): void => options.note?.({ url: url.replace(/\?.*$/, ''), ...extra, ms: now() - started });

  /** Pergunta ao login da Microsoft. Nunca se repete sozinho: um código vale uma vez. */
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

  const keptNow = (): Kept | null => readKept(options.kept.get()) ?? keptHere;

  async function keep(kept: Kept | null): Promise<void> {
    keptHere = kept;
    await options.kept.set(kept ? JSON.stringify(kept) : null).catch(() => undefined);
  }

  /** Um login novo ou uma renovação: o token para a memória, o login renovável para o cofre. */
  async function take(answer: TokenAnswer, before: Kept | null): Promise<EntraSignIn> {
    const who = whoOf(answer);
    const token = { token: answer.access_token ?? '', expiresAt: now() + Math.max(60, answer.expires_in ?? 3600) * 1000 };
    access = token;
    // A renovação volta ao mesmo diretório do login (o da organização), nunca ao que o token diz:
    // numa organização de contas pessoais, o token vem de um diretório da própria Microsoft.
    const tenant = before?.tenant;
    const account = who.account || before?.account || '';
    if (answer.refresh_token) await keep({ refresh: answer.refresh_token, ...(tenant ? { tenant } : {}), ...(account ? { account } : {}) });
    return { ...token, account, ...(tenant ? { tenant } : {}) };
  }

  async function forget(): Promise<void> {
    access = null;
    await keep(null);
  }

  async function renew(signal?: AbortSignal): Promise<EntraToken> {
    const kept = keptNow();
    if (!kept) throw new ConnectError('az-login-failed', 'no sign-in kept');
    const { status, answer } = await ask(
      endpoint(kept.tenant, 'token'),
      { client_id: clientId(), grant_type: 'refresh_token', refresh_token: kept.refresh, scope: SCOPES },
      signal,
    );
    if (status !== 200 || !answer.access_token) {
      if (status >= 500 || status === 429) throw new ConnectError('offline', detailOf(answer, status));
      // A Microsoft não aceita mais este login (venceu, foi revogado, a senha mudou): esquecido, a pessoa entra de novo.
      await forget();
      throw refusal(answer, status);
    }
    const { token, expiresAt } = await take(answer, kept);
    return { token, expiresAt };
  }

  async function inTheBrowser(tenant: string | undefined, step: (step: ConnectionStep) => void, signal: AbortSignal): Promise<TokenAnswer> {
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const state = randomBytes(16).toString('base64url');
    const loop = await listenForAnswer({
      done: 'O mharness já entrou no Azure DevOps com a sua conta. Pode fechar esta aba e voltar para o app.',
      timeout: () => new ConnectError('az-login-failed', 'timeout'),
    });
    try {
      const redirectUri = `http://localhost:${loop.port}`;
      const url = `${endpoint(tenant, 'authorize')}?${new URLSearchParams({
        client_id: clientId(),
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
      if (!code) throw refusal({ error: params.get('error') ?? 'access_denied', error_description: params.get('error_description') ?? undefined });
      const { status, answer } = await ask(
        endpoint(tenant, 'token'),
        { client_id: clientId(), grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier, scope: SCOPES },
        signal,
      );
      if (status !== 200 || !answer.access_token) throw refusal(answer, status);
      return answer;
    } finally {
      loop.close();
    }
  }

  async function withACode(tenant: string | undefined, step: (step: ConnectionStep) => void, signal: AbortSignal): Promise<TokenAnswer> {
    const started = await ask(endpoint(tenant, 'devicecode'), { client_id: clientId(), scope: SCOPES }, signal);
    const { device_code: device, user_code: code, verification_uri: url } = started.answer;
    if (started.status !== 200 || !device || !code || !url) throw refusal(started.answer, started.status);
    step({ kind: 'device-code', code, url });
    let every = Math.max(1, started.answer.interval ?? 5) * 1000;
    const until = now() + Math.max(60, started.answer.expires_in ?? 900) * 1000;
    for (;;) {
      await sleep(every, signal);
      if (now() > until) throw new ConnectError('az-login-failed', 'expired_token');
      const { status, answer } = await ask(
        endpoint(tenant, 'token'),
        { client_id: clientId(), grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: device },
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

  return {
    async signIn({ tenant, step, signal, deviceCode }) {
      access = null;
      const answer = deviceCode ? await withACode(tenant, step, signal) : await inTheBrowser(tenant, step, signal);
      return take(answer, tenant ? { refresh: '', tenant } : null);
    },

    token(signal) {
      if (access && access.expiresAt - RENEW_BEFORE_MS > now()) return Promise.resolve(access);
      renewing ??= renew(signal).finally(() => {
        renewing = null;
      });
      return renewing;
    },

    signedIn() {
      return keptNow() !== null;
    },

    async signOut() {
      await forget();
    },
  };
}
