import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, ipcMain, session, systemPreferences } from 'electron';
import type { WebContents } from 'electron';
import { CHANNELS } from '@shared/contracts/desktop';
import type { MicAccess } from '@shared/contracts/desktop';

/**
 * O que as páginas do app podem pedir ao computador. Só o microfone, só para
 * som, só na janela principal (a Conversa e os testes da voz), e escrever na
 * área de transferência (os botões "Copiar"). Todo o resto é recusado: câmera,
 * tela, localização, notificações, dispositivos.
 *
 * O reconhecimento de fala do próprio Chromium mandaria o som para o Google:
 * ele é barrado na porta, mesmo que o app nunca o use.
 */

/** Verdadeiro para as páginas do próprio app: os arquivos gerados, ou o servidor local no desenvolvimento. */
export function isOwnPage(url: string): boolean {
  if (!url) return false;
  const dev = process.env['ELECTRON_RENDERER_URL'];
  if (dev && url.startsWith(dev)) return true;
  const pages = pathToFileURL(join(import.meta.dirname, '../renderer')).href;
  return url.startsWith(`${pages}/`);
}

/**
 * Toda janela do app, a de agora e as que vierem: nenhuma abre outra janela,
 * nenhuma navega para fora das páginas do app e nenhuma embute um <webview>.
 * A janela principal ainda define as regras dela (os links para fora abrem no
 * navegador); esta é a rede de segurança para o aviso do canto e o que vier.
 */
export function guardWindows(): void {
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (event) => event.preventDefault());
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', (event, url) => {
      if (!isOwnPage(url)) event.preventDefault();
    });
  });
}

export function guardPermissions(isMainWindow: (contents: WebContents | null) => boolean): void {
  const own = session.defaultSession;
  own.setPermissionRequestHandler((contents, permission, callback, details) => {
    const url = details.requestingUrl || contents?.getURL() || '';
    if (!isOwnPage(url)) return callback(false);
    if (permission === 'media') {
      const types = 'mediaTypes' in details ? (details.mediaTypes ?? []) : [];
      return callback(isMainWindow(contents) && types.length > 0 && types.every((type) => type === 'audio'));
    }
    callback(permission === 'clipboard-sanitized-write');
  });
  own.setPermissionCheckHandler((contents, permission, origin, details) => {
    if (!isOwnPage(details.requestingUrl ?? origin)) return false;
    if (permission === 'media') return details.mediaType !== 'video' && isMainWindow(contents);
    return permission === 'clipboard-sanitized-write';
  });
  own.setDevicePermissionHandler(() => false);
  own.webRequest.onBeforeRequest({ urls: ['*://*.google.com/speech-api/*', '*://speech.googleapis.com/*'] }, (_details, callback) => callback({ cancel: true }));
}

/** O que o Windows diz sobre o microfone, só para a janela principal: separa "bloqueado" de "ocupado". */
export function answerMicAccess(isMainWindow: (contents: WebContents | null) => boolean): void {
  ipcMain.handle(CHANNELS.micAccess, (event): MicAccess => {
    if (!isMainWindow(event.sender)) return 'unknown';
    if (process.platform !== 'win32' && process.platform !== 'darwin') return 'unknown';
    return systemPreferences.getMediaAccessStatus('microphone');
  });
}
