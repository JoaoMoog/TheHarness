import type { Plugin } from 'vite';

/**
 * Cada página do app diz o que pode carregar: uma Content-Security-Policy
 * escrita na própria página (src/renderer/*.html), aplicada como está escrita
 * no app gerado e conferida por tests/unit/csp.test.ts. Este plugin faz o build
 * e o servidor de desenvolvimento caberem nessa política:
 *
 * - As fontes sempre viram arquivos separados. Senão, o Vite embutiria um
 *   arquivo com menos de 4 KiB como uma URL data: (dois dos subconjuntos das
 *   fontes são desse tamanho), e a política só aceita fontes dos arquivos do
 *   próprio app.
 * - Durante o desenvolvimento, as páginas vêm do servidor de desenvolvimento, e
 *   o cliente do Vite nelas precisa de duas coisas que o app gerado nunca
 *   recebe: conectar-se ao servidor de desenvolvimento (a recarga automática, e
 *   o ping que espera ele voltar depois que ele cai) e um worker feito de uma
 *   URL blob:, onde esse ping roda. Por isso, só no servidor de desenvolvimento,
 *   `connect-src` vira 'self' (lá, o servidor de desenvolvimento) e `worker-src`
 *   vira blob:. Nada mais muda.
 *
 * O resto do servidor de desenvolvimento já cabe. O electron-vite serve as
 * páginas como elas são; o Vite põe o cliente dele e o preâmbulo de recarga
 * automática do React (um script inline) logo depois de <head>, antes da
 * política, que só vale para o que vem depois dela; e todos os outros arquivos
 * vêm do servidor de desenvolvimento: 'self'.
 */

/** O que a política da página diz, e o que o servidor de desenvolvimento faz com isso. */
const DEV_SERVER: ReadonlyArray<readonly [written: string, developing: string]> = [
  ["connect-src 'none'", "connect-src 'self'"],
  ["worker-src 'none'", 'worker-src blob:'],
];

const POLICY_TAG = /<meta\b[^>]*\bhttp-equiv=["']Content-Security-Policy["'][^>]*>/i;

/** Uma página como o servidor de desenvolvimento a serve: a mesma política, aberta ao cliente do próprio Vite. */
export function forDevServer(html: string, page = 'The page'): string {
  const tag = POLICY_TAG.exec(html)?.[0];
  if (!tag) throw new Error(`${page} has no Content-Security-Policy (see scripts/vite-csp.ts).`);
  let served = tag;
  for (const [written, developing] of DEV_SERVER) {
    if (!served.includes(written)) {
      throw new Error(`${page}: its Content-Security-Policy should say "${written}" (see scripts/vite-csp.ts).`);
    }
    served = served.replace(written, () => developing);
  }
  return html.replace(tag, () => served);
}

const FONT = /\.(woff2?|ttf|otf)$/i;

/** Para `build.assetsInlineLimit`: uma fonte nunca é embutida; o resto fica com o Vite, pelo tamanho. */
export function keepFontsAsFiles(file: string): false | undefined {
  return FONT.test(file) ? false : undefined;
}

export function contentSecurityPolicy(): Plugin {
  return {
    name: 'harness:content-security-policy',
    config: () => ({ build: { assetsInlineLimit: keepFontsAsFiles } }),
    // Só no servidor de desenvolvimento: as páginas geradas mantêm a política exatamente como escrita.
    transformIndexHtml: (html, { server, filename }) => (server ? forDevServer(html, filename) : undefined),
  };
}
