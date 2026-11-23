import '@fontsource-variable/inter';
import '@fontsource-variable/overpass';
import '@fontsource-variable/overpass-mono';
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
 * Who answers the screens:
 *
 * - in the desktop app, the engine that lives next to the data file, over
 *   the bridge: the person's own requests, follow-ups and tasks;
 * - with "?dados=locais" in the address, the real app's engine, keeping
 *   things only while the page is open. It is how the screens of the real app
 *   are tried, and tested, without a desktop;
 * - otherwise, the made-up data of the prototype.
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
