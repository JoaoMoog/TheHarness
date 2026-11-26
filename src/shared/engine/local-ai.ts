import type { HarnessApi, Snapshot } from '../api';
import type { LocalAiModel, LocalAiState } from '../domain';
import { NotAvailableError, isAbort } from './services';
import type { LocalAiService, Services } from './services';

/**
 * The local AI, as the screens see it: what is on this computer, bringing its
 * files in ("Escolher arquivos"), freeing the disk, and "Testar". Written once
 * for the app and the prototype; the work itself is the service's (the main
 * process in the app, a stand-in in the prototype).
 */

export interface LocalAiHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  services: Services;
}

export type LocalAiActions = Pick<HarnessApi, 'chooseLocalAiFiles' | 'cancelLocalAi' | 'removeLocalAi' | 'testLocalAi'> & {
  /** Reads again what is on this computer: when the app starts, and after a change. */
  refresh(): Promise<void>;
};

const NOTHING: LocalAiState = { search: {}, gardener: {} };

export function localAiActions(host: LocalAiHost): LocalAiActions {
  const { read, write, services } = host;
  /** The check or the "Testar" under way: one at a time, and either can be stopped. */
  let working: AbortController | null = null;

  const need = (): LocalAiService => {
    if (!services.localAi) throw new NotAvailableError('localAi');
    return services.localAi;
  };

  function change(next: (state: LocalAiState) => LocalAiState): void {
    const snapshot = read();
    write({ ...snapshot, localAi: next(snapshot.localAi ?? NOTHING) });
  }

  async function refresh(): Promise<void> {
    const service = services.localAi;
    if (!service) return;
    const status = await service.status();
    change((state) => ({ ...state, search: keepTest(state.search, status.search), gardener: keepTest(state.gardener, status.gardener) }));
  }

  /** Runs one piece of work at a time; stopping it is not an error. */
  async function alone(work: (signal: AbortSignal) => Promise<void>): Promise<void> {
    if (working) return;
    const controller = new AbortController();
    working = controller;
    try {
      await work(controller.signal);
    } catch (error) {
      if (!isAbort(error)) throw error;
    } finally {
      working = null;
    }
  }

  return {
    refresh,

    async chooseLocalAiFiles() {
      const service = need();
      await alone(async (signal) => {
        try {
          const choice = await service.choose((percent) => change((state) => ({ ...state, checking: percent })), signal);
          if (choice) change((state) => ({ ...state, chosen: choice }));
        } finally {
          change(({ checking: _done, ...state }) => state);
          await refresh();
        }
      });
    },

    async cancelLocalAi() {
      working?.abort();
    },

    async removeLocalAi(purpose) {
      const service = need();
      await service.remove(purpose);
      change((state) => ({ ...state, [purpose]: {} }));
      await refresh();
    },

    async testLocalAi() {
      const service = need();
      await alone(async (signal) => {
        change((state) => ({ ...state, testing: true }));
        try {
          const tests = await service.test(signal);
          change((state) => ({
            ...state,
            search: tests.search ? { ...state.search, test: tests.search } : state.search,
            gardener: tests.gardener ? { ...state.gardener, test: tests.gardener } : state.gardener,
          }));
        } finally {
          change(({ testing: _done, ...state }) => state);
        }
      });
    },
  };
}

/** The last "Testar" stays with its model, as long as that same model is still there. */
function keepTest(before: LocalAiModel, now: LocalAiModel): LocalAiModel {
  const same = before.model && now.model && before.model.name === now.model.name && before.model.bytes === now.model.bytes;
  return same && before.test && !now.test ? { ...now, test: before.test } : now;
}
