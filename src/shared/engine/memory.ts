import { emptyState } from './persisted';
import type { PersistedState } from './persisted';
import type { Store } from './engine';

/**
 * Um armazenamento que guarda as coisas só enquanto a página está aberta. A
 * versão do app no navegador o usa, e os testes também.
 */
export interface MemoryStore extends Store {
  /** O que foi guardado por último. */
  readonly state: PersistedState;
  /** Quantas vezes algo foi guardado. */
  readonly saves: number;
}

export function createMemoryStore(initial: PersistedState = emptyState()): MemoryStore {
  let state = initial;
  let saves = 0;
  return {
    get state() {
      return state;
    },
    get saves() {
      return saves;
    },
    async load() {
      return { state, problems: [] };
    },
    async save(next) {
      state = next;
      saves += 1;
    },
  };
}
