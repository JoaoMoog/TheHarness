import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Os testes que precisam de uma área de trabalho do Windows e do leitor de tela
 * já gerado. Ficam separados do `npm test` para que esse rode em qualquer lugar e
 * continue rápido. Rode com `npm run test:reader` depois de `npm run build:reader`.
 */
export default defineConfig({
  resolve: {
    alias: { '@shared': fileURLToPath(new URL('./src/shared', import.meta.url)) },
  },
  test: {
    include: ['tests/win/**/*.test.ts'],
    environment: 'node',
    testTimeout: 120_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
