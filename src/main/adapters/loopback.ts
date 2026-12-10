import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * O endereço de uso único neste computador (http://localhost, qualquer porta)
 * para onde o login da Microsoft volta com um código. Usado pelo calendário do
 * Microsoft 365, pelo login do Azure DevOps e pelo login da AWS.
 */

export interface LoopbackWords {
  /** O que a aba do navegador diz quando o login terminou. */
  done: string;
  /** O erro de quando a pessoa não termina o login a tempo. */
  timeout: () => Error;
  /** O caminho para onde o login volta; "/" quando não diz (a Microsoft). O da AWS é "/oauth/callback". */
  path?: string;
}

/** A página que o navegador mostra quando o login volta para o app. */
function pageOf(done: boolean, doneText: string): string {
  const [title, text] = done ? ['Pronto', doneText] : ['O login não terminou', 'Volte para o mharness para ver o que aconteceu.'];
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>mharness</title></head><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;color:#0B1B33"><h1 style="font-size:1.5rem">${title}</h1><p>${text}</p></body></html>`;
}

/** Um endereço de uso único neste computador para o login voltar. Os dois loopbacks: "localhost" pode ser qualquer um deles. */
export async function listenForAnswer(words: LoopbackWords): Promise<{ port: number; answer(state: string, signal: AbortSignal, timeoutMs: number): Promise<URLSearchParams>; close(): void }> {
  const servers: Server[] = [];
  let deliver: ((params: URLSearchParams) => void) | null = null;
  let expected = '';

  const handle = (request: IncomingMessage, response: ServerResponse): void => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const params = url.searchParams;
    if (url.pathname !== (words.path ?? '/') || !params.get('state')) {
      response.writeHead(404, { Connection: 'close' }).end();
      return;
    }
    if (params.get('state') !== expected) {
      response.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' }).end(pageOf(false, words.done));
      return;
    }
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' }).end(pageOf(params.has('code'), words.done));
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
        const timer = setTimeout(() => reject(words.timeout()), timeoutMs);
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
