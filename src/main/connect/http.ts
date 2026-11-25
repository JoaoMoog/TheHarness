import { ConnectError } from '@shared/engine/services';

/**
 * Talking to Azure DevOps over HTTPS. The app hands it Electron's `net.fetch`,
 * which goes through the proxy and the certificates Windows knows (a bank's
 * proxy with NTLM or Kerberos, a company certificate); the tests hand it the
 * plain `fetch`, pointed at a stand-in server.
 *
 * Every failure becomes a `ConnectError` the person can be told about in
 * plain words. Responses are never logged: they can hold names and e-mails.
 */

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface HttpOptions {
  fetch: Fetch;
  /** How long one request may take. */
  timeoutMs?: number;
  /** Waits; the tests make it instant. */
  sleep?: (ms: number) => Promise<void>;
  /** Told about every request, for the diagnostics: where, the status or the error, how long. Never the body. */
  onResponse?: (info: { url: string; status?: number; error?: string; ms: number }) => void;
}

export interface Request {
  /** The value of the Authorization header. */
  auth?: string;
  signal?: AbortSignal;
  /** GET unless said. */
  method?: 'GET' | 'POST' | 'PATCH';
  /** Sent as JSON (or as `contentType`, for a JSON Patch). */
  body?: unknown;
  contentType?: string;
  /**
   * What may be asked again when Azure says "wait". A read (a GET, or a query
   * sent by POST) is asked again on 429 and 503. A change only on 429, which
   * says it was not done: after a 503, or a connection that dropped, it may
   * have been done, and doing it twice would make two cards.
   */
  repeat?: 'read' | 'change';
}

export interface JsonResponse<T> {
  data: T;
  headers: Headers;
}

const TIMEOUT_MS = 30_000;
/** "Wait a moment" is honoured this many times, for at most this long each. */
const RETRIES = 2;
const MAX_WAIT_MS = 10_000;

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** How long the server asked to wait, in milliseconds. */
function retryAfter(headers: Headers): number {
  const seconds = Number(headers.get('retry-after'));
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds * 1000, MAX_WAIT_MS) : 1000;
}

/** What the server said, short and without anything that looks like a secret, for the diagnostics. */
async function said(response: Response): Promise<string> {
  const text = await response.text().catch(() => '');
  const message = /"message"\s*:\s*"([^"]{1,300})"/.exec(text)?.[1];
  return `${response.status}${message ? ` ${message}` : ''}`;
}

export interface Http {
  json<T>(url: string, request?: Request): Promise<JsonResponse<T>>;
  /** Every page of a list Azure DevOps hands out in pieces (`x-ms-continuationtoken`). */
  all<T>(url: string, request?: Request): Promise<T[]>;
  /** The headers of an unauthenticated request, whatever its status. Never follows a redirect. */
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
          },
          ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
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
    // A token Azure DevOps does not accept comes back as its sign-in page, with "203".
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
      // A list that never ends would be a fault on the other side; this is far more than any organization has.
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
