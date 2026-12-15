import { emptyState } from './persisted';
import type { PersistedState } from './persisted';
import type { Store } from './engine';
import { dayOf } from '../domain/control/time-machine';
import type { RoomFrame } from '../domain/control/time-machine';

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
  /** A linha do tempo da Sala, só na memória. */
  const frames: RoomFrame[] = [];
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
    async appendTimeline(frame) {
      frames.push(frame);
    },
    async readTimeline(day) {
      const days = [...new Set(frames.map((frame) => dayOf(frame.at)))].sort();
      const chosen = day && days.includes(day) ? day : days.at(-1);
      if (!chosen) return { days: [], frames: [] };
      const before = frames.filter((frame) => dayOf(frame.at) < chosen).at(-1);
      return { days, day: chosen, frames: frames.filter((frame) => dayOf(frame.at) === chosen), ...(before ? { before } : {}) };
    },
  };
}
