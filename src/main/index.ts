import { join } from 'node:path';
import { app, BrowserWindow, nativeTheme, shell } from 'electron';

/** `--smoke` opens the window hidden, checks that the interface rendered, and exits. */
const isSmokeRun = process.argv.includes('--smoke');

/** The app's identity on Windows; the same value as `appId` in electron-builder.yml. */
const APP_ID = 'dev.harness.desktop';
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

  void app.whenReady().then(() => {
    const window = createMainWindow();
    if (isSmokeRun) void runSmokeCheck(window);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
