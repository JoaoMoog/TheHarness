import { useCallback, useSyncExternalStore } from 'react';
import { DEFAULT_LAYOUT, normalizeLayout } from '@shared/domain/control/layout';
import type { RoomLayout } from '@shared/domain/control/layout';

/**
 * "Sala do meu jeito", guardado neste computador: quais blocos da Sala
 * aparecem e em que ordem. Como o recolhido de "Minhas tarefas", vale também
 * para outra janela aberta do app.
 */

const STORAGE_KEY = 'maestro-sala-do-meu-jeito';
const CHANGED = 'maestro-sala-do-meu-jeito-changed';

/** O que vale nesta sessão, para quando o armazenamento está bloqueado. */
let current: RoomLayout | undefined;

function read(): RoomLayout {
  if (current) return current;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    current = stored ? normalizeLayout(JSON.parse(stored)) : DEFAULT_LAYOUT;
  } catch {
    current = DEFAULT_LAYOUT;
  }
  return current;
}

function write(next: RoomLayout): void {
  current = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // O armazenamento pode estar bloqueado; o jeito escolhido ainda vale nesta sessão.
  }
  window.dispatchEvent(new Event(CHANGED));
}

function subscribe(onChange: () => void): () => void {
  const fromOtherWindow = (event: StorageEvent): void => {
    if (event.key !== STORAGE_KEY) return;
    current = undefined;
    onChange();
  };
  window.addEventListener(CHANGED, onChange);
  window.addEventListener('storage', fromOtherWindow);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener('storage', fromOtherWindow);
  };
}

/** O jeito da Sala, e como mudá-lo: `change` recebe o jeito de agora e devolve o novo. */
export function useRoomLayout(): [RoomLayout, (change: (layout: RoomLayout) => RoomLayout) => void] {
  const layout = useSyncExternalStore(subscribe, read, () => DEFAULT_LAYOUT);
  const change = useCallback((next: (layout: RoomLayout) => RoomLayout) => write(next(read())), []);
  return [layout, change];
}

/** O jeito de agora, para levar a outro computador. */
export const currentRoomLayout = (): RoomLayout => read();

/** Põe um jeito que veio de outro computador (o que não servir volta ao padrão). */
export function replaceRoomLayout(value: unknown): void {
  write(normalizeLayout(value));
}
