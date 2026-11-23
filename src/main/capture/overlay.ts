import { join } from 'node:path';
import { BrowserWindow, ipcMain, screen } from 'electron';
import type { Display } from 'electron';
import { CHANNELS, ROLE_ARGUMENT } from '@shared/desktop';

/**
 * The click-catching layer: for a moment every display is covered by a
 * see-through window, so the next click, on whatever is underneath, comes to
 * the app instead of the other program.
 */

/** Someone who started picking and walked away should not find the screen still covered. */
const GIVE_UP_MS = 30_000;

export interface PickedPoint {
  display: Display;
  /** Where the click landed inside that display, in the units windows use. */
  inDisplay: { x: number; y: number };
}

const rendererDevUrl = process.env['ELECTRON_RENDERER_URL'];

function createLayer(display: Display): BrowserWindow {
  const layer = new BrowserWindow({
    ...display.bounds,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    thickFrame: false,
    roundedCorners: false,
    type: 'toolbar',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      additionalArguments: [`${ROLE_ARGUMENT}overlay`],
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  layer.setAlwaysOnTop(true, 'screen-saver');
  // The cover is never part of a print, even if it is still leaving the screen when one is taken,
  // and whoever is watching a shared screen does not see it either.
  layer.setContentProtection(true);
  layer.once('ready-to-show', () => {
    layer.show();
    // Said twice on purpose: a window created on a display with another zoom can come out the wrong size.
    layer.setBounds(display.bounds);
  });
  if (rendererDevUrl) void layer.loadURL(`${rendererDevUrl}/overlay.html`);
  else void layer.loadFile(join(import.meta.dirname, '../renderer/overlay.html'));
  return layer;
}

/** Takes the cover away, as if the person had pressed Esc. */
let giveUp: (() => void) | null = null;

/** Gives up on the pick under way, if there is one. Says whether there was. */
export function cancelPick(): boolean {
  if (!giveUp) return false;
  giveUp();
  return true;
}

/** Covers the screen and waits for one click. `null` when the person gave up. */
export function pickPoint(): Promise<PickedPoint | null> {
  return new Promise((resolve) => {
    const layers = new Map<number, Display>();
    for (const display of screen.getAllDisplays()) layers.set(createLayer(display).webContents.id, display);

    const finish = (picked: PickedPoint | null): void => {
      giveUp = null;
      clearTimeout(timer);
      ipcMain.removeListener(CHANNELS.overlayPick, onPick);
      ipcMain.removeListener(CHANNELS.overlayCancel, onCancel);
      for (const window of BrowserWindow.getAllWindows()) {
        if (layers.has(window.webContents.id) && !window.isDestroyed()) window.destroy();
      }
      resolve(picked);
    };

    const onPick = (event: Electron.IpcMainEvent, point: { x: number; y: number }): void => {
      // Only the layers themselves may say where the click was.
      const display = layers.get(event.sender.id);
      if (!display) return;
      finish({ display, inDisplay: { x: Number(point.x) || 0, y: Number(point.y) || 0 } });
    };
    const onCancel = (event: Electron.IpcMainEvent): void => {
      if (layers.has(event.sender.id)) finish(null);
    };

    ipcMain.on(CHANNELS.overlayPick, onPick);
    ipcMain.on(CHANNELS.overlayCancel, onCancel);
    const timer = setTimeout(() => finish(null), GIVE_UP_MS);
    giveUp = () => finish(null);
  });
}
