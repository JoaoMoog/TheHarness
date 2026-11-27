import type { HarnessApi, Snapshot } from '../api';
import type { LocalAiModel, LocalAiRound, LocalAiState } from '../domain';
import { pairsToCheck } from '../rules/brain-ai';
import { applyPairVerdict } from '../state/brain';
import type { ChangeContext } from '../state/transitions';
import { gardenerOn, meaningOn, noteText } from './meaning';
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

const NOTHING: LocalAiState = { search: {}, gardener: {}, voice: {} };

export interface LocalAiRoundHost extends LocalAiHost {
  context(): ChangeContext;
  now(): Date;
}

/**
 * One round of the local AI while the computer rests: the notes new or
 * changed since the last time become vectors (the search by meaning), then
 * the gardener's model looks at pairs of notes, and each answer is applied
 * as it comes, each one with Desfazer. The signal stops it at once (the
 * person came back). Written once for the app and the prototype.
 */
export async function localAiRound(host: LocalAiRoundHost, signal: AbortSignal): Promise<void> {
  const { read, write, services } = host;
  const service = services.localAi;
  if (!service) return;
  if (meaningOn(read(), services)) {
    const active = read().brain.filter((note) => note.status === 'active').map(noteText);
    // What is not done now is done the next time the computer is idle.
    await service.index(active, signal).catch(() => undefined);
  }
  if (!gardenerOn(read(), services)) return;
  const round: LocalAiRound = { at: host.now().toISOString(), looked: 0, changed: 0 };
  try {
    for (const pair of pairsToCheck(read().brain, read().brainLog, round.at)) {
      if (signal.aborted) break;
      const verdict = await service.judgePair(noteText(pair.a), noteText(pair.b), signal).catch(() => null);
      if (!verdict) continue;
      round.looked += 1;
      const before = read();
      const after = applyPairVerdict(before, pair, verdict, host.context());
      if (after === before) continue;
      write(after);
      round.changed += 1;
    }
  } finally {
    // Ajustes says when it last worked, and what came of it.
    const snapshot = read();
    write({ ...snapshot, localAi: { ...(snapshot.localAi ?? NOTHING), lastRound: round } });
  }
}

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
    change((state) => ({
      ...state,
      search: keepTest(state.search, status.search),
      gardener: keepTest(state.gardener, status.gardener),
      voice: keepTest(state.voice, status.voice),
    }));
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
          // The voice has a process of its own: measured after the others, when its model is there.
          const voice = read().localAi?.voice.model && services.voice ? await services.voice.test(signal) : undefined;
          change((state) => ({
            ...state,
            search: tests.search ? { ...state.search, test: tests.search } : state.search,
            gardener: tests.gardener ? { ...state.gardener, test: tests.gardener } : state.gardener,
            voice: voice ? { ...state.voice, test: voice } : state.voice,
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
