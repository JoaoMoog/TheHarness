import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Menu, Tray, app, nativeImage } from 'electron';
import { t } from '@shared/textos';

/**
 * The app's place next to the clock. With it there, closing the window does
 * not end the app: the shortcuts keep working, and the window is one click
 * away. Leaving for real is "Sair", here.
 */

export interface TrayActions {
  open: () => void;
  capture: () => void;
  pick: () => void;
  quit: () => void;
  /** The shortcuts as they are now, to show beside the actions. */
  shortcuts: () => { capture: string; pick: string; pause: string };
  /** The task the person is on (and for how long today), or the one they paused. */
  now: () => { on: { title: string; time: string } } | { paused: { title: string } } | null;
  pause: () => void;
  resume: () => void;
  /** Opens the app where it says where to start. */
  suggest: () => void;
}

function iconPath(): string | null {
  const name = process.platform === 'win32' ? 'tray.ico' : 'icon.png';
  const candidates = [join(process.resourcesPath, 'icons', name), join(app.getAppPath(), 'resources', 'icons', name)];
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

let tray: Tray | null = null;

/** Puts the app next to the clock. `null` where the system has no such place, or it could not be done. */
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
    const task: Electron.MenuItemConstructorOptions[] =
      now === null
        ? [{ label: t.tray.suggest, click: actions.suggest }]
        : 'on' in now
          ? [{ label: t.tray.now(now.on.title, now.on.time), enabled: false }, { label: `${t.tray.pause}\t${keys.pause}`, click: actions.pause }]
          : [{ label: t.tray.resume(now.paused.title), click: actions.resume }, { label: t.tray.suggest, click: actions.suggest }];
    return Menu.buildFromTemplate([
      { label: t.tray.open, click: actions.open },
      { type: 'separator' },
      ...task,
      { type: 'separator' },
      { label: `${t.tray.capture}\t${keys.capture}`, click: actions.capture },
      { label: `${t.tray.pick}\t${keys.pick}`, click: actions.pick },
      { type: 'separator' },
      { label: t.tray.quit, click: actions.quit },
    ]);
  };
  tray.on('click', actions.open);
  // Built when asked for, so the shortcuts shown are the current ones.
  tray.on('right-click', () => tray?.popUpContextMenu(menu()));
  if (process.platform !== 'win32') tray.setContextMenu(menu());
  return tray;
}

/** What the icon says under the mouse: the task the person is on, when there is one. */
export function setTrayTitle(title: string | null): void {
  tray?.setToolTip(title === null ? t.appName : t.tray.tooltipNow(title));
}

/** Says, once, that the app is still there after its window was closed. */
export function sayStillHere(pickShortcut: string): void {
  if (!tray || process.platform !== 'win32') return;
  tray.displayBalloon({ title: t.tray.stillHereTitle, content: t.tray.stillHere(pickShortcut), iconType: 'info' });
}

export function removeTray(): void {
  tray?.destroy();
  tray = null;
}
