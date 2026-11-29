import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { APP_VERSION } from './scripts/app-version';
import { contentSecurityPolicy } from './scripts/vite-csp';

const at = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

/**
 * A mesma interface que a janela do app mostra, servida para um navegador comum.
 * É contra ela que os testes de tela rodam, e é a alternativa quando a versão de
 * computador não pode ser instalada.
 */
export default defineConfig({
  root: at('./src/renderer'),
  base: './',
  resolve: {
    alias: {
      '@shared': at('./src/shared'),
      '@': at('./src/renderer/src'),
    },
  },
  define: { __APP_VERSION__: JSON.stringify(APP_VERSION) },
  plugins: [react(), tailwindcss(), contentSecurityPolicy()],
  build: {
    outDir: at('./dist-web'),
    emptyOutDir: true,
  },
  server: { port: 5183, strictPort: true },
  preview: { port: 5184, strictPort: true },
});
