import { defineConfig, devices } from '@playwright/test';

const PORT = 5184;

/**
 * Os testes de tela rodam contra o build do app para navegador, que mostra as
 * mesmas telas da janela do app no computador, com os dados de exemplo.
 */
export default defineConfig({
  testDir: './tests/ui',
  fullyParallel: true,
  forbidOnly: Boolean(process.env['CI']),
  retries: process.env['CI'] ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'off',
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    // Quem abre pela primeira vez começa na Sala Simples (0.46.0); os testes de cada bloco partem da Sala
    // Completa, como alguém que já escolheu ver tudo. O começo da primeira vez tem teste próprio (primeiro-dia.spec.ts).
    storageState: {
      cookies: [],
      origins: [
        {
          origin: `http://localhost:${PORT}`,
          localStorage: [
            { name: 'maestro-sala-do-meu-jeito', value: JSON.stringify({ mode: 'complete' }) },
            // "Uma coisa por vez" (0.79.0) mostra a Sala com uma tarefa só; os testes dos blocos partem da Sala inteira.
            // A Sala de uma coisa só tem teste próprio (uma-coisa-por-vez.spec.ts).
            { name: 'maestro-lembrar:sala-inteira', value: '1' },
            // Os enfeites (Natal em dezembro) têm teste próprio (enfeites.spec.ts); os outros partem do app sem enfeite.
            { name: 'maestro-enfeites', value: 'none' },
          ],
        },
      ],
    },
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: {
    command: 'npm run build:web && npx vite preview --config vite.web.config.ts',
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env['CI'],
    timeout: 120_000,
  },
});
