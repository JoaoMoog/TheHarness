import { mkdtemp, readFile, readdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron, test } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { UNEXPECTED_ERROR_MARK } from '../../src/shared/desktop';
import type { PersistedState } from '../../src/shared/engine/persisted';

export interface Launched {
  app: ElectronApplication;
  /** The app's main window. */
  window: Page;
  /** Where this run keeps its data: a fresh folder, never a person's own. */
  dataDir: string;
  /** Everything the app has written on its terminal so far. */
  said: () => string;
  /** What a page's Content-Security-Policy refused so far, in any of the app's windows, with the page's address. */
  refused: () => string[];
}

/**
 * How a window says its page's Content-Security-Policy refused something:
 * Chromium's "… violates the following Content Security Policy directive …",
 * and Electron's own warning about a policy that would let text run as code.
 */
const REFUSED_BY_THE_POLICY = /Content[ -]Security[ -]Policy/i;

/**
 * Opens the built desktop app. `reader` picks how the stand-in screen reader
 * behaves (see tests/fixtures/fake-reader.mjs); `null` runs with no reader at
 * all, as on a computer where it is missing; `'real'` leaves the app to find
 * the reader built for Windows, as an installed app does.
 */
export async function launchApp(
  reader: string | null = 'ok',
  options: { dataDir?: string; env?: Record<string, string> } = {},
): Promise<Launched> {
  // A fresh folder each time, unless the test is about what stays from one start to the next.
  const dataDir = options.dataDir ?? (await mkdtemp(join(tmpdir(), 'harness-test-')));
  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    HARNESS_TEST: '1',
    HARNESS_DATA_DIR: dataDir,
    FAKE_READER_MONITOR: '1280x800',
    ...options.env,
  };
  delete env['HARNESS_READER'];
  if (reader === null) {
    // An empty list: no reader, even where one has been built.
    env['HARNESS_READER'] = '[]';
  } else if (reader !== 'real') {
    env['HARNESS_READER'] = JSON.stringify([process.execPath, 'tests/fixtures/fake-reader.mjs']);
    env['FAKE_READER'] = reader;
  }

  const app = await electron.launch({
    args: [
      '.',
      // Chromium's own sandbox cannot start as root or on most CI machines.
      ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
      // A window Windows thinks is covered stops drawing, and then nothing on it can be clicked or
      // seen to change: on the GitHub machines that happens at random. Playwright turns this off for
      // the browsers it starts; for the app, the test does.
      '--disable-features=CalculateNativeWinOcclusion',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
      '--disable-background-timer-throttling',
    ],
    env,
  });
  // What the app writes on its terminal is kept: it is where an error nobody expected shows up.
  const written: string[] = [];
  const keep = (chunk: Buffer): void => void written.push(chunk.toString('utf8'));
  app.process().stdout?.on('data', keep);
  app.process().stderr?.on('data', keep);
  // An app that ends by itself in the middle of a test says how it ended.
  app.process().once('exit', (code, signal) => void written.push(`\n[the app ended: code ${code}, signal ${signal}]\n`));

  // Every window is watched for what its page's policy refuses: the main one, the cover and the corner notice.
  // Chromium says on the console what it kept out: a file, a style, a connection, a worker. Code it would not
  // make from text (eval) it tells only its own tools; tests/desktop/csp.spec.ts checks that one.
  // The main window may have loaded before the watch began; a test about its first load opens it again.
  const refused: string[] = [];
  const watched = new WeakSet<Page>();
  const watch = (page: Page): void => {
    if (watched.has(page)) return;
    watched.add(page);
    page.on('console', (message) => {
      if (REFUSED_BY_THE_POLICY.test(message.text())) refused.push(`${page.url()}\n${message.text()}`);
    });
  };
  app.on('window', watch);
  for (const page of app.windows()) watch(page);

  const window = await app.firstWindow();
  watch(window);
  await window.waitForSelector('h1');
  return { app, window, dataDir, said: () => written.join(''), refused: () => [...refused] };
}

/** How long the app is given to leave when asked, before it is stopped. */
const LEAVE_MS = 10_000;

/**
 * Closes the app at the end of a test, and fails the test when the app did
 * something no test should let pass: it would not leave when asked, it wrote
 * down an error nobody expected (`unexpectedErrors: 'part of the test'` is for
 * the tests that cause one on purpose), or a page's Content-Security-Policy
 * refused something (`refusedByThePolicy: 'part of the test'` is for the test
 * that asks for what the policy forbids).
 */
export async function closeApp(
  launched: Launched | null,
  {
    unexpectedErrors = 'fail',
    refusedByThePolicy = 'fail',
  }: { unexpectedErrors?: 'fail' | 'part of the test'; refusedByThePolicy?: 'fail' | 'part of the test' } = {},
): Promise<void> {
  if (!launched) return;
  // A test that failed is easier to understand with what the window showed when it did.
  const info = test.info();
  const failed = info.status !== info.expectedStatus;
  const shown = failed ? await launched.window.evaluate(() => `${location.hash}\n${document.body.innerText.slice(0, 1500)}`).catch(() => '') : '';
  let timer: NodeJS.Timeout | undefined;
  const left = await Promise.race([
    launched.app.close().then(
      () => true,
      () => true,
    ),
    new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), LEAVE_MS);
    }),
  ]);
  clearTimeout(timer);
  if (!left) launched.app.process().kill('SIGKILL');

  const said = launched.said();
  const tail = said.slice(-4000);
  // A test that failed for another reason is easier to understand with what the app said.
  if (failed && tail.trim()) console.log(`what the app wrote on its terminal:\n${tail}`);
  if (shown.trim()) console.log(`what the window showed:\n${shown}`);
  if (!left) throw new Error(`the app did not leave within ${LEAVE_MS} ms of being asked to, and was stopped\n${tail}`);
  if (unexpectedErrors === 'fail' && said.includes(UNEXPECTED_ERROR_MARK)) {
    throw new Error(`the app wrote down an error nobody expected\n${said.slice(said.indexOf(UNEXPECTED_ERROR_MARK)).slice(0, 4000)}`);
  }
  const refused = launched.refused();
  if (refusedByThePolicy === 'fail' && refused.length > 0) {
    throw new Error(`a page's Content-Security-Policy refused something\n${refused.join('\n\n').slice(0, 4000)}`);
  }
}

/** How long a read of the data file is tried again. Less than a poll waits, so that what went wrong is what the test says. */
const KEPT_PATIENCE_MS = 3000;

/**
 * What the app has kept in its data file. The app answers first and writes a
 * moment later, and each write puts a newer file in the place of the old one:
 * a read that lands in between is tried again instead of failing the test.
 */
export async function keptState(dataDir: string): Promise<PersistedState> {
  const file = join(dataDir, 'dados', 'state.json');
  const giveUpAt = Date.now() + KEPT_PATIENCE_MS;
  for (;;) {
    try {
      return JSON.parse(await readFile(file, 'utf8')) as PersistedState;
    } catch (error) {
      if (Date.now() >= giveUpAt) throw error;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
}

const SOUND_FILE = /\.(wav|webm|ogg|opus|pcm|mp3|m4a|weba)$/i;

/** Sound files written since `since`, anywhere under `folder`: there should never be any. */
export async function soundFilesIn(folder: string, since: number): Promise<string[]> {
  const found: string[] = [];
  const entries = await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (!entry.isFile() || !SOUND_FILE.test(entry.name)) continue;
    const path = join(entry.parentPath, entry.name);
    const info = await stat(path).catch(() => null);
    if (info && info.mtimeMs >= since) found.push(path);
  }
  return found;
}

/** Width and height written in a PNG file's header. */
export function pngSize(png: Buffer): { width: number; height: number } {
  if (png.subarray(1, 4).toString('latin1') !== 'PNG') throw new Error('not a PNG file');
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

/** The red, green and blue of some points of a picture. The app's own window does the looking. */
export async function coloursOf(window: Page, png: Buffer, points: Array<{ x: number; y: number }>): Promise<number[][]> {
  return window.evaluate(
    async ({ source, at }) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      return at.map(({ x, y }) => Array.from(context.getImageData(x, y, 1, 1).data.slice(0, 3)));
    },
    { source: `data:image/png;base64,${png.toString('base64')}`, at: points },
  );
}
