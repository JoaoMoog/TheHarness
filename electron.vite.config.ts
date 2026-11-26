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
        // The app, and the local AI's own process (an Electron utility process, src/main/local-ai/worker.ts).
        input: {
          index: at('./src/main/index.ts'),
          'local-ai-worker': at('./src/main/local-ai/worker.ts'),
        },
      },
    },
  },
  preload: {
    resolve: { alias },
    build: {
      // A sandboxed preload cannot be an ES module and cannot require packages,
      // so it is emitted as one self-contained CommonJS file.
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
      // The libraries and fonts inside the interface, with their licences; the installer carries it.
      license: { fileName: 'licencas-de-terceiros.md' },
      rolldownOptions: {
        // The app itself, the see-through page that catches one click on the screen,
        // and the little notice shown in a corner right after.
        input: {
          index: at('./src/renderer/index.html'),
          overlay: at('./src/renderer/overlay.html'),
          notice: at('./src/renderer/notice.html'),
        },
      },
    },
  },
});
