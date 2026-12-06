import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { APP_VERSION } from './scripts/app-version';

const at = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

/**
 * Gera a interface como um script e uma folha de estilos para a página do
 * protótipo, a que dá para compartilhar. O React vai junto no script (o React 19
 * não tem mais o build para CDN); scripts/assemble-prototype.mjs transforma os
 * dois arquivos na página final.
 */
export default defineConfig({
  root: at('./src/renderer'),
  publicDir: false,
  resolve: {
    alias: {
      '@shared': at('./src/shared'),
      '@': at('./src/renderer/src'),
    },
  },
  define: { 'process.env.NODE_ENV': JSON.stringify('production'), __APP_VERSION__: JSON.stringify(APP_VERSION) },
  plugins: [react(), tailwindcss()],
  build: {
    outDir: at('./dist-prototype'),
    emptyOutDir: true,
    cssCodeSplit: false,
    lib: {
      entry: at('./src/renderer/src/prototype/entry.tsx'),
      formats: ['iife'],
      name: 'HarnessPrototype',
      fileName: () => 'prototype.js',
      cssFileName: 'prototype',
    },
  },
});
