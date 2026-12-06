import { globalShortcut, powerMonitor } from 'electron';
import { toAccelerator } from '@shared/kernel/shortcut';

/**
 * Atalhos que funcionam em qualquer janela. O sistema dá cada um a um único
 * programa, e não diz nada quando outro já o tem, então a resposta fica
 * guardada e é mostrada à pessoa.
 */

interface Registered {
  accelerator: string;
  action: () => void;
}

const wanted = new Map<string, Registered>();

function tryRegister({ accelerator, action }: Registered): boolean {
  if (globalShortcut.isRegistered(accelerator)) return true;
  try {
    return globalShortcut.register(accelerator, action);
  } catch {
    return false;
  }
}

/** Registra `keys` ("Ctrl + Alt + P"). Falso quando não é válido ou outro programa já o tem. */
export function registerShortcut(keys: string, action: () => void): boolean {
  const accelerator = toAccelerator(keys);
  if (!accelerator) return false;
  const entry = { accelerator, action };
  wanted.set(accelerator, entry);
  return tryRegister(entry);
}

/** Devolve um atalho ao sistema. */
export function unregisterShortcut(keys: string): void {
  const accelerator = toAccelerator(keys);
  if (!accelerator) return;
  wanted.delete(accelerator);
  if (globalShortcut.isRegistered(accelerator)) globalShortcut.unregister(accelerator);
}

/** Alguns sistemas perdem os atalhos enquanto dormem ou ficam bloqueados; pede de novo na volta. */
export function keepShortcutsAlive(): void {
  const again = (): void => {
    for (const entry of wanted.values()) tryRegister(entry);
  };
  powerMonitor.on('resume', again);
  powerMonitor.on('unlock-screen', again);
}

export function releaseShortcuts(): void {
  wanted.clear();
  globalShortcut.unregisterAll();
}
