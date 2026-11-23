import { emptyState } from './persisted';
import type { PersistedState } from './persisted';
import type { Store } from './engine';

/**
 * A store that keeps things only while the page is open. The browser version
 * of the app uses it, and so do the tests.
 */
export interface MemoryStore extends Store {
  /** What was last kept. */
  readonly state: PersistedState;
  /** How many times something was kept. */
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
