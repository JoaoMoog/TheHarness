import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/** "Prova do Cérebro" (tests/eval): os modelos de verdade da IA local, só quando MODELOS_DIR aponta para eles. */
export default defineConfig({
  resolve: {
    alias: { '@shared': fileURLToPath(new URL('./src/shared', import.meta.url)) },
  },
  test: {
    include: ['tests/eval/**/*.test.ts'],
    environment: 'node',
    // Um modelo por vez: a memória e os núcleos do computador ficam para ele.
    fileParallelism: false,
  },
});
