import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { forDevServer, keepFontsAsFiles } from '../../scripts/vite-csp';
import { IMAGE_SCHEME } from '../../src/main/images';

vi.mock('electron', () => ({ app: {}, net: {}, protocol: {} }));

/**
 * O que cada página do app pode carregar (a Content-Security-Policy dela),
 * escrito na própria página: os arquivos do próprio app, os prints e as
 * imagens data:. Nada que transforme texto em código (eval, WebAssembly),
 * nada de blob:, nada de nenhum outro lugar e nenhuma conexão. No servidor
 * de desenvolvimento, e só lá, a política também deixa entrar o cliente do
 * próprio Vite: a conexão dele e o worker blob: dele.
 */

const RENDERER = fileURLToPath(new URL('../../src/renderer/', import.meta.url));
const PAGES = readdirSync(RENDERER)
  .filter((name) => name.endsWith('.html'))
  .sort();
const read = (page: string): string => readFileSync(`${RENDERER}${page}`, 'utf8');

const POLICY_TAG = /<meta\b[^>]*\bhttp-equiv=["']Content-Security-Policy["'][^>]*>/gi;

/** Toda Content-Security-Policy que uma página declara. */
function policiesIn(html: string): string[] {
  return [...html.matchAll(POLICY_TAG)].map((tag) => /\bcontent="([^"]*)"/.exec(tag[0])?.[1] ?? '');
}

/** A única política que uma página declara. */
function policyOf(html: string): string {
  const [policy] = policiesIn(html);
  if (policy === undefined) throw new Error('no Content-Security-Policy');
  return policy;
}

type Directives = Record<string, string[]>;

function directivesOf(policy: string): Directives {
  const directives: Directives = {};
  for (const part of policy.split(';')) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name) directives[name.toLowerCase()] = sources;
  }
  return directives;
}

const THE_POLICY: Directives = {
  'default-src': ["'none'"],
  'script-src': ["'self'"],
  'style-src': ["'self'", "'unsafe-inline'"],
  'img-src': ["'self'", 'data:', `${IMAGE_SCHEME}:`],
  'font-src': ["'self'"],
  'connect-src': ["'none'"],
  'worker-src': ["'none'"],
  'object-src': ["'none'"],
  'base-uri': ["'none'"],
  'form-action': ["'none'"],
};

/** Onde cada origem pode aparecer. Seja qual for a política esperada, tudo continua sendo do próprio app. */
function allowedIn(directive: string, source: string, devServer: boolean): boolean {
  if (source === "'self'" || source === "'none'") return true;
  if (source === "'unsafe-inline'") return directive === 'style-src';
  if (source === 'data:' || source === `${IMAGE_SCHEME}:`) return directive === 'img-src';
  // O cliente do Vite espera o servidor de desenvolvimento num worker blob:; só lá.
  if (source === 'blob:') return devServer && directive === 'worker-src';
  return false;
}

function expectOnlyTheAppsOwn(directives: Directives, { devServer = false } = {}): void {
  const strays = Object.entries(directives).flatMap(([directive, sources]) =>
    sources.filter((source) => !allowedIn(directive, source, devServer)).map((source) => `${directive} ${source}`),
  );
  expect(strays).toEqual([]);
}

describe('a Content-Security-Policy das páginas', () => {
  it('está em cada uma das três páginas, uma vez, antes de tudo o que ela rege', () => {
    expect(PAGES).toEqual(['index.html', 'notice.html', 'overlay.html']);
    for (const page of PAGES) {
      const html = read(page);
      expect(policiesIn(html), page).toHaveLength(1);
      const at = html.search(POLICY_TAG);
      expect(at, page).toBeGreaterThan(html.indexOf('<head>'));
      expect(at, page).toBeLessThan(html.search(/<(script|link|style)\b/i));
    }
  });

  it('é a mesma em todas as páginas', () => {
    for (const page of PAGES) expect(directivesOf(policyOf(read(page))), page).toEqual(THE_POLICY);
  });

  it('nunca deixa texto virar código, nem deixa entrar nada de um blob: ou de outro lugar', () => {
    for (const page of PAGES) {
      const policy = policyOf(read(page));
      expect(policy, page).not.toMatch(/'unsafe-eval'|'wasm-unsafe-eval'|'unsafe-hashes'|blob:|\*/);
      expectOnlyTheAppsOwn(directivesOf(policy));
    }
  });
});

describe('no servidor de desenvolvimento', () => {
  it('deixa entrar o cliente do próprio Vite, e nada mais', () => {
    for (const page of PAGES) {
      const served = policiesIn(forDevServer(read(page), page));
      expect(served, page).toHaveLength(1);
      const directives = directivesOf(served[0] ?? '');
      expect(directives, page).toEqual({ ...THE_POLICY, 'connect-src': ["'self'"], 'worker-src': ['blob:'] });
      expect(served[0], page).not.toMatch(/'unsafe-eval'|'wasm-unsafe-eval'/);
      expectOnlyTheAppsOwn(directives, { devServer: true });
    }
  });

  it('muda a política e nada mais na página', () => {
    const html = read('index.html');
    const served = forDevServer(html, 'index.html');
    expect(served.replace(policyOf(served), '')).toBe(html.replace(policyOf(html), ''));
  });

  it('recusa uma página cuja política não fecha as conexões e os workers', () => {
    const html = read('index.html');
    expect(() => forDevServer(html.replace("connect-src 'none'; ", ''), 'index.html')).toThrow(/connect-src 'none'/);
    expect(() => forDevServer(html.replace("worker-src 'none'; ", ''), 'index.html')).toThrow(/worker-src 'none'/);
    expect(() => forDevServer('<!doctype html><html><head></head></html>', 'nova.html')).toThrow(/no Content-Security-Policy/);
  });
});

describe('as fontes', () => {
  it('sempre viram arquivos próprios, para que a font-src só precise dos arquivos do app', () => {
    // Os dois menores subconjuntos das páginas, abaixo dos 4 KiB que o Vite embutiria como URLs data:.
    expect(keepFontsAsFiles('/app/node_modules/@fontsource-variable/manrope/files/manrope-cyrillic-ext-wght-normal.woff2')).toBe(false);
    expect(keepFontsAsFiles('/app/node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-cyrillic-ext-wght-normal.woff2')).toBe(false);
    expect(keepFontsAsFiles('/app/fonts/Letra.TTF')).toBe(false);
    // O resto fica por conta do Vite.
    expect(keepFontsAsFiles('/app/src/renderer/src/assets/icon.png')).toBeUndefined();
  });
});
