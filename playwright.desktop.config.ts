import { defineConfig } from '@playwright/test';

/**
 * Tests that open the real desktop app (Electron), one at a time. They cover
 * what the browser tests cannot: the windows the app opens on top of the
 * screen, the print, and what is written to disk. Run with `npm run test:desktop`.
 */
export default defineConfig({
  testDir: './tests/desktop',
  workers: 1,
  fullyParallel: false,
  timeout: 45_000,
  reporter: [['list']],
  use: { trace: 'off' },
});
