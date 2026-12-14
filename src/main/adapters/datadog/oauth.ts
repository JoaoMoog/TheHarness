import { createHash, randomBytes } from 'node:crypto';
import { ConnectError } from '@shared/application/ports';
import type { StepReporter } from '@shared/application/ports';
import type { DatadogAddress } from '@shared/domain/delivery/datadog';
import { listenForAnswer } from '../loopback';

/**
 * O login do Datadog pelo navegador, a partir do endereço que a pessoa usa
 * (https://suaempresa.datadoghq.com): o mesmo caminho que os clientes de MCP
 * fazem com o servidor MCP do Datadog (OAuth 2.1 com PKCE).
 *
 * 1. O servidor MCP do site diz quem autoriza (RFC 9728) e o autorizador diz
 *    os seus endereços (RFC 8414). Sem resposta, os endereços de costume.
 * 2. O app se cadastra sozinho como cliente público, sem segredo (cadastro
 *    dinâmico, RFC 7591), com o endereço de volta deste computador.
 * 3. O navegador abre a página de autorização do Datadog, no endereço da
 *    empresa (com o login único dela); a pessoa clica em Authorize e o Datadog
 *    volta para http://localhost com um código que vale uma vez.
 * 4. O código vira uma chave (que dura pouco) e um login renovável.
 *
 * O que fica guardado, cifrado com os outros segredos: o site, o cliente, o
 * endereço de renovar e o login renovável. A chave vive só na memória. Nenhuma
 * senha passa pelo app, e nada do que o Datadog responde vai para o log: só
 * endereços, status e tempos.
 */

const LOGIN_TIMEOUT_MS = 10 * 60_000;
const REQUEST_TIMEOUT_MS = 30_000;
/** Uma chave prestes a vencer é renovada antes de ser usada. */
const RENEW_BEFORE_MS = 2 * 60_000;
/** O caminho para onde o Datadog volta, neste computador. */
const CALLBACK = '/oauth/callback';
/** Além do que o MCP pede, o que a Sala lê pela API: os monitores e a contagem de erros nos logs. */
const API_SCOPES = ['monitors_read', 'logs_read_data'];

export interface DatadogOAuthOptions {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  openUrl: (url: string) => void;
  /** O login guardado (JSON), cifrado. */
  kept: { get(): string | undefined; set(value: string | null): Promise<void> };
  note?: (what: string, detail?: Record<string, unknown>) => void;
  now?: () => number;
  loginTimeoutMs?: number;
  /** Para os testes: um Datadog de mentira no lugar do servidor MCP, da API e da página de login. */
  urls?: { mcp: string; api: string; app: string };
}

/** O que fica guardado do login. */
interface Kept {
  site: string;
  subdomain?: string;
  clientId: string;
  tokenUrl: string;
  refresh: string;
  resource?: string;
}

/** Os endereços do autorizador. */
export interface DatadogAuthEndpoints {
  authorize: string;
  token: string;
  register: string;
  /** O que pedir na autorização; vazio, nada (o Datadog decide). */
  scopes: string[];
  /** O servidor MCP, como recurso pedido (RFC 8707). */
  resource: string;
}

export interface DatadogOAuth {
  /** Entra pelo navegador (mostrado por `step`) e guarda o login. */
  signIn(input: { address: DatadogAddress; step: StepReporter; signal: AbortSignal }): Promise<void>;
  /** Se há um login guardado (do site dado, quando dado). */
  has(site?: string): boolean;
  /** A chave de agora, renovada quando está para vencer. */
  token(signal?: AbortSignal): Promise<string>;
  /** A chave foi recusada antes da hora: a próxima é renovada. Devolve se há como renovar. */
  invalidate(): boolean;
  /** Esquece o login. */
  forget(): Promise<void>;
}

interface TokenAnswer {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

const base64url = (bytes: Buffer): string => bytes.toString('base64url');

/** Os endereços de costume do Datadog, quando ele não diz os seus: a página de login no endereço da empresa, o resto na API do site. */
export function defaultEndpoints(address: DatadogAddress, urls?: DatadogOAuthOptions['urls']): DatadogAuthEndpoints {
  const api = urls?.api ?? `https://api.${address.site}`;
  return {
    authorize: `${urls?.app ?? address.app}/oauth2/v1/authorize`,
    token: `${api}/oauth2/v1/token`,
    register: `${api}/api/v2/oauth2/register`,
    scopes: [],
    resource: mcpResource(address, urls),
  };
}

/** O servidor MCP do site, sem as escolhas de ferramentas: o recurso que o login pede. */
function mcpResource(address: DatadogAddress, urls?: DatadogOAuthOptions['urls']): string {
  return urls?.mcp ?? `https://mcp.${address.site}/v1/mcp`;
}

/**
 * A página de autorização no endereço da empresa: o Datadog costuma dizer a do
 * site (app.datadoghq.com), mas quem entra pelo login único da empresa começa
 * pelo endereço dela.
 */
export function companyAuthorize(authorize: string, address: DatadogAddress): string {
  if (!address.subdomain) return authorize;
  try {
    const url = new URL(authorize);
    if (url.hostname === address.site || url.hostname === `app.${address.site}`) {
      url.hostname = `${address.subdomain}.${address.site}`;
      return url.toString();
    }
  } catch {
    // Um endereço que não se entende fica como veio.
  }
  return authorize;
}

/** Se um endereço de volta recusado é o problema que o Datadog descreve. */
const aboutRedirect = (text: string | undefined): boolean => /redirect/i.test(text ?? '');

export function createDatadogOAuth(options: DatadogOAuthOptions): DatadogOAuth {
  const now = options.now ?? Date.now;
  const note = options.note ?? (() => undefined);
  const loginTimeoutMs = options.loginTimeoutMs ?? LOGIN_TIMEOUT_MS;
  let access: { token: string; until: number } | null = null;
  let renewing: Promise<string> | null = null;
  /** Onde o computador não guarda segredos cifrados, o login dura até o app fechar. */
  let keptHere: string | null = null;

  const kept = (): Kept | null => {
    const text = options.kept.get() ?? keptHere;
    if (!text) return null;
    try {
      const value = JSON.parse(text) as Partial<Kept>;
      return value.clientId && value.refresh && value.tokenUrl && value.site ? (value as Kept) : null;
    } catch {
      return null;
    }
  };

  async function keep(value: Kept | null): Promise<void> {
    const text = value ? JSON.stringify(value) : null;
    keptHere = text;
    await options.kept.set(text).catch(() => undefined);
  }

  async function call(url: string, init: RequestInit, signal?: AbortSignal): Promise<{ status: number; text: string }> {
    const started = now();
    try {
      const response = await options.fetch(url, { ...init, signal: AbortSignal.any([AbortSignal.timeout(REQUEST_TIMEOUT_MS), ...(signal ? [signal] : [])]) });
      const text = await response.text();
      note('datadog login', { url: url.replace(/\?.*$/, ''), status: response.status, ms: now() - started });
      return { status: response.status, text };
    } catch (error) {
      note('datadog login', { url: url.replace(/\?.*$/, ''), error: String((error as Error)?.message ?? error), ms: now() - started });
      if (signal?.aborted) throw error;
      throw new ConnectError('offline', (error as Error)?.message);
    }
  }

  const json = <T>(text: string): T | null => {
    try {
      return JSON.parse(text) as T;
    } catch {
      return null;
    }
  };

  /** Pergunta ao Datadog os endereços do login. Qualquer falha fica com os de costume. */
  async function discover(address: DatadogAddress, signal: AbortSignal): Promise<DatadogAuthEndpoints> {
    const fallback = defaultEndpoints(address, options.urls);
    const resource = new URL(fallback.resource);
    const metadata = async <T>(url: string): Promise<T | null> => {
      const { status, text } = await call(url, { headers: { accept: 'application/json' } }, signal).catch((error: unknown) => {
        if (signal.aborted) throw error;
        return { status: 0, text: '' };
      });
      return status === 200 ? json<T>(text) : null;
    };
    const protectedResource =
      (await metadata<{ authorization_servers?: string[]; scopes_supported?: string[] }>(`${resource.origin}/.well-known/oauth-protected-resource${resource.pathname}`)) ??
      (await metadata<{ authorization_servers?: string[]; scopes_supported?: string[] }>(`${resource.origin}/.well-known/oauth-protected-resource`));
    const server = protectedResource?.authorization_servers?.find((each) => /^https?:\/\//.test(each));
    if (!server) return fallback;
    const issuer = new URL(server);
    const path = issuer.pathname.replace(/\/+$/, '');
    const auth =
      (await metadata<{ authorization_endpoint?: string; token_endpoint?: string; registration_endpoint?: string; scopes_supported?: string[] }>(
        `${issuer.origin}/.well-known/oauth-authorization-server${path}`,
      )) ?? (path ? await metadata<{ authorization_endpoint?: string; token_endpoint?: string; registration_endpoint?: string; scopes_supported?: string[] }>(`${issuer.origin}${path}/.well-known/oauth-authorization-server`) : null);
    if (!auth?.authorization_endpoint || !auth.token_endpoint) return fallback;
    // O que o MCP pede, e o que a Sala lê pela API quando o autorizador diz que oferece.
    const offered = new Set(auth.scopes_supported ?? []);
    const scopes = [...new Set([...(protectedResource?.scopes_supported ?? []), ...API_SCOPES.filter((scope) => offered.has(scope))])];
    return {
      authorize: companyAuthorize(auth.authorization_endpoint, address),
      token: auth.token_endpoint,
      register: auth.registration_endpoint ?? fallback.register,
      scopes,
      resource: fallback.resource,
    };
  }

  /** O cadastro do app como cliente público, com o endereço de volta deste login. */
  async function register(endpoints: DatadogAuthEndpoints, redirectUri: string, signal: AbortSignal): Promise<string> {
    const { status, text } = await call(
      endpoints.register,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          client_name: 'Maestro',
          redirect_uris: [redirectUri],
          grant_types: ['authorization_code', 'refresh_token'],
          response_types: ['code'],
          token_endpoint_auth_method: 'none',
          ...(endpoints.scopes.length > 0 ? { scope: endpoints.scopes.join(' ') } : {}),
        }),
      },
      signal,
    );
    const answer = json<{ client_id?: string; error?: string; error_description?: string }>(text);
    if ((status === 200 || status === 201) && answer?.client_id) return answer.client_id;
    if (answer?.error === 'invalid_redirect_uri' || aboutRedirect(answer?.error_description)) throw new ConnectError('datadog-redirect', `${status} ${answer?.error ?? ''}`.trim());
    if (status === 404) throw new ConnectError('datadog-site', `register ${status}`);
    if (status === 429 || status >= 500) throw new ConnectError('offline', `register ${status}`);
    throw new ConnectError('datadog-login-failed', `register ${status} ${answer?.error ?? ''}`.trim());
  }

  async function exchange(url: string, form: Record<string, string>, signal?: AbortSignal): Promise<{ status: number; answer: TokenAnswer }> {
    const { status, text } = await call(
      url,
      { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams(form).toString() },
      signal,
    );
    return { status, answer: json<TokenAnswer>(text) ?? {} };
  }

  function take(answer: TokenAnswer): string {
    const token = answer.access_token ?? '';
    access = { token, until: now() + Math.max(60, answer.expires_in ?? 3600) * 1000 };
    return token;
  }

  async function renew(signal?: AbortSignal): Promise<string> {
    const login = kept();
    if (!login) throw new ConnectError('datadog-credentials', 'no sign-in kept');
    const { status, answer } = await exchange(
      login.tokenUrl,
      { grant_type: 'refresh_token', refresh_token: login.refresh, client_id: login.clientId, ...(login.resource ? { resource: login.resource } : {}) },
      signal,
    );
    if (status !== 200 || !answer.access_token) {
      if (status === 429 || status >= 500) throw new ConnectError('offline', `refresh ${status}`);
      // O Datadog não aceita mais o login (revogado, vencido): ele é esquecido, e a pessoa entra de novo.
      await keep(null);
      access = null;
      throw new ConnectError('datadog-credentials', `refresh ${status} ${answer.error ?? ''}`.trim());
    }
    // O login renovável pode mudar a cada renovação.
    if (answer.refresh_token && answer.refresh_token !== login.refresh) await keep({ ...login, refresh: answer.refresh_token });
    return take(answer);
  }

  return {
    async signIn({ address, step, signal }) {
      const endpoints = await discover(address, signal);
      const loop = await listenForAnswer({
        done: 'O Maestro já está ligado ao seu Datadog. Pode fechar esta aba e voltar para o app.',
        timeout: () => new ConnectError('datadog-login-failed', 'timeout'),
        path: CALLBACK,
      });
      try {
        const redirectUri = `http://localhost:${loop.port}${CALLBACK}`;
        const clientId = await register(endpoints, redirectUri, signal);
        const verifier = base64url(randomBytes(32));
        const challenge = base64url(createHash('sha256').update(verifier).digest());
        const state = base64url(randomBytes(16));
        const url = `${endpoints.authorize}?${new URLSearchParams({
          response_type: 'code',
          client_id: clientId,
          redirect_uri: redirectUri,
          state,
          code_challenge: challenge,
          code_challenge_method: 'S256',
          resource: endpoints.resource,
          ...(endpoints.scopes.length > 0 ? { scope: endpoints.scopes.join(' ') } : {}),
        }).toString()}`;
        step({ kind: 'waiting-browser', url });
        options.openUrl(url);
        const params = await loop.answer(state, signal, loginTimeoutMs);
        const code = params.get('code');
        if (!code) {
          const error = params.get('error') ?? 'access_denied';
          throw new ConnectError(aboutRedirect(`${error} ${params.get('error_description') ?? ''}`) ? 'datadog-redirect' : 'datadog-login-failed', error);
        }
        const { status, answer } = await exchange(
          endpoints.token,
          { grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: clientId, code_verifier: verifier, resource: endpoints.resource },
          signal,
        );
        if (status !== 200 || !answer.access_token || !answer.refresh_token) {
          if (status === 429 || status >= 500) throw new ConnectError('offline', `token ${status}`);
          throw new ConnectError(aboutRedirect(answer.error_description) ? 'datadog-redirect' : 'datadog-login-failed', `token ${status} ${answer.error ?? ''}`.trim());
        }
        take(answer);
        await keep({
          site: address.site,
          ...(address.subdomain ? { subdomain: address.subdomain } : {}),
          clientId,
          tokenUrl: endpoints.token,
          refresh: answer.refresh_token,
          resource: endpoints.resource,
        });
      } finally {
        loop.close();
      }
    },

    has(site) {
      const login = kept();
      return login !== null && (site === undefined || login.site === site);
    },

    token(signal) {
      if (access && access.until - RENEW_BEFORE_MS > now()) return Promise.resolve(access.token);
      renewing ??= renew(signal).finally(() => {
        renewing = null;
      });
      return renewing;
    },

    invalidate() {
      access = null;
      return kept() !== null;
    },

    async forget() {
      access = null;
      await keep(null);
    },
  };
}
