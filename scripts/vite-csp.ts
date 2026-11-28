import type { Plugin } from 'vite';

/**
 * Each page of the app says what it may load: a Content-Security-Policy
 * written in the page itself (src/renderer/*.html), enforced as written in
 * the built app, and checked by tests/unit/csp.test.ts. This plugin makes the
 * build and the dev server fit that policy:
 *
 * - The fonts always become files of their own. Vite would otherwise inline
 *   a file under 4 KiB as a data: URL (two of the fonts' subsets are that
 *   small), and the policy takes fonts only from the app's own files.
 * - While developing, the pages come from the dev server, and Vite's client
 *   in them needs two things the built app never gets: to connect to the dev
 *   server (hot reload, and the ping that waits for it to come back after it
 *   went away), and a worker made from a blob: URL, which that ping runs in.
 *   So, on the dev server only, `connect-src` becomes 'self' (there, the dev
 *   server) and `worker-src` becomes blob:. Nothing else changes.
 *
 * The rest of the dev server already fits. electron-vite serves the pages as
 * they are; Vite puts its client and React's hot-reload preamble (an inline
 * script) right after <head>, before the policy, which governs only what
 * comes after it; and every other file comes from the dev server: 'self'.
 */

/** What the page's policy says, and what the dev server makes of it. */
const DEV_SERVER: ReadonlyArray<readonly [written: string, developing: string]> = [
  ["connect-src 'none'", "connect-src 'self'"],
  ["worker-src 'none'", 'worker-src blob:'],
];

const POLICY_TAG = /<meta\b[^>]*\bhttp-equiv=["']Content-Security-Policy["'][^>]*>/i;

/** A page as the dev server serves it: the same policy, opened to Vite's own client. */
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

/** For `build.assetsInlineLimit`: a font is never inlined; anything else is left to Vite, by size. */
export function keepFontsAsFiles(file: string): false | undefined {
  return FONT.test(file) ? false : undefined;
}

export function contentSecurityPolicy(): Plugin {
  return {
    name: 'harness:content-security-policy',
    config: () => ({ build: { assetsInlineLimit: keepFontsAsFiles } }),
    // Only on the dev server: the built pages keep the policy exactly as written.
    transformIndexHtml: (html, { server, filename }) => (server ? forDevServer(html, filename) : undefined),
  };
}
