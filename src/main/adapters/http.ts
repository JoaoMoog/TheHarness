import { ConnectError } from '@shared/application/ports';

/**
 * A conversa com o Azure DevOps por HTTPS. O app entrega aqui o `net.fetch` do
 * Electron, que passa pelo proxy e pelos certificados que o Windows conhece (o
 * proxy de um banco com NTLM ou Kerberos, um certificado da empresa); os testes
 * entregam o `fetch` comum, apontado para um servidor de mentira.
 *
 * Toda falha vira um `ConnectError` que dá para contar à pessoa em palavras
 * simples. As respostas nunca vão para o log: podem ter nomes e e-mails.
 */

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface HttpOptions {
  fetch: Fetch;
  /** Quanto tempo um pedido pode levar. */
  timeoutMs?: number;
  /** Espera; os testes a tornam instantânea. */
  sleep?: (ms: number) => Promise<void>;
  /** Fica sabendo de cada pedido, para o diagnóstico: para onde, o status ou o erro, quanto tempo. Nunca o corpo. */
  onResponse?: (info: { url: string; status?: number; error?: string; ms: number }) => void;
}

export interface Request {
  /** O valor do cabeçalho Authorization. */
  auth?: string;
  signal?: AbortSignal;
  /** GET, se nada for dito. */
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  /** Enviado como JSON (ou como `contentType`, para um JSON Patch); bytes vão como estão (um anexo). */
  body?: unknown;
  contentType?: string;
  /** Cabeçalhos a mais (o If-Match de uma página da wiki, por exemplo). */
  headers?: Record<string, string>;
  /**
   * O que pode ser pedido de novo quando o Azure diz "espere". Uma leitura (um
   * GET, ou uma consulta enviada por POST) é pedida de novo com 429 e 503. Uma
   * mudança, só com 429, que diz que ela não foi feita: depois de um 503, ou de
   * uma conexão que caiu, ela pode ter sido feita, e fazer duas vezes criaria
   * dois cards.
   */
  repeat?: 'read' | 'change';
}

export interface JsonResponse<T> {
  data: T;
  headers: Headers;
}

const TIMEOUT_MS = 30_000;
/** O "espere um pouco" é respeitado este tanto de vezes, por no máximo este tempo cada uma. */
const RETRIES = 2;
const MAX_WAIT_MS = 10_000;

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Quanto tempo o servidor pediu para esperar, em milissegundos. */
function retryAfter(headers: Headers): number {
  const seconds = Number(headers.get('retry-after'));
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds * 1000, MAX_WAIT_MS) : 1000;
}

/** O que o servidor disse, curto e sem nada que pareça um segredo, para o diagnóstico. */
async function said(response: Response): Promise<string> {
  const text = await response.text().catch(() => '');
  const message = /"message"\s*:\s*"([^"]{1,300})"/.exec(text)?.[1];
  return `${response.status}${message ? ` ${message}` : ''}`;
}

export interface Http {
  json<T>(url: string, request?: Request): Promise<JsonResponse<T>>;
  /** Todas as páginas de uma lista que o Azure DevOps entrega em pedaços (`x-ms-continuationtoken`). */
  all<T>(url: string, request?: Request): Promise<T[]>;
  /** Os cabeçalhos de um pedido sem autenticação, qualquer que seja o status. Nunca segue um redirecionamento. */
  peek(url: string, signal?: AbortSignal): Promise<Headers | null>;
}

export function createHttp({ fetch, timeoutMs = TIMEOUT_MS, sleep = wait, onResponse }: HttpOptions): Http {
  async function send(url: string, request: Request = {}): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      const signals = [AbortSignal.timeout(timeoutMs), ...(request.signal ? [request.signal] : [])];
      const started = Date.now();
      let response: Response;
      const method = request.method ?? 'GET';
      try {
        response = await fetch(url, {
          method,
          headers: {
            Accept: 'application/json',
            ...(request.auth ? { Authorization: request.auth } : {}),
            ...(request.body === undefined ? {} : { 'Content-Type': request.contentType ?? 'application/json' }),
            ...(request.headers ?? {}),
          },
          ...(request.body === undefined ? {} : { body: request.body instanceof Uint8Array ? request.body : JSON.stringify(request.body) }),
          signal: AbortSignal.any(signals),
        });
      } catch (error) {
        onResponse?.({ url, error: String((error as Error)?.message ?? error), ms: Date.now() - started });
        if (request.signal?.aborted) throw error;
        throw new ConnectError('offline', (error as Error)?.message);
      }
      onResponse?.({ url, status: response.status, ms: Date.now() - started });
      const read = (request.repeat ?? (method === 'GET' ? 'read' : 'change')) === 'read';
      if ((response.status === 429 || (response.status === 503 && read)) && attempt < RETRIES) {
        await response.body?.cancel().catch(() => undefined);
        await sleep(retryAfter(response.headers));
        continue;
      }
      return response;
    }
  }

  async function json<T>(url: string, request: Request = {}): Promise<JsonResponse<T>> {
    const response = await send(url, request);
    // Apagar algo responde "feito" sem corpo nenhum.
    if (response.status === 204) return { data: undefined as T, headers: response.headers };
    // Um token que o Azure DevOps não aceita volta como a página de login dele, com "203".
    const type = response.headers.get('content-type') ?? '';
    if (response.status === 203 || (response.ok && !type.includes('json'))) throw new ConnectError('token-invalid', `${response.status} ${type}`);
    if (response.status === 401) throw new ConnectError('token-invalid', await said(response));
    if (response.status === 403) throw new ConnectError('no-access', await said(response));
    if (response.status === 404) throw new ConnectError('no-access', await said(response));
    if (response.status >= 500 || response.status === 429) throw new ConnectError('offline', await said(response));
    if (!response.ok) throw new ConnectError('unexpected', await said(response));
    try {
      return { data: (await response.json()) as T, headers: response.headers };
    } catch (error) {
      throw new ConnectError('unexpected', `not JSON: ${(error as Error).message}`);
    }
  }

  return {
    json,

    async all<T>(url: string, request: Request = {}): Promise<T[]> {
      const items: T[] = [];
      let next: string | null = null;
      // Uma lista que nunca acaba seria defeito do outro lado; isto é muito mais do que qualquer organização tem.
      for (let count = 0; count < 50; count++) {
        const pageUrl: string = next ? `${url}${url.includes('?') ? '&' : '?'}continuationToken=${encodeURIComponent(next)}` : url;
        const page: JsonResponse<{ value?: T[] }> = await json<{ value?: T[] }>(pageUrl, request);
        const { data, headers } = page;
        items.push(...(data.value ?? []));
        next = headers.get('x-ms-continuationtoken');
        if (!next) break;
      }
      return items;
    },

    async peek(url, signal) {
      const started = Date.now();
      try {
        const response = await fetch(url, {
          headers: { Accept: 'application/json' },
          redirect: 'manual',
          signal: AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]),
        });
        onResponse?.({ url, status: response.status, ms: Date.now() - started });
        await response.body?.cancel().catch(() => undefined);
        return response.headers;
      } catch (error) {
        onResponse?.({ url, error: String((error as Error)?.message ?? error), ms: Date.now() - started });
        return null;
      }
    },
  };
}
