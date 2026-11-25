import { join } from 'node:path';
import { BrowserWindow, ipcMain, screen } from 'electron';
import type { Display } from 'electron';
import { CHANNELS, ROLE_ARGUMENT } from '@shared/desktop';
import type { OverlayMark, OverlayState } from '@shared/desktop';
import { loadPage } from '../pages';

/**
 * The click-catching layer: every display is covered by a see-through window,
 * so clicks on whatever is underneath come to the app instead of the other
 * program. It waits for one click (the capture test), or lets the person mark
 * several messages and say when they are done.
 */

/**
 * Someone who started picking and walked away should not find the screen
 * still covered. Every click starts the wait again. Tests make it short.
 */
const IDLE_MS = (process.env['HARNESS_TEST'] === '1' && Number(process.env['HARNESS_PICK_IDLE_MS'])) || 30_000;
/** Time for a hidden cover to really leave the screen before a picture is taken. */
export const SETTLE_MS = 60;

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export interface PickedPoint {
  display: Display;
  /** Where the click landed inside that display, in the units windows use. */
  inDisplay: { x: number; y: number };
}

/** What the person did on the cover. */
export interface CoverEvents {
  click(point: PickedPoint): void;
  /** Enter, or "Pronto". */
  done(): void;
  /** Esc, or a right click. */
  cancel(): void;
  /** The shortcut was pressed again while the cover was up. */
  stop(): void;
  /** Nothing happened for a while. */
  idle(): void;
}

export interface Cover {
  /** The marks to draw, each on its own display. */
  setMarks(marks: ReadonlyArray<OverlayMark & { displayId: number }>): void;
  /**
   * Lets clicks, and the screen reader, through the cover while `work` runs.
   * The cover stays on the screen, with the keyboard, and out of any print.
   */
  seeThrough<T>(work: () => Promise<T>): Promise<T>;
  /** Takes the cover off the screen while `work` runs, and puts it back with the keyboard. */
  hideFor<T>(work: () => Promise<T>): Promise<T>;
  close(): void;
}

interface Layer {
  window: BrowserWindow;
  display: Display;
}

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
  // The cover is never part of a print, even while it is on the screen (Windows 10 2004 and later),
  // and whoever is watching a shared screen does not see it either.
  layer.setContentProtection(true);
  layer.once('ready-to-show', () => {
    layer.show();
    // Said twice on purpose: a window created on a display with another zoom can come out the wrong size.
    layer.setBounds(display.bounds);
  });
  loadPage(layer, 'overlay.html');
  return layer;
}

/** The pick under way, if there is one. */
let current: { stop(): void; cancel(): void } | null = null;

/** Ends the pick under way as the shortcut pressed again does. Says whether there was one. */
export function stopPick(): boolean {
  if (!current) return false;
  current.stop();
  return true;
}

/** Gives up on the pick under way, as Esc does: nothing is kept. */
export function cancelPick(): void {
  current?.cancel();
}

/** Covers every display. The events say what the person does until `close`. */
export function coverScreens(many: boolean, events: CoverEvents): Cover {
  const layers = new Map<number, Layer>();
  for (const display of screen.getAllDisplays()) {
    const window = createLayer(display);
    layers.set(window.webContents.id, { window, display });
  }
  let marks: Array<OverlayMark & { displayId: number }> = [];
  let closed = false;

  const stateFor = (layer: Layer): OverlayState => ({
    many,
    marks: marks.filter((mark) => mark.displayId === layer.display.id).map(({ displayId: _display, ...mark }) => mark),
    count: marks.filter((mark) => !mark.reading).length,
  });
  const send = (layer: Layer): void => {
    if (!layer.window.isDestroyed()) layer.window.webContents.send(CHANNELS.overlayState, stateFor(layer));
  };
  for (const layer of layers.values()) layer.window.webContents.on('did-finish-load', () => send(layer));
  const each = (work: (window: BrowserWindow) => void): void => {
    for (const { window } of layers.values()) if (!window.isDestroyed()) work(window);
  };

  let timer = setTimeout(() => events.idle(), IDLE_MS);
  const waitAgain = (): void => {
    clearTimeout(timer);
    timer = setTimeout(() => events.idle(), IDLE_MS);
  };

  // Only the layers themselves may say where the click was.
  const onPick = (event: Electron.IpcMainEvent, point: { x: number; y: number }): void => {
    const layer = layers.get(event.sender.id);
    if (!layer || closed) return;
    waitAgain();
    events.click({ display: layer.display, inDisplay: { x: Number(point?.x) || 0, y: Number(point?.y) || 0 } });
  };
  const onDone = (event: Electron.IpcMainEvent): void => {
    if (layers.has(event.sender.id) && !closed) events.done();
  };
  const onCancel = (event: Electron.IpcMainEvent): void => {
    if (layers.has(event.sender.id) && !closed) events.cancel();
  };
  ipcMain.on(CHANNELS.overlayPick, onPick);
  ipcMain.on(CHANNELS.overlayDone, onDone);
  ipcMain.on(CHANNELS.overlayCancel, onCancel);

  /** The keyboard goes back to the layer the mouse is on, so Enter and Esc keep working. */
  const takeKeyboard = (): void => {
    const under = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const layer = [...layers.values()].find((candidate) => candidate.display.id === under.id);
    if (layer && !layer.window.isDestroyed()) layer.window.focus();
  };

  const cover: Cover = {
    setMarks(next) {
      marks = [...next];
      for (const layer of layers.values()) send(layer);
    },
    async seeThrough(work) {
      each((window) => window.setIgnoreMouseEvents(true));
      try {
        return await work();
      } finally {
        if (!closed) each((window) => window.setIgnoreMouseEvents(false));
      }
    },
    async hideFor(work) {
      each((window) => window.hide());
      try {
        await delay(SETTLE_MS);
        return await work();
      } finally {
        if (!closed) {
          each((window) => window.showInactive());
          takeKeyboard();
        }
      }
    },
    close() {
      if (closed) return;
      closed = true;
      if (current === owner) current = null;
      clearTimeout(timer);
      ipcMain.removeListener(CHANNELS.overlayPick, onPick);
      ipcMain.removeListener(CHANNELS.overlayDone, onDone);
      ipcMain.removeListener(CHANNELS.overlayCancel, onCancel);
      each((window) => window.destroy());
    },
  };
  const owner = { stop: () => events.stop(), cancel: () => events.cancel() };
  current = owner;
  return cover;
}

/** Covers the screen and waits for one click. `null` when the person gave up. */
export function pickPoint(): Promise<PickedPoint | null> {
  return new Promise((resolve) => {
    const finish = (picked: PickedPoint | null): void => {
      cover.close();
      resolve(picked);
    };
    const cover = coverScreens(false, {
      click: (point) => finish(point),
      done: () => undefined,
      cancel: () => finish(null),
      stop: () => finish(null),
      idle: () => finish(null),
    });
  });
}
