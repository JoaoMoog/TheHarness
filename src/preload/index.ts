import { contextBridge, ipcRenderer } from 'electron';
import { CHANNELS, ROLE_ARGUMENT } from '@shared/desktop';
import type { CaptureTestResult, DesktopBridge, OverlayBridge, Pictured } from '@shared/desktop';

/**
 * The only door between a window and the computer. It stays small on purpose,
 * and each kind of window gets only what it needs: the main window can ask for
 * a capture; the click-catching layer can only report a click.
 */

const role = process.argv.find((argument) => argument.startsWith(ROLE_ARGUMENT))?.slice(ROLE_ARGUMENT.length) ?? 'main';

if (role === 'overlay') {
  const overlay: OverlayBridge = {
    pick: (point) => ipcRenderer.send(CHANNELS.overlayPick, { x: Number(point.x), y: Number(point.y) }),
    cancel: () => ipcRenderer.send(CHANNELS.overlayCancel),
  };
  contextBridge.exposeInMainWorld('overlay', overlay);
} else {
  const desktop: DesktopBridge = {
    isDesktop: true,
    platform: process.platform,
    data: {
      load: () => ipcRenderer.invoke(CHANNELS.dataLoad),
      call: (method, args) => ipcRenderer.invoke(CHANNELS.dataCall, method, args),
      onChanged(listener) {
        const handler = (_event: unknown, picture: Pictured): void => listener(picture);
        ipcRenderer.on(CHANNELS.dataChanged, handler);
        return () => ipcRenderer.removeListener(CHANNELS.dataChanged, handler);
      },
    },
    capture: {
      status: () => ipcRenderer.invoke(CHANNELS.captureStatus),
      start: () => ipcRenderer.invoke(CHANNELS.captureStart),
      openFolder: () => ipcRenderer.invoke(CHANNELS.captureOpenFolder),
      onResult(listener) {
        const handler = (_event: unknown, result: CaptureTestResult | null): void => listener(result);
        ipcRenderer.on(CHANNELS.captureResult, handler);
        return () => ipcRenderer.removeListener(CHANNELS.captureResult, handler);
      },
    },
  };
  contextBridge.exposeInMainWorld('desktop', desktop);
}
