/**
 * Atalhos de teclado escritos do jeito que as pessoas leem ("Ctrl + Alt + N"),
 * e se uma tecla apertada é esse atalho.
 */

export interface KeyPress {
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

const MODIFIERS: Record<string, keyof Omit<KeyPress, 'key'>> = {
  ctrl: 'ctrlKey',
  control: 'ctrlKey',
  alt: 'altKey',
  shift: 'shiftKey',
  cmd: 'metaKey',
  win: 'metaKey',
  meta: 'metaKey',
};

const KEY_NAMES: Record<string, string> = { espaço: ' ', espaco: ' ', space: ' ', enter: 'enter', esc: 'escape' };

const ACCELERATOR_MODIFIERS: Record<string, string> = {
  ctrl: 'Control',
  control: 'Control',
  alt: 'Alt',
  shift: 'Shift',
  cmd: 'Super',
  win: 'Super',
  meta: 'Super',
};

const ACCELERATOR_KEYS: Record<string, string> = { espaço: 'Space', espaco: 'Space', space: 'Space', enter: 'Enter' };

/**
 * O mesmo atalho no formato que o sistema operacional registra:
 * "Ctrl + Alt + P" → "Control+Alt+P". `null` quando não tem tecla, ou tem uma
 * tecla que não pode ser um atalho do sistema inteiro.
 */
export function toAccelerator(shortcut: string): string | null {
  const parts = shortcut
    .split('+')
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
  const keys = parts.filter((part) => !(part in ACCELERATOR_MODIFIERS));
  const [key] = keys;
  if (keys.length !== 1 || key === undefined) return null;

  const named = ACCELERATOR_KEYS[key] ?? (/^[a-z0-9]$/.test(key) || /^f([1-9]|1\d|2[0-4])$/.test(key) ? key.toUpperCase() : null);
  if (!named) return null;
  const modifiers = [...new Set(parts.filter((part) => part in ACCELERATOR_MODIFIERS).map((part) => ACCELERATOR_MODIFIERS[part]!))];
  // Uma tecla sozinha seria tirada de todos os outros programas.
  return modifiers.length > 0 ? [...modifiers, named].join('+') : null;
}

/**
 * O atalho que uma tecla apertada forma, do jeito que as pessoas leem
 * ("Ctrl + Alt + P"). `null` enquanto ainda não é um: só modificadores
 * apertados, ou uma tecla sem Ctrl nem Alt (que tiraria uma letra simples de
 * todos os outros programas).
 */
export function shortcutFromPress(press: KeyPress): string | null {
  const key = press.key.length === 1 ? press.key.toUpperCase() : /^F([1-9]|1\d|2[0-4])$/.test(press.key) ? press.key : null;
  if (!key || !/^[A-Z0-9]$|^F\d+$/.test(key)) return null;
  if (!press.ctrlKey && !press.altKey) return null;
  const parts = [press.ctrlKey ? 'Ctrl' : null, press.altKey ? 'Alt' : null, press.shiftKey ? 'Shift' : null, key];
  return parts.filter(Boolean).join(' + ');
}

export function matchesShortcut(press: KeyPress, shortcut: string): boolean {
  const parts = shortcut
    .split('+')
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
  const key = parts.find((part) => !(part in MODIFIERS));
  if (!key) return false;

  const wanted = new Set(parts.filter((part) => part in MODIFIERS).map((part) => MODIFIERS[part]));
  const modifiersMatch = (['ctrlKey', 'altKey', 'shiftKey', 'metaKey'] as const).every(
    (modifier) => press[modifier] === wanted.has(modifier),
  );
  return modifiersMatch && press.key.toLowerCase() === (KEY_NAMES[key] ?? key);
}
