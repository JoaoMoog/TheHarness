import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { app, BrowserWindow, ipcMain, nativeTheme, safeStorage, shell } from 'electron';
import type { Snapshot } from '@shared/api';
import { combinePieces, inReadingOrder } from '@shared/capture/combine';
import { CHANNELS } from '@shared/desktop';
import type { AppCommand, CaptureStatus } from '@shared/desktop';
import type { Meeting } from '@shared/domain';
import { whereFiled } from '@shared/rules/request';
import type { FiledAt } from '@shared/rules/request';
import { tasksCheckedOut } from '@shared/rules/branches';
import { freeMinutes } from '@shared/rules/calendar';
import { t } from '@shared/textos';
import { followMeetings, keepMeetingsFresh, whenAtTheComputer } from './calendar';
import { keepCardsFresh } from './cards';
import { closeNotice, followAutomatic, quietNotices, showAlready, showFocus, showNotice } from './capture/notice';
import { cancelPicking, pickMessages, pickOnce, readerState, stopPicking, stopReader, warmUpReader } from './capture/pick';
import type { Picked } from './capture/pick';
import { data, dataKept, openData, sayProblem, wireData } from './data';
import { createServices, stopServices } from './connect';
import { keepGoingAfterErrors } from './errors';
import { keepImage, registerImageScheme, serveImages, sweepImages } from './images';
import { loadPage } from './pages';
import { tendWhenIdle } from './brain';
import { checkLocalAi } from './local-ai/smoke';
import { voiceAddonPath, voiceResource } from './voice/addon';
import { checkVoice } from './voice/smoke';
import { answerMicAccess, guardPermissions } from './permissions';
import { followBranches } from './branches';
import { configureDataLocation, diagnosticsDir } from './paths';
import { keepShortcutsAlive, registerShortcut, releaseShortcuts, unregisterShortcut } from './shortcuts';
import { createTray, removeTray, sayStillHere, setTrayTitle } from './tray';

/** `--smoke` opens the window hidden, checks that the interface rendered, and exits. */
const isSmokeRun = process.argv.includes('--smoke');

/** Under test the app keeps to itself: no system-wide shortcuts, nothing registered with the system. */
const isTestRun = process.env['HARNESS_TEST'] === '1';

/** Under test, HARNESS_FAKE_MIC (a WAV file) stands in for the microphone: Chromium plays it as if it were heard. */
const fakeMic = isTestRun ? process.env['HARNESS_FAKE_MIC'] : undefined;
if (fakeMic) {
  app.commandLine.appendSwitch('use-fake-device-for-media-stream');
  app.commandLine.appendSwitch('use-file-for-fake-audio-capture', `${fakeMic}%noloop`);
}

/** The app's identity on Windows; the same value as `appId` in electron-builder.yml. */
const APP_ID = 'dev.harness.desktop';

/** `--hidden` starts the app next to the clock without showing its window: how it starts with the computer. */
const startsHidden = process.argv.includes('--hidden');
/** The window, the AI library and the local AI's process (with its self-test, the tiny model answering once). */
const SMOKE_TIMEOUT_MS = 90_000;

/** True when closing the window leaves the app running next to the clock. */
let staysInBackground = process.env['HARNESS_TEST_BACKGROUND'] === '1';
/** True once the person asked to leave for real. */
let leaving = false;
let saidStillHere = false;
/**
 * True until the window was shown, or put away, for the first time. The first
 * showing waits for the page to be drawn, which can come after the person (or
 * a shortcut) already decided where the window should be; that decision wins.
 */
let firstShowPending = true;

function createMainWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 400,
    minHeight: 560,
    show: false,
    title: 'Harness',
    autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0A1424' : '#F4F6FA',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });

  window.once('ready-to-show', () => {
    if (!firstShowPending) return;
    firstShowPending = false;
    // Started with the computer, it waits next to the clock; if there is no such place, it shows itself.
    if (!isSmokeRun && !(startsHidden && staysInBackground)) window.show();
  });
  // Closing the window is not leaving: the shortcuts keep working, and the window is one click away.
  window.on('close', (event) => {
    if (leaving || !staysInBackground) return;
    event.preventDefault();
    firstShowPending = false;
    window.hide();
    if (!saidStillHere) {
      saidStillHere = true;
      sayStillHere(data().getSnapshot().settings.pickShortcut);
    }
  });
  // The cover and the corner notice are windows too; they go when the app's own window goes.
  window.on('closed', () => {
    cancelPicking();
    closeNotice();
  });

  // The window shows this app and nothing else: links to the outside open in
  // the browser, and in-window navigation away from the app is refused.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url).catch(() => undefined);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    const current = new URL(window.webContents.getURL());
    const target = new URL(url);
    if (target.origin !== current.origin || target.pathname !== current.pathname) {
      event.preventDefault();
    }
  });

  loadPage(window, 'index.html');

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
        resolve({ ok: true, heading: heading.textContent, nav: true, desktop: Boolean(window.desktop?.isDesktop) });
      } else if (Date.now() - started > 10000) {
        // Says which part is missing: the screen's title, or the navigation (on a narrow window, the one holding the Menu button).
        resolve({ ok: false, heading: heading ? heading.textContent : null, nav: Boolean(nav), desktop: Boolean(window.desktop?.isDesktop) });
      } else {
        setTimeout(check, 100);
      }
    };
    check();
  })`;
  const result = (await window.webContents.executeJavaScript(probe)) as {
    ok: boolean;
    heading: string | null;
    nav: boolean;
    desktop: boolean;
  };

  // The AI library is loaded only when the AI is first used; here it must load, as packaged.
  const ai = await import('@microsoft/copilot-sdk').then(
    () => true,
    (error: unknown) => {
      console.error('smoke: the AI library did not load', error);
      return false;
    },
  );

  // The local AI's own process starts and its engine loads, as packaged (its files stay outside the archive).
  const localAi = await checkLocalAi();
  if (!localAi.ok) console.error('smoke: the local AI did not start', localAi.problem);

  // The voice's own process starts and the speech engine's native file loads, as packaged.
  const where = { packaged: app.isPackaged, resourcesPath: process.resourcesPath, appPath: app.getAppPath() };
  const voice = await checkVoice({ addon: voiceAddonPath(where), testClip: voiceResource('teste.wav', where) });
  if (!voice.ok) console.error('smoke: the voice did not start', voice.problem);

  clearTimeout(timeout);
  console.log(`smoke: ${JSON.stringify({ ...result, ai, localAi: localAi.ok, voice: voice.ok })}`);
  console.log(`smoke-local-ai: ${JSON.stringify(localAi)}`);
  console.log(`smoke-voice: ${JSON.stringify(voice)}`);
  app.exit(result.ok && result.desktop && ai && localAi.ok && voice.ok ? 0 : 1);
}

/* ----------------------------------------------- the window, when called for */

function bringUp(window: BrowserWindow): void {
  firstShowPending = false;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

/** Where the window was when a shortcut called it, so it can go back there afterwards. */
let calledFrom: 'hidden' | 'minimized' | null = null;

/** Brings the app up to do one thing asked from outside its window: a shortcut, or the tray. */
function summon(window: BrowserWindow, command: AppCommand): void {
  if (window.isDestroyed()) return;
  calledFrom = !window.isVisible() ? 'hidden' : window.isMinimized() ? 'minimized' : null;
  bringUp(window);
  window.webContents.send(CHANNELS.appCommand, command);
}

/* ------------------------------------------------- picking from the screen */

/** The system-wide shortcuts as registered now, and whether the system gave them to the app. */
const shortcuts = {
  capture: { keys: '', registered: false },
  pick: { keys: '', registered: false },
  pause: { keys: '', registered: false },
};

/** "Fui chamado": the corner asks where the person stopped on the task they are on. Nothing stops: nothing is timed. */
function askWhereStopped(): void {
  const taskId = data().getSnapshot().focus?.taskId;
  if (!taskId) return;
  showFocus({ kind: 'stopped', taskId, for: 'called' });
}

/** A meeting begins: notices wait without a sound, and the corner asks where the person stopped on the task they are on. Answering is up to them. */
function meetingStarted(meeting: Meeting): void {
  quietNotices(true);
  const taskId = data().getSnapshot().focus?.taskId;
  if (!taskId) return;
  showFocus({ kind: 'stopped', taskId, for: 'meeting', ...(meeting.subject ? { meeting: meeting.subject } : {}) });
}

/**
 * The meetings are over: once the person is at the computer, the corner
 * reminds them of the task they are on and where they stopped (nothing to
 * click), or suggests one that fits the time free now, and says how many
 * notices waited.
 */
function meetingEnded(): void {
  const held = quietNotices(false);
  whenAtTheComputer(() => {
    const snapshot = data().getSnapshot();
    const after = { afterMeeting: true, ...(held > 0 ? { held } : {}) };
    const on = snapshot.focus && snapshot.tasks.find((task) => task.id === snapshot.focus?.taskId && task.stage !== 'done');
    if (on) {
      showFocus({ kind: 'back', taskId: on.id, ...after });
      return;
    }
    // Outside the workday there is nothing to suggest.
    const free = freeMinutes(snapshot, new Date());
    if (free === undefined) return;
    const checkedOut = [...tasksCheckedOut(snapshot.tasks, snapshot.repositories.map((repository) => repository.localBranch))];
    showFocus({ kind: 'suggest', skip: [], checkedOut, freeMinutes: free, ...after });
  });
}

/** "Por onde começo?" in the corner, without opening the app. */
function suggestNow(): void {
  const snapshot = data().getSnapshot();
  // Until the next meeting, when the calendar is read; until the end of the day, when it is not.
  const free = freeMinutes(snapshot, new Date());
  const checkedOut = [...tasksCheckedOut(snapshot.tasks, snapshot.repositories.map((repository) => repository.localBranch))];
  showFocus({ kind: 'suggest', skip: [], checkedOut, ...(free === undefined ? {} : { freeMinutes: free }) });
}

/** The task the person is on, for the tray. */
function nowForTray(): { title: string } | null {
  const snapshot = data().getSnapshot();
  const on = snapshot.focus && snapshot.tasks.find((task) => task.id === snapshot.focus?.taskId);
  return on ? { title: on.title } : null;
}
let lastCaptureFolder: string | null = null;

/** What a pick is for: `file` keeps it as a request; `test` only shows what was read. */
type PickPurpose = 'file' | 'test';

/**
 * What was picked becomes one request, with a print of each message, and the
 * corner notice offers the next step. A message filed before is not filed twice.
 */
async function file(picks: Picked[]): Promise<void> {
  const last = picks.at(-1);
  if (!last) return;
  const snapshot = data().getSnapshot();
  const filedBefore = (picked: Picked): FiledAt | undefined =>
    picked.messageId === undefined ? undefined : whereFiled(snapshot, picked.messageId);
  const fresh = picks.filter((picked) => !filedBefore(picked));
  if (fresh.length === 0) {
    const where = filedBefore(picks[0]!);
    if (where) showAlready(alreadyFiled(snapshot, where, picks.length), last.display);
    return;
  }

  const ordered = inReadingOrder(
    fresh.map((picked) => ({ picked, messageId: picked.messageId, at: { display: picked.display.bounds.x, top: picked.mark.y, left: picked.mark.x } })),
  );
  const combined = combinePieces(ordered.map(({ picked, messageId, at }) => ({ text: picked.test.text, from: picked.test.from, messageId, at })));
  const prints = ordered.flatMap(({ picked }) => (picked.png && picked.size ? [{ png: picked.png, size: picked.size }] : []));
  // Neither a word nor a picture: there is nothing to keep.
  if (!combined.text && prints.length === 0) return;
  const kept = await Promise.all(prints.map((print) => keepImage(print.png, print.size)));
  try {
    const request = await data().addInboxItem({
      text: combined.text || t.pick.noText,
      from: combined.from,
      source: ordered.some(({ picked }) => picked.fromTeams) ? 'teams' : 'other',
      images: kept.length > 0 ? kept.map((each) => each.image) : undefined,
      messageIds: combined.messageIds.length > 0 ? combined.messageIds : undefined,
    });
    showNotice(request.id, last.display);
  } finally {
    for (const each of kept) each.settle();
  }
}

/** Where messages picked before already are, said in the corner notice. */
function alreadyFiled(snapshot: Snapshot, where: FiledAt, count: number): string {
  const titleOf = (taskId: string): string => snapshot.tasks.find((task) => task.id === taskId)?.title ?? '';
  switch (where.kind) {
    case 'request':
      return t.pick.alreadyRequest(count);
    case 'pending':
      return t.pick.alreadyPending(count, titleOf(where.taskId));
    case 'task':
      return t.pick.alreadyTask(count, titleOf(where.taskId));
  }
}

/**
 * Runs one pick. When the app's own window is what the person is looking at,
 * it steps aside first (what they want to click is behind it) and comes back
 * after. A window that is merely open somewhere is left alone.
 */
async function runPick(window: BrowserWindow, purpose: PickPurpose): Promise<void> {
  // Asked a second time, with the screen covered, it ends the pick under way: with what is marked, or nothing.
  if (stopPicking()) return;
  const inTheWay = window.isVisible() && !window.isMinimized() && window.isFocused();
  if (inTheWay) window.minimize();

  let picked: Picked | null = null;
  try {
    if (purpose === 'test') {
      picked = await pickOnce({ keepPrintForDiagnosis: true });
    } else {
      const picks = await pickMessages();
      picked = picks?.at(-1) ?? null;
      if (picks) await file(picks);
    }
  } catch (error) {
    console.error('capture failed', error);
  }
  if (window.isDestroyed()) return;
  if (picked) lastCaptureFolder = picked.test.folder;

  if (purpose === 'test') {
    // The result is shown in the app, so the app comes to the front. A pick given up on leaves things as they were.
    if (picked || inTheWay) {
      if (window.isMinimized()) window.restore();
      window.show();
      if (picked) window.focus();
    }
    window.webContents.send(CHANNELS.captureResult, picked?.test ?? null);
    return;
  }
  // Back to where the person was: in the app if they started from it, otherwise wherever they are.
  if (inTheWay && window.isMinimized()) window.restore();
}

function wireCapture(window: BrowserWindow): void {
  // Only the main window may ask; the click-catching layers have their own, narrower channel.
  const fromMainWindow = (event: Electron.IpcMainInvokeEvent): boolean =>
    !window.isDestroyed() && event.sender.id === window.webContents.id;

  ipcMain.handle(CHANNELS.captureStatus, async (event): Promise<CaptureStatus | null> =>
    fromMainWindow(event)
      ? {
          reader: await readerState(),
          shortcut: { keys: data().getSnapshot().settings.pickShortcut, registered: shortcuts.pick.registered },
        }
      : null,
  );
  ipcMain.handle(CHANNELS.captureStart, (event) => {
    if (fromMainWindow(event)) void runPick(window, 'test');
  });
  ipcMain.handle(CHANNELS.captureOpenFolder, async (event) => {
    if (!fromMainWindow(event)) return;
    const folder = lastCaptureFolder ?? diagnosticsDir();
    await mkdir(folder, { recursive: true });
    await shell.openPath(folder);
  });

  if (!isSmokeRun) warmUpReader();
}

/**
 * Keeps the two system-wide shortcuts in step with what the settings say.
 * When the system refuses one (another program has it), the person is told.
 */
function keepShortcutsInStep(window: BrowserWindow): void {
  const actions = {
    capture: (): void => summon(window, 'capture'),
    pick: (): void => void runPick(window, 'file'),
    // The pause shortcut keeps its name in the settings; it only asks where the person stopped.
    pause: askWhereStopped,
  };
  const sync = (): void => {
    const { captureShortcut, pickShortcut, pauseShortcut } = data().getSnapshot().settings;
    const wanted = { capture: captureShortcut, pick: pickShortcut, pause: pauseShortcut };
    for (const name of ['capture', 'pick', 'pause'] as const) {
      const held = shortcuts[name];
      if (held.keys === wanted[name]) continue;
      if (held.keys) unregisterShortcut(held.keys);
      shortcuts[name] = { keys: wanted[name], registered: registerShortcut(wanted[name], actions[name]) };
      data().setProblem({ kind: 'shortcut-taken', shortcut: name }, !shortcuts[name].registered);
    }
  };
  sync();
  data().subscribe(sync);
  keepShortcutsAlive();
}

/** Starting with the computer is the person's choice, kept in the settings. Only an installed app can do it. */
function keepLoginItemInStep(): void {
  if (!app.isPackaged || process.platform !== 'win32') return;
  let applied: boolean | null = null;
  const sync = (): void => {
    const wanted = data().getSnapshot().settings.startWithSystem;
    if (wanted === applied) return;
    applied = wanted;
    app.setLoginItemSettings({ openAtLogin: wanted, args: ['--hidden'] });
  };
  sync();
  data().subscribe(sync);
}

/** A print nobody refers to any more is deleted, a moment after the change that orphaned it. */
function keepImagesTidy(): void {
  let timer: NodeJS.Timeout | null = null;
  const sweep = (): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void sweepImages(data().getSnapshot()).catch(() => undefined), 1500);
  };
  data().subscribe(sweep);
  sweep();
}

configureDataLocation();
// On Linux, tests have no keyring to keep secrets in; they use Chromium's fixed key, which is only for tests.
if (isTestRun && process.platform === 'linux') app.commandLine.appendSwitch('password-store', 'basic');
// From here on, an error nobody caught is written down and said to the person, instead of stopping the app.
keepGoingAfterErrors({
  tell: () => sayProblem({ kind: 'app-error' }),
  // A self-check that met an error has failed, whatever else it saw.
  ...(isSmokeRun ? { giveUp: () => app.exit(1) } : {}),
});
/** Under test: one round of the gardener with the local AI, as soon as the app knows its models. */
async function thinkNowForTest(): Promise<void> {
  for (let tries = 0; tries < 100 && !data().getSnapshot().localAi?.gardener.model; tries++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await data().tendBrain({ localAi: true });
}

registerImageScheme();
app.setAppUserModelId(APP_ID);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // Opening the app again while it is running (from the Start menu, say) brings its window up.
  // Opened with "--anotar" or "--pegar", it goes straight to that: the taskbar menu uses these,
  // and so can anything else that is able to start a program.
  let mainWindow: BrowserWindow | null = null;
  app.on('second-instance', (_event, argv) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (argv.includes('--anotar')) summon(mainWindow, 'capture');
    else if (argv.includes('--pegar')) void runPick(mainWindow, 'file');
    else bringUp(mainWindow);
  });

  void app.whenReady().then(async () => {
    if (isTestRun && process.platform === 'linux') safeStorage.setUsePlainTextEncryption(true);
    // The data is read before anything is shown, so the first screen is already the person's own.
    // The microphone only for the main window, and only for sound; nothing else the pages may ask for.
    const isMainWindow = (contents: Electron.WebContents | null): boolean =>
      contents !== null && mainWindow !== null && !mainWindow.isDestroyed() && contents.id === mainWindow.webContents.id;
    guardPermissions(isMainWindow);
    answerMicAccess(isMainWindow);
    await openData({ services: createServices });
    serveImages();
    keepImagesTidy();
    if (!isSmokeRun && !isTestRun) {
      const tray = createTray({
        open: () => mainWindow && bringUp(mainWindow),
        capture: () => mainWindow && summon(mainWindow, 'capture'),
        pick: () => mainWindow && void runPick(mainWindow, 'file'),
        quit: () => app.quit(),
        shortcuts: () => {
          const { captureShortcut, pickShortcut, pauseShortcut } = data().getSnapshot().settings;
          return { capture: captureShortcut, pick: pickShortcut, pause: pauseShortcut };
        },
        now: nowForTray,
        note: askWhereStopped,
        suggest: suggestNow,
      });
      staysInBackground = tray !== null;
      // Under the mouse, the icon says what the person is on.
      let title: string | null = null;
      const sayTitle = (): void => {
        const now = nowForTray();
        const next = now ? now.title : null;
        if (next !== title) setTrayTitle((title = next));
      };
      sayTitle();
      data().subscribe(sayTitle);
    }

    const window = createMainWindow();
    mainWindow = window;
    wireData(window, { pickFromScreen: () => void runPick(window, 'file') });
    wireCapture(window);
    followAutomatic({
      // "Abrir tarefa" in the corner: the app comes up on that task, and stays.
      open: (taskId) => {
        if (window.isDestroyed()) return;
        calledFrom = null;
        bringUp(window);
        window.webContents.send(CHANNELS.appCommand, { kind: 'open-task', taskId } satisfies AppCommand);
      },
      looking: () => !window.isDestroyed() && window.isVisible() && window.isFocused(),
    });
    ipcMain.on(CHANNELS.appCommandDone, (event) => {
      if (window.isDestroyed() || event.sender.id !== window.webContents.id) return;
      // What the shortcut opened is closed: the app goes back to where it was, and so does the person.
      if (calledFrom === 'hidden') window.hide();
      else if (calledFrom === 'minimized') window.minimize();
      calledFrom = null;
    });
    if (!isSmokeRun && !isTestRun) {
      keepShortcutsInStep(window);
      keepLoginItemInStep();
      // The person's cards, every few minutes: a test asks for them itself.
      keepCardsFresh();
      // The person's meetings, every ten minutes, once the calendar is connected.
      keepMeetingsFresh();
      // The second brain's gardener, while the computer rests: at most once an hour.
      tendWhenIdle();
    } else if (isTestRun && process.env['HARNESS_LOCAL_AI_NOW'] === '1') {
      // A test does not wait for the computer to rest: one round with the local AI, once its models are known.
      void thinkNowForTest();
      // The two things done most often, one right-click away on the taskbar.
      if (app.isPackaged && process.platform === 'win32') {
        const task = (argument: string, title: string): Electron.Task => ({
          program: process.execPath,
          arguments: argument,
          title,
          description: title,
          iconPath: process.execPath,
          iconIndex: 0,
        });
        app.setUserTasks([task('--anotar', t.tray.capture), task('--pegar', t.tray.pick)]);
      }
    }
    if (!isSmokeRun) {
      // Checking out a task's branch makes it the one the person is on; the corner says so, and asks where they stopped on the last one.
      followBranches({ switched: (taskId, leftId) => showFocus({ kind: 'switched', taskId, ...(leftId ? { leftId } : {}) }) });
      // Meetings: when one begins the corner asks where the person stopped, the notices wait, and its end reminds them what they are on.
      followMeetings({ started: meetingStarted, ended: meetingEnded });
    }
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
  let stopped = false;
  app.on('before-quit', (event) => {
    leaving = true;
    if (kept) return;
    event.preventDefault();
    // What the AI is doing stops; a reading of code cut short says so when the app opens again.
    if (!stopped) {
      stopped = true;
      try {
        data().dispose();
      } catch {
        // The data never opened: there is nothing under way.
      }
    }
    // Kept or not, the app leaves: a disk that cannot be written must not keep it open for ever.
    void dataKept()
      .catch(() => undefined)
      .then(() => {
        kept = true;
        app.quit();
      });
  });

  app.on('will-quit', () => {
    void stopServices();
    releaseShortcuts();
    stopReader();
    closeNotice();
    removeTray();
  });
}
