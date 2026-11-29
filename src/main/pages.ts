import { join } from 'node:path';
import type { BrowserWindow } from 'electron';

/** Definido durante o desenvolvimento: as páginas vêm de um servidor local que as recarrega quando mudam. */
const rendererDevUrl = process.env['ELECTRON_RENDERER_URL'];

/**
 * Coloca uma das páginas do próprio app numa janela.
 *
 * Uma janela fechada enquanto a página ainda carregava não é um erro: a camada
 * sobre a tela some no instante em que a pessoa muda de ideia, carregada ou
 * não. Qualquer outra coisa que impeça a página de carregar é dita no terminal.
 */
export function loadPage(window: BrowserWindow, page: 'index.html' | 'overlay.html' | 'notice.html'): void {
  const loading = rendererDevUrl
    ? window.loadURL(page === 'index.html' ? rendererDevUrl : `${rendererDevUrl}/${page}`)
    : window.loadFile(join(import.meta.dirname, '../renderer', page));
  loading.catch((error: unknown) => {
    if (!window.isDestroyed()) console.error(`could not load ${page}`, error);
  });
}
