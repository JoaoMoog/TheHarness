/**
 * Keyboard shortcuts written the way people read them ("Ctrl + Alt + N"),
 * and whether a key press is that shortcut.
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
