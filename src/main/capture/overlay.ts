import { join } from 'node:path';
import { BrowserWindow, ipcMain, screen } from 'electron';
import type { Display } from 'electron';
import { CHANNELS, ROLE_ARGUMENT } from '@shared/desktop';
import type { OverlayMark, OverlayState } from '@shared/desktop';
import { loadPage } from '../pages';

/**
 * A camada de clique: cada monitor é coberto por uma janela transparente, para
 * que os cliques no que estiver embaixo venham para o app em vez de irem para o
 * outro programa. Ela espera um clique (o teste de captura), ou deixa a pessoa
 * marcar várias mensagens e dizer quando terminou.
 */

/**
 * Quem começou a pegar mensagens e saiu não deve encontrar a tela ainda
 * coberta. Cada clique recomeça a espera. Os testes a deixam curta.
 */
const IDLE_MS = (process.env['HARNESS_TEST'] === '1' && Number(process.env['HARNESS_PICK_IDLE_MS'])) || 30_000;
/** Tempo para uma camada escondida sair de fato da tela antes de o print ser tirado. */
export const SETTLE_MS = 60;

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export interface PickedPoint {
  display: Display;
  /** Onde o clique caiu dentro desse monitor, nas unidades que as janelas usam. */
  inDisplay: { x: number; y: number };
}

/** O que a pessoa fez na camada. */
export interface CoverEvents {
  click(point: PickedPoint): void;
  /** Enter, ou "Pronto". */
  done(): void;
  /** Esc, ou um clique com o botão direito. */
  cancel(): void;
  /** O atalho foi apertado de novo enquanto a camada estava na tela. */
  stop(): void;
  /** Nada aconteceu por um tempo. */
  idle(): void;
}

export interface Cover {
  /** As marcas a desenhar, cada uma no seu monitor. */
  setMarks(marks: ReadonlyArray<OverlayMark & { displayId: number }>): void;
  /**
   * Deixa os cliques, e o leitor de tela, passarem pela camada enquanto `work`
   * roda. A camada continua na tela, com o teclado, e fora de qualquer print.
   */
  seeThrough<T>(work: () => Promise<T>): Promise<T>;
  /** Tira a camada da tela enquanto `work` roda, e a põe de volta com o teclado. */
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
  // A camada nunca sai num print, mesmo enquanto está na tela (Windows 10 2004 em diante), e
  // quem assiste a uma tela compartilhada também não a vê.
  layer.setContentProtection(true);
  layer.once('ready-to-show', () => {
    layer.show();
    // Dito duas vezes de propósito: uma janela criada num monitor com outro zoom pode sair do tamanho errado.
    layer.setBounds(display.bounds);
  });
  loadPage(layer, 'overlay.html');
  return layer;
}

/** A captura em andamento, se houver uma. */
let current: { stop(): void; cancel(): void } | null = null;

/** Encerra a captura em andamento, como faz o atalho apertado de novo. Diz se havia uma. */
export function stopPick(): boolean {
  if (!current) return false;
  current.stop();
  return true;
}

/** Desiste da captura em andamento, como faz o Esc: nada é guardado. */
export function cancelPick(): void {
  current?.cancel();
}

/** Cobre todos os monitores. Os eventos dizem o que a pessoa faz até `close`. */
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

  // Só as próprias camadas podem dizer onde foi o clique.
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

  /** O teclado volta para a camada em que o mouse está, para que Enter e Esc continuem funcionando. */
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

/** Cobre a tela e espera um clique. `null` quando a pessoa desistiu. */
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
