import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ipcMain, session, systemPreferences } from 'electron';
import type { WebContents } from 'electron';
import { CHANNELS } from '@shared/desktop';
import type { MicAccess } from '@shared/desktop';

/**
 * What the app's pages may ask the computer for. Only the microphone, only
 * for sound, only in the main window (the Conversa and the voice's tests),
 * and writing to the clipboard (the "Copiar" buttons). Everything else is
 * refused: camera, screen, location, notifications, devices.
 *
 * Chromium's own speech recognition would send the sound to Google: it is
 * blocked at the door, even though the app never uses it.
 */

/** True for the app's own pages: the built files, or the local server while developing. */
export function isOwnPage(url: string): boolean {
  if (!url) return false;
  const dev = process.env['ELECTRON_RENDERER_URL'];
  if (dev && url.startsWith(dev)) return true;
  const pages = pathToFileURL(join(import.meta.dirname, '../renderer')).href;
  return url.startsWith(`${pages}/`);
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

/** What Windows says about the microphone, for the main window only: it tells "blocked" apart from "busy". */
export function answerMicAccess(isMainWindow: (contents: WebContents | null) => boolean): void {
  ipcMain.handle(CHANNELS.micAccess, (event): MicAccess => {
    if (!isMainWindow(event.sender)) return 'unknown';
    if (process.platform !== 'win32' && process.platform !== 'darwin') return 'unknown';
    return systemPreferences.getMediaAccessStatus('microphone');
  });
}
