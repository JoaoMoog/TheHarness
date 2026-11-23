import { globalShortcut, powerMonitor } from 'electron';
import { toAccelerator } from '@shared/rules/shortcut';

/**
 * Shortcuts that work from any window. The system gives each one to a single
 * program, and says nothing when another already has it, so the answer is
 * kept and shown to the person.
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

/** Registers `keys` ("Ctrl + Alt + P"). False when it is not valid or another program has it. */
export function registerShortcut(keys: string, action: () => void): boolean {
  const accelerator = toAccelerator(keys);
  if (!accelerator) return false;
  const entry = { accelerator, action };
  wanted.set(accelerator, entry);
  return tryRegister(entry);
}

/** Gives a shortcut back to the system. */
export function unregisterShortcut(keys: string): void {
  const accelerator = toAccelerator(keys);
  if (!accelerator) return;
  wanted.delete(accelerator);
  if (globalShortcut.isRegistered(accelerator)) globalShortcut.unregister(accelerator);
}

/** Some systems drop shortcuts while asleep or locked; ask again on the way back. */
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
