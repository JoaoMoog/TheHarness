import { join } from 'node:path';
import { BrowserWindow, ipcMain, screen } from 'electron';
import type { Display } from 'electron';
import type { Snapshot } from '@shared/api';
import { CHANNELS, ROLE_ARGUMENT } from '@shared/desktop';
import type { FocusAnswer, NoticeState } from '@shared/desktop';
import { freeMinutes } from '@shared/rules/calendar';
import { cardsArrived, focusNoticeOf, noticeStateOf, readByAutomatic } from '@shared/rules/notice';
import type { FocusSeed } from '@shared/rules/notice';
import { data } from '../data';
import { loadPage } from '../pages';

/**
 * The little window in a corner of the screen, right after a message was
 * picked. It follows the request while it is up (being read, made into a
 * task, its code read), it does not take the keyboard away from the program
 * the person is in, it is left out of screen sharing (it shows a piece of a
 * conversation), and it can only act on the one request it is showing.
 */

/** Wide enough for the card and the room its shadow needs. */
const WIDTH = 384;
/** Distance from the edges of the screen's usable area. */
const MARGIN = 4;
/** At most one new picture for the notice in this long: the AI's progress can change many times a second. */
const PUSH_EVERY_MS = 200;

let window: BrowserWindow | null = null;
let listening = false;
let pageReady = false;
/**
 * The message on show, and which screen its corner is on; or, alone, where
 * messages picked again already are; or what is said about the task the
 * person is on.
 */
let shown: { id: string; display: Display; already?: string; focus?: FocusSeed } | null = null;

/** What opens the app on a task; the app's window is not this file's to know. */
let openTask: (taskId: string) => void = () => undefined;
let pushTimer: NodeJS.Timeout | null = null;
let lastPush = 0;

/**
 * While the person is in a meeting, what arrives by itself (a new card, a
 * reading Automático finished) waits, and no notice makes a sound. At the
 * end, how many waited is said once.
 */
let quiet = false;
let held = 0;

/** A meeting begins (`true`) or ends (`false`). Ending says how many notices waited. */
export function quietNotices(on: boolean): number {
  quiet = on;
  const waited = held;
  if (!on) held = 0;
  return waited;
}

function stateNow(): NoticeState | null {
  if (!shown) return null;
  const snapshot = data().getSnapshot();
  const sound = snapshot.settings.sound && !quiet;
  if (shown.already !== undefined) return { id: '', stage: 'already', text: '', tasks: [], needsText: false, canUndo: false, already: shown.already, sound };
  const state = shown.focus ? focusNoticeOf(snapshot, shown.focus, new Date()) : noticeStateOf(snapshot, shown.id);
  return state ? { ...state, sound } : null;
}

/** Something changed in the data: the notice shows it, a moment later at most. */
function pushSoon(): void {
  if (!shown || pushTimer) return;
  pushTimer = setTimeout(
    () => {
      pushTimer = null;
      lastPush = Date.now();
      push();
    },
    Math.max(0, lastPush + PUSH_EVERY_MS - Date.now()),
  );
}

function push(): void {
  if (!window || window.isDestroyed() || !pageReady) return;
  const state = stateNow();
  if (!state) {
    hideNotice();
    return;
  }
  window.webContents.send(CHANNELS.noticeShow, state);
}

export function hideNotice(): void {
  shown = null;
  if (!window || window.isDestroyed()) return;
  window.hide();
  if (pageReady) window.webContents.send(CHANNELS.noticeShow, null);
}

/** Puts the window in the bottom right corner of the screen the click was on, tall enough for its card. */
function place(height: number): void {
  if (!window || window.isDestroyed() || !shown) return;
  const area = shown.display.workArea;
  const tall = Math.max(60, Math.min(Math.round(height), area.height - MARGIN * 2));
  window.setBounds({
    x: area.x + area.width - WIDTH - MARGIN,
    y: area.y + area.height - tall - MARGIN,
    width: WIDTH,
    height: tall,
  });
  // Shown without taking the keyboard: the person is still typing somewhere else.
  if (!window.isVisible()) window.showInactive();
}

function listen(): void {
  if (listening) return;
  listening = true;

  /** Only the notice itself may speak here, and only about the message it is showing. */
  const mine = (event: Electron.IpcMainEvent): string | null =>
    window && !window.isDestroyed() && event.sender.id === window.webContents.id && shown ? shown.id : null;
  /**
   * `evenWhenAlready`: also while it only says where messages picked again
   * are, when nothing can be acted on. What it acts on is what the app sees
   * now, never what the page says.
   */
  const act = (
    channel: string,
    work: (id: string, argument: unknown, state: NoticeState | null) => Promise<unknown> | void,
    evenWhenAlready = false,
  ): void => {
    ipcMain.on(channel, (event, argument: unknown) => {
      const id = mine(event);
      if (id === null || (shown?.already !== undefined && !evenWhenAlready)) return;
      void Promise.resolve(work(id, argument, stateNow())).catch((error: unknown) => console.error('notice', channel, error));
    });
  };

  // The notice follows the request while it is up.
  data().subscribe(pushSoon);

  ipcMain.on(CHANNELS.noticeReady, (event) => {
    if (!window || event.sender.id !== window.webContents.id) return;
    pageReady = true;
    push();
  });
  act(CHANNELS.noticeSize, (_id, height) => place(Number(height) || 0), true);
  act(CHANNELS.noticeKeep, () => hideNotice(), true);
  act(CHANNELS.noticeDiscard, async (id) => {
    hideNotice();
    await data().discardInboxItem(id);
  });
  act(CHANNELS.noticeAttach, async (id, taskId, state) => {
    if (state?.stage !== 'saved' || !state.tasks.some((task) => task.id === taskId)) return;
    await data().attachRequestToTask(id, String(taskId));
    push();
  });
  act(CHANNELS.noticeUndo, async (id, _argument, state) => {
    if (!state?.canUndo) return;
    if (state.stage === 'follow-up') await data().detachPending(id);
    else if (state.stage === 'task' && state.task) await data().undoTask(state.task.id);
    push();
  });
  act(CHANNELS.noticeMakeTask, async (id, _argument, state) => {
    if (state?.stage !== 'saved' && state?.stage !== 'not-a-request') return;
    await data().makeTask(id);
    push();
  });
  act(CHANNELS.noticeChooseSystem, async (_id, systemId, state) => {
    if ((state?.stage !== 'task' && state?.stage !== 'card') || !state.task || !state.systems?.some((system) => system.id === systemId)) return;
    await data().editTask(state.task.id, { systemId: String(systemId) });
    push();
  });
  act(CHANNELS.noticeOpenTask, (_id, _argument, state) => {
    if (!state?.task) return;
    hideNotice();
    openTask(state.task.id);
  });
  act(CHANNELS.noticeText, async (id, text) => {
    await data().editInboxItem(id, { text: String(text) });
    push();
  });
  // About the task the person is on: what is acted on is what the app sees now, never what the page says.
  act(CHANNELS.noticeFocus, async (_id, argument, state) => {
    const seed = shown?.focus;
    const answer = argument as FocusAnswer | null;
    if (!seed || !answer || typeof answer !== 'object') return;
    if (answer.kind === 'stopped') {
      const taskId = seed.kind === 'switched' ? seed.leftId : seed.kind === 'suggest' ? undefined : seed.taskId;
      const note = typeof answer.note === 'string' ? answer.note.trim() : '';
      if (taskId && note) await data().saveStoppedNote(taskId, note);
      hideNotice();
    } else if (answer.kind === 'undo-move' && seed.kind === 'switched') {
      await data().undoCardMove(seed.taskId);
      push();
    } else if (answer.kind === 'resume' && seed.kind === 'back') {
      await data().resumeFocus();
      hideNotice();
    } else if (answer.kind === 'start' && seed.kind === 'suggest' && state?.task) {
      await data().focusTask(state.task.id);
      hideNotice();
    } else if (answer.kind === 'another' && shown) {
      // Something else: the next suggestion, past this one, in the time free now.
      const skip = seed.kind === 'suggest' ? [...seed.skip, ...(state?.task ? [state.task.id] : [])] : [seed.taskId];
      const free = freeMinutes(data().getSnapshot(), new Date());
      const after = (seed.kind === 'back' || seed.kind === 'suggest') && seed.afterMeeting ? { afterMeeting: true, ...(seed.held ? { held: seed.held } : {}) } : {};
      const checkedOut = seed.kind === 'suggest' && seed.checkedOut ? { checkedOut: seed.checkedOut } : {};
      shown = { ...shown, focus: { kind: 'suggest', skip, ...(free === undefined ? {} : { freeMinutes: free }), ...checkedOut, ...after } };
      push();
    }
  });
}

/** Shows a notice about the task the person is on, in the corner of the screen the mouse is on. */
export function showFocus(seed: FocusSeed): void {
  show({ id: `focus-${seed.kind}-${Date.now()}`, display: screen.getDisplayNearestPoint(screen.getCursorScreenPoint()), focus: seed });
}

function create(): BrowserWindow {
  const created = new BrowserWindow({
    width: WIDTH,
    height: 120,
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
      additionalArguments: [`${ROLE_ARGUMENT}notice`],
      // The soft sound, when the person turned it on, plays without a click first.
      autoplayPolicy: 'no-user-gesture-required',
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  created.setAlwaysOnTop(true, 'pop-up-menu');
  // A piece of a conversation is on show: keep it out of screen sharing and of prints.
  created.setContentProtection(true);
  created.on('closed', () => {
    if (window === created) {
      window = null;
      pageReady = false;
    }
  });
  loadPage(created, 'notice.html');
  return created;
}

/** Shows the notice for a message that was just filed as a request. A newer message takes the place of an older one. */
export function showNotice(inboxId: string, display: Display): void {
  show({ id: inboxId, display });
}

/**
 * Sets how the notice opens a task, and has it come back, on the screen the
 * mouse is on, when Automático finishes reading a task's code while the
 * person is not looking at the app.
 */
export function followAutomatic({ open, looking }: { open: (taskId: string) => void; looking: () => boolean }): void {
  openTask = open;
  let before: Snapshot = data().getSnapshot();
  data().subscribe(() => {
    const after = data().getSnapshot();
    // A card that just came in, or a reading of code Automático finished.
    const read = [...cardsArrived(before, after), ...readByAutomatic(before, after)];
    before = after;
    const last = read.at(-1);
    if (last === undefined || looking()) return;
    if (quiet) {
      held += read.length;
      return;
    }
    show({ id: last, display: screen.getDisplayNearestPoint(screen.getCursorScreenPoint()) });
  });
}

/** Says where messages picked again already are. Nothing new was kept, so there is nothing to act on. */
export function showAlready(sentence: string, display: Display): void {
  show({ id: '', display, already: sentence });
}

function show(next: NonNullable<typeof shown>): void {
  listen();
  shown = next;
  if (!window || window.isDestroyed()) {
    pageReady = false;
    window = create();
    return;
  }
  push();
}

export function closeNotice(): void {
  shown = null;
  if (window && !window.isDestroyed()) window.destroy();
  window = null;
  pageReady = false;
}
