import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { APP_VERSION } from './scripts/app-version';
import { contentSecurityPolicy } from './scripts/vite-csp';

const at = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

/**
 * The same interface the desktop window shows, served to a plain browser.
 * It is what the interface tests run against, and the fallback when the
 * desktop shell cannot be installed.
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
