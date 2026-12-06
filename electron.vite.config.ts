import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import { APP_VERSION } from './scripts/app-version';
import { contentSecurityPolicy } from './scripts/vite-csp';

const at = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

const alias = {
  '@shared': at('./src/shared'),
  '@': at('./src/renderer/src'),
};

export default defineConfig({
  main: {
    resolve: { alias },
    build: {
      rolldownOptions: {
        // O app e os processos à parte dele (utility processes do Electron): o da IA local, o da voz e o da leitura.
        input: {
          index: at('./src/main/index.ts'),
          'local-ai-worker': at('./src/main/workers/local-ai/worker.ts'),
          'voice-worker': at('./src/main/workers/voice/worker.ts'),
          'reading-worker': at('./src/main/workers/reading/worker.ts'),
        },
      },
    },
  },
  preload: {
    resolve: { alias },
    build: {
      // Uma ponte em sandbox não pode ser um módulo ES nem dar require em pacotes,
      // então ela sai como um único arquivo CommonJS, completo em si mesmo.
      externalizeDeps: false,
      rolldownOptions: {
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    resolve: { alias },
    define: { __APP_VERSION__: JSON.stringify(APP_VERSION) },
    plugins: [react(), tailwindcss(), contentSecurityPolicy()],
    build: {
      // As bibliotecas e fontes que vão na interface, com as licenças; o instalador leva esse arquivo.
      license: { fileName: 'licencas-de-terceiros.md' },
      rolldownOptions: {
        // O próprio app, a página transparente que pega um clique na tela
        // e o pequeno aviso que aparece num canto logo depois.
        input: {
          index: at('./src/renderer/index.html'),
          notice: at('./src/renderer/notice.html'),
        },
      },
    },
  },
});
