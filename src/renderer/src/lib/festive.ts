import { useCallback, useSyncExternalStore } from 'react';
import { resolveFestive } from '@shared/domain/settings/festive';
import type { FestiveTheme } from '@shared/domain/settings/festive';

/**
 * O enfeite escolhido (Ajustes › Enfeites), guardado neste computador e escrito
 * como `data-festive` na raiz da página: a folha de estilos veste o resto (a
 * neve, as luzinhas, o gorro, os botões). Sem escolha, vale o da data.
 */

const STORAGE_KEY = 'maestro-enfeites';
const CHANGED = 'maestro-enfeites-changed';

/** A escolha desta sessão, para quando o armazenamento está bloqueado. */
let sessionChoice: string | null = null;

function stored(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? sessionChoice;
  } catch {
    return sessionChoice;
  }
}

export function readFestive(): FestiveTheme {
  return resolveFestive(stored(), new Date());
}

export function applyFestive(theme: FestiveTheme): void {
  const root = document.documentElement;
  if (theme === 'none') root.removeAttribute('data-festive');
  else root.setAttribute('data-festive', theme);
}

export function storeFestive(theme: FestiveTheme): void {
  sessionChoice = theme;
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // O armazenamento pode estar bloqueado; o enfeite ainda vale nesta sessão.
  }
  applyFestive(theme);
  window.dispatchEvent(new Event(CHANGED));
}

function subscribe(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent): void => {
    if (event.key === STORAGE_KEY) {
      applyFestive(readFestive());
      onChange();
    }
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(CHANGED, onChange);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(CHANGED, onChange);
  };
}

export function useFestive(): [FestiveTheme, (theme: FestiveTheme) => void] {
  const theme = useSyncExternalStore(subscribe, readFestive, readFestive);
  const choose = useCallback((next: FestiveTheme) => storeFestive(next), []);
  return [theme, choose];
}
