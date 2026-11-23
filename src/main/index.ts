import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { app, BrowserWindow, ipcMain, nativeTheme, shell } from 'electron';
import { CHANNELS } from '@shared/desktop';
import type { CaptureStatus, CaptureTestResult } from '@shared/desktop';
import { cancelPicking, pickOnce, readerState, stopReader, warmUpReader } from './capture/pick';
import { dataKept, openData, wireData } from './data';
import { configureDataLocation, diagnosticsDir } from './paths';
import { keepShortcutsAlive, registerShortcut, releaseShortcuts } from './shortcuts';

/** `--smoke` opens the window hidden, checks that the interface rendered, and exits. */
const isSmokeRun = process.argv.includes('--smoke');

/** Under test the app keeps to itself: no system-wide shortcuts, nothing registered with the system. */
const isTestRun = process.env['HARNESS_TEST'] === '1';

/** The app's identity on Windows; the same value as `appId` in electron-builder.yml. */
const APP_ID = 'dev.harness.desktop';

/** Until settings are kept on disk, the shortcut for picking a message is this one. */
const PICK_SHORTCUT = 'Ctrl + Alt + P';
const SMOKE_TIMEOUT_MS = 20_000;

const rendererDevUrl = process.env['ELECTRON_RENDERER_URL'];

function createMainWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 400,
    minHeight: 560,
    show: false,
    title: 'Harness',
    autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0E1117' : '#F5F6F8',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });

  window.once('ready-to-show', () => {
    if (!isSmokeRun) window.show();
  });

  // The window shows this app and nothing else: links to the outside open in
  // the browser, and in-window navigation away from the app is refused.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    const current = new URL(window.webContents.getURL());
    const target = new URL(url);
    if (target.origin !== current.origin || target.pathname !== current.pathname) {
      event.preventDefault();
    }
  });

  if (rendererDevUrl) void window.loadURL(rendererDevUrl);
  else void window.loadFile(join(import.meta.dirname, '../renderer/index.html'));

  return window;
}

async function runSmokeCheck(window: BrowserWindow): Promise<void> {
  const timeout = setTimeout(() => {
    console.error('smoke: the interface did not finish loading in time');
    app.exit(1);
  }, SMOKE_TIMEOUT_MS);

  window.webContents.once('did-fail-load', (_event, code, description) => {
    console.error(`smoke: load failed (${code}) ${description}`);
    app.exit(1);
  });

  await new Promise<void>((resolve) => window.webContents.once('did-finish-load', () => resolve()));

  // React mounts right after load; poll briefly instead of guessing a delay.
  const probe = `new Promise((resolve) => {
    const started = Date.now();
    const check = () => {
      const heading = document.querySelector('h1');
      const nav = document.querySelector('nav');
      if (heading && nav) {
        resolve({ ok: true, heading: heading.textContent, desktop: Boolean(window.desktop?.isDesktop) });
      } else if (Date.now() - started > 10000) {
        resolve({ ok: false, heading: null, desktop: Boolean(window.desktop?.isDesktop) });
      } else {
        setTimeout(check, 100);
      }
    };
    check();
  })`;
  const result = (await window.webContents.executeJavaScript(probe)) as {
    ok: boolean;
    heading: string | null;
    desktop: boolean;
  };

  clearTimeout(timeout);
  console.log(`smoke: ${JSON.stringify(result)}`);
  app.exit(result.ok && result.desktop ? 0 : 1);
}

/* ------------------------------------------------- picking from the screen */

let pickShortcutRegistered = false;
let lastCaptureFolder: string | null = null;

/**
 * Runs one pick and tells the main window what came out of it. The window
 * steps aside first, so what the person wants to click is not behind it.
 */
async function runPick(window: BrowserWindow): Promise<void> {
  // The shortcut pressed a second time, with the screen already covered, takes the cover away.
  if (cancelPicking()) return;
  const wasInFront = window.isVisible() && !window.isMinimized();
  if (wasInFront) window.hide();
  let result: CaptureTestResult | null = null;
  try {
    result = await pickOnce();
  } catch (error) {
    console.error('capture failed', error);
  }
  if (window.isDestroyed()) return;
  if (result) lastCaptureFolder = result.folder;
  // A pick the person gave up on leaves things as they were.
  if (result || wasInFront) {
    if (window.isMinimized()) window.restore();
    window.show();
    if (result) window.focus();
  }
  window.webContents.send(CHANNELS.captureResult, result);
}

function wireCapture(window: BrowserWindow): void {
  // Only the main window may ask; the click-catching layers have their own, narrower channel.
  const fromMainWindow = (event: Electron.IpcMainInvokeEvent): boolean =>
    !window.isDestroyed() && event.sender.id === window.webContents.id;

  ipcMain.handle(CHANNELS.captureStatus, async (event): Promise<CaptureStatus | null> =>
    fromMainWindow(event)
      ? { reader: await readerState(), shortcut: { keys: PICK_SHORTCUT, registered: pickShortcutRegistered } }
      : null,
  );
  ipcMain.handle(CHANNELS.captureStart, (event) => {
    if (fromMainWindow(event)) void runPick(window);
  });
  ipcMain.handle(CHANNELS.captureOpenFolder, async (event) => {
    if (!fromMainWindow(event)) return;
    const folder = lastCaptureFolder ?? diagnosticsDir();
    await mkdir(folder, { recursive: true });
    await shell.openPath(folder);
  });

  if (!isSmokeRun && !isTestRun) {
    pickShortcutRegistered = registerShortcut(PICK_SHORTCUT, () => void runPick(window));
    keepShortcutsAlive();
  }
  if (!isSmokeRun) warmUpReader();
}

configureDataLocation();
app.setAppUserModelId(APP_ID);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [window] = BrowserWindow.getAllWindows();
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });

  void app.whenReady().then(async () => {
    // The data is read before anything is shown, so the first screen is already the person's own.
    await openData();
    const window = createMainWindow();
    wireData(window);
    wireCapture(window);
    if (isSmokeRun) void runSmokeCheck(window);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  // Nothing typed in the last instant is lost: the app leaves only when it is on the disk.
  let kept = false;
  app.on('before-quit', (event) => {
    if (kept) return;
    event.preventDefault();
    void dataKept().finally(() => {
      kept = true;
      app.quit();
    });
  });

  app.on('will-quit', () => {
    releaseShortcuts();
    stopReader();
  });
}
