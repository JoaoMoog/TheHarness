import { join } from 'node:path';
import { BrowserWindow, ipcMain } from 'electron';
import type { Display } from 'electron';
import { CHANNELS, ROLE_ARGUMENT } from '@shared/desktop';
import type { NoticeState } from '@shared/desktop';
import { tasksToOffer } from '@shared/rules/pending';
import { t } from '@shared/textos';
import { data } from '../data';
import { loadPage } from '../pages';

/**
 * The little window in a corner of the screen, right after a message was
 * picked. It does not take the keyboard away from the program the person is
 * in, it is left out of screen sharing (it shows a piece of a conversation),
 * and it can only act on the one message it is showing.
 */

/** Wide enough for the card and the room its shadow needs. */
const WIDTH = 384;
/** Distance from the edges of the screen's usable area. */
const MARGIN = 4;

let window: BrowserWindow | null = null;
let listening = false;
let pageReady = false;
/** The message on show, and which screen its corner is on; or, alone, where messages picked again already are. */
let shown: { id: string; display: Display; already?: string } | null = null;

function stateNow(): NoticeState | null {
  if (!shown) return null;
  if (shown.already !== undefined) return { id: '', text: '', tasks: [], needsText: false, already: shown.already };
  const snapshot = data().getSnapshot();
  const request = snapshot.inbox.find((item) => item.id === shown?.id);
  const followUp = snapshot.pending.find((item) => item.id === shown?.id);
  const source = request ?? followUp;
  if (!source) return null;
  const task = followUp ? snapshot.tasks.find((candidate) => candidate.id === followUp.taskId) : undefined;
  return {
    id: source.id,
    text: source.text,
    from: source.from,
    image: source.images?.[0],
    tasks: request ? tasksToOffer(snapshot, request.from).map(({ id, title }) => ({ id, title })) : [],
    attachedTo: task?.title,
    // Still the stand-in text: nothing was read, and nothing was typed yet.
    needsText: source.text === t.pick.noText,
    count: Math.max(source.images?.length ?? 0, source.messageIds?.length ?? 0) > 1 ? Math.max(source.images?.length ?? 0, source.messageIds?.length ?? 0) : undefined,
  };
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
  /** `evenWhenAlready`: also while it only says where messages picked again are, when nothing can be acted on. */
  const act = (channel: string, work: (id: string, argument: unknown) => Promise<unknown> | void, evenWhenAlready = false): void => {
    ipcMain.on(channel, (event, argument: unknown) => {
      const id = mine(event);
      if (id === null || (shown?.already !== undefined && !evenWhenAlready)) return;
      void Promise.resolve(work(id, argument)).catch((error: unknown) => console.error('notice', channel, error));
    });
  };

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
  act(CHANNELS.noticeAttach, async (id, taskId) => {
    await data().attachRequestToTask(id, String(taskId));
    push();
  });
  act(CHANNELS.noticeUndo, async (id) => {
    await data().detachPending(id);
    push();
  });
  act(CHANNELS.noticeText, async (id, text) => {
    await data().editInboxItem(id, { text: String(text) });
    push();
  });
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
