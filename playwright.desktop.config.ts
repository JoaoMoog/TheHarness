import { defineConfig } from '@playwright/test';

/**
 * Tests that open the real desktop app (Electron), one at a time. They cover
 * what the browser tests cannot: the windows the app opens on top of the
 * screen, the print, and what is written to disk. Run with `npm run test:desktop`.
 */
export default defineConfig({
  testDir: './tests/desktop',
  // A folder of its own: Playwright empties its output folder when it starts, and
  // test-results/ also holds what the Windows reader tests leave for the workflow to keep.
  outputDir: './test-results/desktop',
  workers: 1,
  fullyParallel: false,
  // As the screen tests do: once more on the GitHub machines, with a fresh app. On their Windows
  // machines the app's window sometimes stops drawing for a while, and a test that clicks then waits
  // for good; a real fault fails twice, and the log says what the window showed.
  retries: process.env['CI'] ? 1 : 0,
  timeout: 45_000,
  reporter: [['list']],
  use: { trace: 'off' },
});
