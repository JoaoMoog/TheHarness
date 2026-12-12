import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Menu, Tray, app, nativeImage } from 'electron';
import { t } from '@shared/presentation/textos';

/**
 * O lugar do app ao lado do relógio. Com ele ali, fechar a janela não encerra o
 * app: os atalhos continuam funcionando, e a janela fica a um clique. Sair de
 * verdade é o "Sair", aqui.
 */

export interface TrayActions {
  open: () => void;
  capture: () => void;
  quit: () => void;
  /** Os atalhos como estão agora, para mostrar ao lado das ações. `pause` é o que abre o check-in. */
  shortcuts: () => { capture: string; pause: string };
  /** A tarefa atual. */
  now: () => { title: string } | null;
  /** Abre o app no check-in. */
  talk: () => void;
  /** Abre o app no check-in, em "O que você fez hoje?". */
  dayLog: () => void;
  /** Abre o app onde ele diz por onde começar. */
  suggest: () => void;
  /** O modo foco: `true` enquanto vale, e o que fazer ao clicar (começar ou terminar). */
  focus: { on: () => boolean; toggle: () => void };
}

function iconPath(): string | null {
  const name = process.platform === 'win32' ? 'tray.ico' : 'icon.png';
  const candidates = [join(process.resourcesPath, 'icons', name), join(app.getAppPath(), 'resources', 'icons', name)];
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

let tray: Tray | null = null;

/** Põe o app ao lado do relógio. `null` onde o sistema não tem esse lugar, ou quando não deu para fazer isso. */
export function createTray(actions: TrayActions): Tray | null {
  const icon = iconPath();
  if (!icon) return null;
  try {
    tray = new Tray(nativeImage.createFromPath(icon));
  } catch (error) {
    console.error('no tray', error);
    return null;
  }
  tray.setToolTip(t.appName);
  const menu = (): Menu => {
    const keys = actions.shortcuts();
    const now = actions.now();
    const task: Electron.MenuItemConstructorOptions[] = [
      ...(now === null ? [] : [{ label: t.tray.now(now.title), enabled: false }]),
      { label: `${t.tray.talk}\t${keys.pause}`, click: actions.talk },
      { label: t.tray.dayLog, click: actions.dayLog },
      { label: t.tray.suggest, click: actions.suggest },
      { label: actions.focus.on() ? t.focusMode.end : t.focusMode.start, click: actions.focus.toggle },
    ];
    return Menu.buildFromTemplate([
      { label: t.tray.open, click: actions.open },
      { type: 'separator' },
      ...task,
      { type: 'separator' },
      { label: `${t.tray.capture}\t${keys.capture}`, click: actions.capture },
      { type: 'separator' },
      { label: t.tray.quit, click: actions.quit },
    ]);
  };
  tray.on('click', actions.open);
  // Montado quando pedido, para que os atalhos mostrados sejam os atuais.
  tray.on('right-click', () => tray?.popUpContextMenu(menu()));
  if (process.platform !== 'win32') tray.setContextMenu(menu());
  return tray;
}

/** O que o ícone diz com o mouse em cima: a tarefa atual, quando houver uma. */
export function setTrayTitle(title: string | null): void {
  tray?.setToolTip(title === null ? t.appName : t.tray.tooltipNow(title));
}

/** Diz, uma vez, que o app continua ali depois que a janela dele foi fechada. */
export function sayStillHere(captureShortcut: string): void {
  if (!tray || process.platform !== 'win32') return;
  tray.displayBalloon({ title: t.tray.stillHereTitle, content: t.tray.stillHere(captureShortcut), iconType: 'info' });
}

export function removeTray(): void {
  tray?.destroy();
  tray = null;
}
