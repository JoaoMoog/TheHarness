import { join } from 'node:path';
import { BrowserWindow, ipcMain, screen } from 'electron';
import type { Display } from 'electron';
import type { Snapshot } from '@shared/contracts/api';
import { CHANNELS, ROLE_ARGUMENT } from '@shared/contracts/desktop';
import type { FocusAnswer, NoticeState } from '@shared/contracts/desktop';
import { freeMinutes } from '@shared/domain/calendar/calendar';
import { cardsArrived, focusNoticeOf, noticeStateOf, readByAutomatic } from '@shared/domain/tasks/notice';
import type { FocusSeed } from '@shared/domain/tasks/notice';
import { data } from '../app/data';
import { loadPage } from './pages';

/**
 * A janela pequena num canto da tela, logo depois que a pessoa pega uma
 * mensagem. Ela acompanha o pedido enquanto está à mostra (sendo lido, virando
 * tarefa, com o código lido), não tira o teclado do programa em que a pessoa
 * está, fica de fora do compartilhamento de tela (mostra um pedaço de uma
 * conversa) e só pode agir sobre o único pedido que está mostrando.
 */

/** Larga o bastante para o card e para o espaço de que a sombra dele precisa. */
const WIDTH = 384;
/** Distância das bordas da área útil da tela. */
const MARGIN = 4;
/** No máximo uma imagem nova do aviso neste intervalo: o progresso da IA pode mudar várias vezes por segundo. */
const PUSH_EVERY_MS = 200;

let window: BrowserWindow | null = null;
let listening = false;
let pageReady = false;
/**
 * A mensagem à mostra, e em que tela fica o canto dela; ou apenas onde já
 * estão as mensagens pegas de novo; ou o que se diz sobre a tarefa atual.
 */
let shown: { id: string; display: Display; already?: string; focus?: FocusSeed } | null = null;

/** O que abre o app numa tarefa; a janela do app não é assunto deste arquivo. */
let openTask: (taskId: string) => void = () => undefined;
/** O que abre no app o rascunho do card de um pedido. */
let openCardDraft: (inboxId: string) => void = () => undefined;
let pushTimer: NodeJS.Timeout | null = null;
let lastPush = 0;

/**
 * Enquanto a pessoa está em reunião, o que chega sozinho (um card novo, uma
 * leitura que o Automático terminou) espera, e nenhum aviso faz som. No fim,
 * o app diz uma vez só quantos esperaram.
 */
let quiet = false;
let held = 0;
/** Por que os avisos esperam agora: uma reunião, o modo foco, ou os dois. */
const quietFor = new Set<'meeting' | 'focus' | 'batch'>();

/**
 * Uma reunião (ou o modo foco) começa (`true`) ou acaba (`false`). Quando nada
 * mais segura os avisos, diz quantos esperaram; enquanto o outro motivo ainda
 * vale, eles seguem esperando, e a conta é dele.
 */
export function quietNotices(on: boolean, why: 'meeting' | 'focus' | 'batch' = 'meeting'): number {
  if (on) quietFor.add(why);
  else quietFor.delete(why);
  quiet = quietFor.size > 0;
  if (quiet) return 0;
  const waited = held;
  held = 0;
  return waited;
}

/**
 * Os avisos juntos (uma coisa por vez): no horário marcado, quantos esperaram
 * só por ele, e a conta recomeça. Uma reunião ou o foco ainda seguram: a conta
 * fica com eles.
 */
export function releaseBatch(): number {
  if (!quietFor.has('batch') || quietFor.size > 1) return 0;
  const waited = held;
  held = 0;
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

/** Algo mudou nos dados: o aviso mostra a mudança, no máximo um instante depois. */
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

/** Põe a janela no canto inferior direito da tela onde foi o clique, alta o bastante para o card. */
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
  // Aparece sem tomar o teclado: a pessoa ainda está digitando em outro lugar.
  if (!window.isVisible()) window.showInactive();
}

function listen(): void {
  if (listening) return;
  listening = true;

  /** Só o próprio aviso pode falar aqui, e só sobre a mensagem que está mostrando. */
  const mine = (event: Electron.IpcMainEvent): string | null =>
    window && !window.isDestroyed() && event.sender.id === window.webContents.id && shown ? shown.id : null;
  /**
   * `evenWhenAlready`: também enquanto ele só diz onde estão as mensagens
   * pegas de novo, quando não há nada sobre o que agir. O que vale para agir é
   * o que o app vê agora, nunca o que a página diz.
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

  // O aviso acompanha o pedido enquanto está à mostra.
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
    // Com o Azure ligado, o pedido vira card: o rascunho abre no app, para conferir tipo e lugar na árvore antes de criar.
    if (state.asCard) {
      hideNotice();
      openCardDraft(String(id));
      return;
    }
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
  // Sobre a tarefa atual: o que vale para agir é o que o app vê agora, nunca o que a página diz.
  act(CHANNELS.noticeFocus, async (_id, argument, state) => {
    const seed = shown?.focus;
    const answer = argument as FocusAnswer | null;
    if (!seed || !answer || typeof answer !== 'object') return;
    if (answer.kind === 'undo-move' && seed.kind === 'switched') {
      await data().undoCardMove(seed.taskId);
      push();
    } else if (answer.kind === 'start' && seed.kind === 'suggest' && state?.task) {
      await data().focusTask(state.task.id);
      hideNotice();
    } else if (answer.kind === 'another' && shown) {
      // Outra coisa: a próxima sugestão, depois desta, no tempo livre de agora.
      const skip = seed.kind === 'suggest' ? [...seed.skip, ...(state?.task ? [state.task.id] : [])] : [seed.taskId];
      const free = freeMinutes(data().getSnapshot(), new Date());
      const after = (seed.kind === 'back' || seed.kind === 'suggest') && seed.afterMeeting ? { afterMeeting: true, ...(seed.held ? { held: seed.held } : {}) } : {};
      const checkedOut = seed.kind === 'suggest' && seed.checkedOut ? { checkedOut: seed.checkedOut } : {};
      shown = { ...shown, focus: { kind: 'suggest', skip, ...(free === undefined ? {} : { freeMinutes: free }), ...checkedOut, ...after } };
      push();
    }
  });
}

/** Mostra um aviso sobre a tarefa atual, no canto da tela em que o mouse está. */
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
      // O som suave, quando a pessoa o ligou, toca sem precisar de um clique antes.
      autoplayPolicy: 'no-user-gesture-required',
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  created.setAlwaysOnTop(true, 'pop-up-menu');
  // Há um pedaço de conversa à mostra: ele fica fora do compartilhamento de tela e dos prints.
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

/**
 * Define como o aviso abre uma tarefa e o faz voltar, na tela em que o mouse
 * está, quando o Automático termina de ler o código de uma tarefa enquanto a
 * pessoa não está olhando o app.
 */
export function followAutomatic({ open, cardDraft, looking }: { open: (taskId: string) => void; cardDraft: (inboxId: string) => void; looking: () => boolean }): void {
  openTask = open;
  openCardDraft = cardDraft;
  let before: Snapshot = data().getSnapshot();
  data().subscribe(() => {
    const after = data().getSnapshot();
    // Um card que acabou de chegar, ou uma leitura de código que o Automático terminou.
    const read = [...cardsArrived(before, after), ...readByAutomatic(before, after)];
    before = after;
    const last = read.at(-1);
    if (last === undefined || looking()) return;
    // Só os avisos juntos seguram, e chegou algo urgente: ele não espera (uma coisa por vez).
    const urgent = quietFor.size === 1 && quietFor.has('batch') && read.some((id) => after.tasks.find((task) => task.id === id)?.priority === 1);
    if (quiet && !urgent) {
      held += read.length;
      return;
    }
    show({ id: last, display: screen.getDisplayNearestPoint(screen.getCursorScreenPoint()) });
  });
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
