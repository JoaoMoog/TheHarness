import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { closeApp, launchApp } from './app';
import type { Launched } from './app';

/**
 * Each page of the app says what it may load: its Content-Security-Policy,
 * written in src/renderer/*.html. In the built app, the main screens open with
 * nothing refused, and the smallest pieces of the fonts load as the files they
 * are. What the policy forbids is refused: code made from text (eval, new
 * Function), WebAssembly, and a worker from a blob: URL. Every other test of
 * the app also fails on anything a page's policy refuses (see app.ts).
 */

const SCREENS = [
  { hash: 'visao-geral', title: 'Visão geral' },
  { hash: 'tarefas', title: 'Tarefas' },
  { hash: 'caixa-de-entrada', title: 'Caixa de entrada' },
  { hash: 'cerebro', title: 'Cérebro' },
  { hash: 'conexoes', title: 'Conexões' },
  { hash: 'ajustes', title: 'Ajustes' },
] as const;

let launched: Launched | null = null;

/** A data folder with the Copilot connected (a pretend AI answers), so every main screen is there, the Cérebro too. */
async function withEveryMainScreen(): Promise<string> {
  const dataDir = await mkdtemp(join(tmpdir(), 'harness-test-'));
  await mkdir(join(dataDir, 'dados'), { recursive: true });
  const now = new Date().toISOString();
  await writeFile(
    join(dataDir, 'dados', 'state.json'),
    JSON.stringify({
      version: 5,
      tasks: [],
      inbox: [],
      pending: [],
      systems: [],
      repositories: [],
      settings: {},
      variables: {},
      brainStats: {},
      azureProjects: [],
      connections: [{ id: 'copilot', connected: true, account: 'voce-empresa', method: 'github', detail: 'Plano Business', checkedAt: now }],
      aiUsage: { month: now.slice(0, 7), used: 0 },
    }),
  );
  return dataDir;
}

test.afterEach(async () => {
  const closing = launched;
  launched = null;
  // This test asks for what the policy forbids on purpose, and checks what was refused itself.
  await closeApp(closing, { refusedByThePolicy: 'part of the test' });
});

test('the main screens open with nothing refused, and eval, WebAssembly and blob: workers are refused', async () => {
  launched = await launchApp('ok', { dataDir: await withEveryMainScreen(), env: { HARNESS_FAKE_AI: '1' } });
  const { window } = launched;
  // Some refusals (eval, WebAssembly) Chromium tells only its own tools: from its next load on, the window
  // also says each one on its console, where the watch over the windows hears it.
  await window.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      console.error(`Content Security Policy refused ${event.effectiveDirective}: ${event.blockedURI || 'inline'}`);
    });
  });
  // The window loaded before the watch began: it loads again, watched from its first line.
  await window.reload();
  await window.waitForSelector('h1');

  for (const screen of SCREENS) {
    await window.evaluate((hash) => {
      location.hash = hash;
    }, `#${screen.hash}`);
    await expect(window.getByRole('heading', { level: 1, name: screen.title })).toBeVisible();
  }
  expect(launched.refused()).toEqual([]);

  // The fonts' two smallest pieces (Cyrillic extended), which the build used to inline as data: URLs.
  const fonts = await window.evaluate(async () => {
    const load = async (family: string): Promise<number> => (await document.fonts.load(`16px "${family}"`, '\uA640')).length;
    return { manrope: await load('Manrope Variable'), mono: await load('JetBrains Mono Variable') };
  });
  expect(fonts).toEqual({ manrope: 1, mono: 1 });
  expect(launched.refused()).toEqual([]);

  // What the test runs in the page itself, the browser's own tools let through (eval included): so the
  // tries happen a moment later, from the page's own event loop, as the page's code would run.
  const tried = await window.evaluate(
    () =>
      new Promise<Record<string, string>>((resolve) => {
        const attempt = (code: () => unknown): string => {
          try {
            code();
            return 'ran';
          } catch (error) {
            return (error as Error).name;
          }
        };
        const later = async (): Promise<Record<string, string>> => {
          // The smallest WebAssembly module there is: its magic number and its version.
          const wasm = await WebAssembly.compile(new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00])).then(
            () => 'ran',
            (error: Error) => error.name,
          );
          // A worker that speaks as soon as it runs; a refused one fails to load instead.
          const worker = await new Promise<string>((settle) => {
            const started = new Worker(URL.createObjectURL(new Blob(['postMessage("ran");'], { type: 'text/javascript' })));
            started.onmessage = () => settle('ran');
            started.onerror = () => settle('refused');
          });
          return { eval: attempt(() => (0, eval)('1')), function: attempt(() => new Function('return 1')()), wasm, worker };
        };
        setTimeout(() => void later().then(resolve), 0);
      }),
  );
  expect(tried).toEqual({ eval: 'EvalError', function: 'EvalError', wasm: 'CompileError', worker: 'refused' });

  // And the watch over the windows hears each of those refusals; eval's, the last one tried, comes last.
  await expect.poll(() => launched?.refused().join('\n') ?? '').toMatch(/refused script-src: eval\b/);
  const refused = launched.refused().join('\n');
  expect(refused).toMatch(/refused script-src: wasm-eval\b/);
  expect(refused).toMatch(/refused worker-src: blob\b/);
});
