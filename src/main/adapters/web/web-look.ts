import type { WebLookService } from '@shared/application/ports';
import { redactSecrets } from '@shared/kernel/redact';

/**
 * A esteira abre a dev para conferir a tarefa (18/12): um GET simples, sem
 * login, sem cookies, sem mandar nada. Só lê o que a página devolve, até um
 * tamanho pequeno, e tira as marcas do HTML para a IA ler o texto.
 */

const MAX_BYTES = 300_000;
const MAX_TEXT = 6_000;
const TIMEOUT_MS = 15_000;

export function createWebLook(options: { fetch: typeof fetch; timeoutMs?: number }): WebLookService {
  return {
    async look({ url, signal }) {
      if (!/^https?:\/\//i.test(url)) throw new Error('Endereço inválido.');
      const started = Date.now();
      const timeout = AbortSignal.timeout(options.timeoutMs ?? TIMEOUT_MS);
      const both = signal ? AbortSignal.any([signal, timeout]) : timeout;
      try {
        const response = await options.fetch(url, { method: 'GET', redirect: 'follow', signal: both, headers: { accept: 'text/html,application/json;q=0.9,*/*;q=0.5' } });
        const body = await readSome(response);
        const html = /<html|<body|<div/i.test(body);
        const title = html ? (/<title[^>]*>([^<]{0,200})<\/title>/i.exec(body)?.[1]?.trim() ?? undefined) : undefined;
        const text = redactSecrets(html ? textOf(body) : body).slice(0, MAX_TEXT);
        return { status: response.status, ms: Date.now() - started, ...(title ? { title } : {}), text };
      } catch (error) {
        if (signal?.aborted) throw error;
        return { status: 0, ms: Date.now() - started, text: '' };
      }
    },
  };
}

async function readSome(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    chunks.push(value);
    size += value.byteLength;
  }
  await reader.cancel().catch(() => undefined);
  return new TextDecoder().decode(Buffer.concat(chunks).subarray(0, MAX_BYTES));
}

/** O texto que a pessoa vê numa página: sem scripts, estilos e marcas. */
export function textOf(html: string): string {
  return html
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}
