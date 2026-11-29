import { defineConfig } from '@playwright/test';

/**
 * Testes que abrem o app de verdade (Electron), um de cada vez. Eles cobrem o
 * que os testes no navegador não conseguem: as janelas que o app abre por cima
 * da tela, o print e o que é gravado no disco. Rode com `npm run test:desktop`.
 */
export default defineConfig({
  testDir: './tests/desktop',
  // Uma pasta só para eles: o Playwright esvazia a pasta de saída ao começar, e test-results/
  // também tem o que os testes do leitor no Windows deixam para o workflow guardar.
  outputDir: './test-results/desktop',
  workers: 1,
  fullyParallel: false,
  // Como nos testes de tela: mais uma vez nas máquinas do GitHub, com o app aberto do zero. Nas máquinas
  // Windows deles, a janela do app às vezes para de desenhar por um tempo, e um teste que clica fica
  // esperando para sempre; um defeito de verdade falha duas vezes, e o log diz o que a janela mostrava.
  retries: process.env['CI'] ? 1 : 0,
  timeout: 45_000,
  reporter: [['list']],
  use: { trace: 'off' },
});
