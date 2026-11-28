import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { forDevServer, keepFontsAsFiles } from '../../scripts/vite-csp';
import { IMAGE_SCHEME } from '../../src/main/images';

vi.mock('electron', () => ({ app: {}, net: {}, protocol: {} }));

/**
 * What each page of the app may load (its Content-Security-Policy), written
 * in the page itself: the app's own files, its prints and data: images.
 * Nothing that turns text into code (eval, WebAssembly), no blob:, nothing
 * from anywhere else, and no connections. On the dev server, and only there,
 * the policy also lets in Vite's own client: its connection and its blob:
 * worker.
 */

const RENDERER = fileURLToPath(new URL('../../src/renderer/', import.meta.url));
const PAGES = readdirSync(RENDERER)
  .filter((name) => name.endsWith('.html'))
  .sort();
const read = (page: string): string => readFileSync(`${RENDERER}${page}`, 'utf8');

const POLICY_TAG = /<meta\b[^>]*\bhttp-equiv=["']Content-Security-Policy["'][^>]*>/gi;

/** Every Content-Security-Policy a page declares. */
function policiesIn(html: string): string[] {
  return [...html.matchAll(POLICY_TAG)].map((tag) => /\bcontent="([^"]*)"/.exec(tag[0])?.[1] ?? '');
}

/** The one policy a page declares. */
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

/** Where each source may appear. Whatever the expected policy says, everything stays the app's own. */
function allowedIn(directive: string, source: string, devServer: boolean): boolean {
  if (source === "'self'" || source === "'none'") return true;
  if (source === "'unsafe-inline'") return directive === 'style-src';
  if (source === 'data:' || source === `${IMAGE_SCHEME}:`) return directive === 'img-src';
  // Vite's client waits for the dev server from a blob: worker; only there.
  if (source === 'blob:') return devServer && directive === 'worker-src';
  return false;
}

function expectOnlyTheAppsOwn(directives: Directives, { devServer = false } = {}): void {
  const strays = Object.entries(directives).flatMap(([directive, sources]) =>
    sources.filter((source) => !allowedIn(directive, source, devServer)).map((source) => `${directive} ${source}`),
  );
  expect(strays).toEqual([]);
}

describe('the pages’ Content-Security-Policy', () => {
  it('is in each of the three pages, once, before anything it governs', () => {
    expect(PAGES).toEqual(['index.html', 'notice.html', 'overlay.html']);
    for (const page of PAGES) {
      const html = read(page);
      expect(policiesIn(html), page).toHaveLength(1);
      const at = html.search(POLICY_TAG);
      expect(at, page).toBeGreaterThan(html.indexOf('<head>'));
      expect(at, page).toBeLessThan(html.search(/<(script|link|style)\b/i));
    }
  });

  it('is the same on every page', () => {
    for (const page of PAGES) expect(directivesOf(policyOf(read(page))), page).toEqual(THE_POLICY);
  });

  it('never lets text become code, nor anything in from a blob: or from another place', () => {
    for (const page of PAGES) {
      const policy = policyOf(read(page));
      expect(policy, page).not.toMatch(/'unsafe-eval'|'wasm-unsafe-eval'|'unsafe-hashes'|blob:|\*/);
      expectOnlyTheAppsOwn(directivesOf(policy));
    }
  });
});

describe('on the dev server', () => {
  it('lets in Vite’s own client, and nothing else', () => {
    for (const page of PAGES) {
      const served = policiesIn(forDevServer(read(page), page));
      expect(served, page).toHaveLength(1);
      const directives = directivesOf(served[0] ?? '');
      expect(directives, page).toEqual({ ...THE_POLICY, 'connect-src': ["'self'"], 'worker-src': ['blob:'] });
      expect(served[0], page).not.toMatch(/'unsafe-eval'|'wasm-unsafe-eval'/);
      expectOnlyTheAppsOwn(directives, { devServer: true });
    }
  });

  it('changes the policy and nothing else in the page', () => {
    const html = read('index.html');
    const served = forDevServer(html, 'index.html');
    expect(served.replace(policyOf(served), '')).toBe(html.replace(policyOf(html), ''));
  });

  it('refuses a page whose policy does not shut the connections and the workers', () => {
    const html = read('index.html');
    expect(() => forDevServer(html.replace("connect-src 'none'; ", ''), 'index.html')).toThrow(/connect-src 'none'/);
    expect(() => forDevServer(html.replace("worker-src 'none'; ", ''), 'index.html')).toThrow(/worker-src 'none'/);
    expect(() => forDevServer('<!doctype html><html><head></head></html>', 'nova.html')).toThrow(/no Content-Security-Policy/);
  });
});

describe('the fonts', () => {
  it('always become files of their own, so font-src needs only the app’s files', () => {
    // The two smallest subsets the pages load, under the 4 KiB Vite would otherwise inline as data: URLs.
    expect(keepFontsAsFiles('/app/node_modules/@fontsource-variable/manrope/files/manrope-cyrillic-ext-wght-normal.woff2')).toBe(false);
    expect(keepFontsAsFiles('/app/node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-cyrillic-ext-wght-normal.woff2')).toBe(false);
    expect(keepFontsAsFiles('/app/fonts/Letra.TTF')).toBe(false);
    // Anything else is left to Vite.
    expect(keepFontsAsFiles('/app/src/renderer/src/assets/icon.png')).toBeUndefined();
  });
});
