import { defineConfig, devices } from '@playwright/test';

const PORT = 5186;

/**
 * Comparar os prints antes de juntar: um print de cada tela, nos dois temas e
 * no celular, guardado em tests/prints/ ao lado do teste. Uma mudança que
 * altera uma tela que não devia (bloco sumido, texto cortado, tela quebrada)
 * aparece aqui com a diferença marcada em vermelho no relatório.
 *
 * Os prints dependem das letras do sistema: cada computador (Windows, Linux)
 * guarda os seus, com o nome do sistema no fim do arquivo.
 *   npm run test:prints          compara com os guardados
 *   npm run test:prints:update   guarda os de agora (depois de conferir a mudança)
 */
export default defineConfig({
  testDir: './tests/prints',
  fullyParallel: true,
  retries: 0,
  reporter: [['list'], ['html', { outputFolder: 'prints-report', open: 'never' }]],
  snapshotPathTemplate: '{testDir}/{testFileName}-snapshots/{arg}-{projectName}-{platform}{ext}',
  expect: {
    toHaveScreenshot: {
      // Um caractere a mais já passa disto; no mesmo computador, o print sai idêntico.
      maxDiffPixels: 20,
      animations: 'disabled',
      caret: 'hide',
    },
  },
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'off',
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
  },
  projects: [
    { name: 'notebook', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'celular', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 } },
  ],
  webServer: {
    command: `npm run build:web && npx vite preview --config vite.web.config.ts --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
