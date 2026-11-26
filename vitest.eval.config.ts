import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/** "Prova do Cérebro" (tests/eval): the local AI's real models, only when MODELOS_DIR points to them. */
export default defineConfig({
  resolve: {
    alias: { '@shared': fileURLToPath(new URL('./src/shared', import.meta.url)) },
  },
  test: {
    include: ['tests/eval/**/*.test.ts'],
    environment: 'node',
    // One model at a time: the computer's memory and cores go to it.
    fileParallelism: false,
  },
});
