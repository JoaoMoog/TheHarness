import { join } from 'node:path';
import type { BrowserWindow } from 'electron';

/** Set while developing: the pages come from a local server that reloads them as they change. */
const rendererDevUrl = process.env['ELECTRON_RENDERER_URL'];

/**
 * Puts one of the app's own pages into a window.
 *
 * A window closed while its page was still loading is not an error: the cover
 * of the screen goes away the moment the person changes their mind, loaded or
 * not. Anything else that keeps a page from loading is said on the terminal.
 */
export function loadPage(window: BrowserWindow, page: 'index.html' | 'overlay.html' | 'notice.html'): void {
  const loading = rendererDevUrl
    ? window.loadURL(page === 'index.html' ? rendererDevUrl : `${rendererDevUrl}/${page}`)
    : window.loadFile(join(import.meta.dirname, '../renderer', page));
  loading.catch((error: unknown) => {
    if (!window.isDestroyed()) console.error(`could not load ${page}`, error);
  });
}
