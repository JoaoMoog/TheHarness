import { defineConfig, devices } from '@playwright/test';

/**
 * Opens the finished prototype page, the one published for review, after
 * `npm run build:prototype`. Run with `npm run test:prototype`.
 */
export default defineConfig({
  testDir: './tests/prototype',
  outputDir: './test-results/prototype',
  forbidOnly: Boolean(process.env['CI']),
  reporter: [['list']],
  use: {
    trace: 'off',
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
  ],
});
