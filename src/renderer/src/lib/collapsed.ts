import { useCallback, useSyncExternalStore } from 'react';

/**
 * Os grupos recolhidos da árvore de "Minhas tarefas" (uma Iniciativa, um Épico,
 * um card da pessoa com filhos). Guardados no computador, para a árvore abrir
 * do jeito que a pessoa deixou, e iguais no painel da Sala e na janela maior:
 * recolher num lugar recolhe no outro.
 */

const STORAGE_KEY = 'maestro-minhas-tarefas-recolhidos';
const CHANGED = 'maestro-minhas-tarefas-recolhidos-changed';
const EMPTY: ReadonlySet<string> = new Set();

/** O que vale nesta sessão, para quando o armazenamento está bloqueado. */
let current: ReadonlySet<string> | undefined;

function read(): ReadonlySet<string> {
  if (current) return current;
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    current = Array.isArray(stored) ? new Set(stored.filter((each): each is string => typeof each === 'string')) : EMPTY;
  } catch {
    current = EMPTY;
  }
  return current;
}

function write(next: ReadonlySet<string>): void {
  current = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...next]));
  } catch {
    // O armazenamento pode estar bloqueado; o recolhido ainda vale nesta sessão.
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

export interface Collapsed {
  /** As chaves das linhas recolhidas. */
  keys: ReadonlySet<string>;
  /** Recolhe uma linha aberta, ou abre uma recolhida. */
  toggle: (key: string) => void;
  /** Recolhe estas linhas todas (ou, com `false`, abre todas). */
  setAll: (keys: readonly string[], collapsed: boolean) => void;
}

export function useCollapsed(): Collapsed {
  const keys = useSyncExternalStore(subscribe, read, () => EMPTY);
  const toggle = useCallback((key: string) => {
    const next = new Set(read());
    if (next.has(key)) next.delete(key);
    else next.add(key);
    write(next);
  }, []);
  const setAll = useCallback((all: readonly string[], collapsed: boolean) => {
    const next = new Set(read());
    for (const key of all) {
      if (collapsed) next.add(key);
      else next.delete(key);
    }
    write(next);
  }, []);
  return { keys, toggle, setAll };
}
