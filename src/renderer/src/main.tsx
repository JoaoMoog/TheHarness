import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import '@fontsource-variable/manrope';
import './styles/app.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { HarnessApi } from '@shared/api';
import { createEngine } from '@shared/engine/engine';
import { createMemoryStore } from '@shared/engine/memory';
import { createSampleApi } from '@shared/sample/api';
import { App } from './App';
import { createDesktopApi } from './lib/desktopApi';

/**
 * Quem responde às telas:
 *
 * - no app de computador, o motor que fica junto do arquivo de dados, pela
 *   ponte: os pedidos, as pendências e as tarefas da própria pessoa;
 * - com "?dados=locais" no endereço, o motor do app de verdade, guardando as
 *   coisas só enquanto a página está aberta. É assim que as telas do app de
 *   verdade são experimentadas, e testadas, sem o app de computador;
 * - senão, os dados de exemplo do protótipo.
 */
async function provider(): Promise<HarnessApi> {
  if (window.desktop) return createDesktopApi(window.desktop.data);
  const wanted = new URLSearchParams(window.location.search).get('dados');
  if (wanted === 'locais') return createEngine({ store: createMemoryStore() });
  return createSampleApi();
}

void provider().then((api) => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App api={api} />
    </StrictMode>,
  );
});
