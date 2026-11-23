import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';

export interface Launched {
  app: ElectronApplication;
  /** The app's main window. */
  window: Page;
  /** Where this run keeps its data: a fresh folder, never a person's own. */
  dataDir: string;
}

/**
 * Opens the built desktop app. `reader` picks how the stand-in screen reader
 * behaves (see tests/fixtures/fake-reader.mjs); `null` runs with no reader at
 * all, as on a computer where it is missing; `'real'` leaves the app to find
 * the reader built for Windows, as an installed app does.
 */
export async function launchApp(reader: string | null = 'ok', kept?: { dataDir: string }): Promise<Launched> {
  // A fresh folder each time, unless the test is about what stays from one start to the next.
  const dataDir = kept?.dataDir ?? (await mkdtemp(join(tmpdir(), 'harness-test-')));
  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    HARNESS_TEST: '1',
    HARNESS_DATA_DIR: dataDir,
    FAKE_READER_MONITOR: '1280x800',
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
    // Chromium's own sandbox cannot start as root or on most CI machines.
    args: ['.', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    env,
  });
  const window = await app.firstWindow();
  await window.waitForSelector('h1');
  return { app, window, dataDir };
}

/** Width and height written in a PNG file's header. */
export function pngSize(png: Buffer): { width: number; height: number } {
  if (png.subarray(1, 4).toString('latin1') !== 'PNG') throw new Error('not a PNG file');
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}
