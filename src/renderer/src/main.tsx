import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './styles/app.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { MaestroApi } from '@shared/contracts/api';
import { createEngine } from '@shared/application/engine';
import { createMemoryStore } from '@shared/application/memory-store';
import { createSampleApi } from '@shared/adapters/sample/api';
import { App } from './App';
import { createDesktopApi } from './lib/desktopApi';
import { applyStoredDensity } from './lib/density';
import { restoreLastPlace } from './lib/restore';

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
async function provider(): Promise<MaestroApi> {
  if (window.desktop) return createDesktopApi(window.desktop.data);
  const wanted = new URLSearchParams(window.location.search).get('dados');
  if (wanted === 'locais') return createEngine({ store: createMemoryStore() });
  return createSampleApi({ appVersion: __APP_VERSION__, scenario: new URLSearchParams(window.location.search).get('cenario') });
}

// Antes do primeiro desenho: o tamanho escolhido e, ao abrir o app, a tela onde a pessoa estava.
applyStoredDensity();
restoreLastPlace();

void provider().then((api) => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App api={api} />
    </StrictMode>,
  );
});
