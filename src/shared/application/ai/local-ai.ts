import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { LocalAiModel, LocalAiRound, LocalAiState } from '../../domain/model';
import { pairsToCheck } from '../../domain/brain/brain-ai';
import { applyPairVerdict } from '../../domain/brain/brain-state';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { gardenerOn, meaningOn, noteText } from '../brain/meaning';
import { NotAvailableError, isAbort } from '../ports';
import type { LocalAiService, Services } from '../ports';

/**
 * A IA local, do jeito que as telas a veem: o que está neste computador, trazer
 * os arquivos dela ("Escolher arquivos"), liberar o disco e o "Testar". Escrito
 * uma vez só para o app e o protótipo; o trabalho em si é do serviço (o
 * processo principal no app, um de mentira no protótipo).
 */

export interface LocalAiHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  services: Services;
}

export type LocalAiActions = Pick<MaestroApi, 'chooseLocalAiFiles' | 'cancelLocalAi' | 'removeLocalAi' | 'testLocalAi'> & {
  /** Lê de novo o que está neste computador: quando o app abre, e depois de uma mudança. */
  refresh(): Promise<void>;
};

const NOTHING: LocalAiState = { search: {}, gardener: {}, voice: {} };

export interface LocalAiRoundHost extends LocalAiHost {
  context(): ChangeContext;
  now(): Date;
}

/**
 * Uma rodada da IA local enquanto o computador descansa: as notas novas ou
 * mudadas desde a última vez viram vetores (a busca pelo sentido), depois o
 * modelo do jardineiro olha pares de notas, e cada resposta é aplicada assim
 * que chega, cada uma com Desfazer. O sinal a para na hora (a pessoa voltou).
 * Escrito uma vez só para o app e o protótipo.
 */
export async function localAiRound(host: LocalAiRoundHost, signal: AbortSignal): Promise<void> {
  const { read, write, services } = host;
  const service = services.localAi;
  if (!service) return;
  if (meaningOn(read(), services)) {
    const active = read().brain.filter((note) => note.status === 'active').map(noteText);
    // O que não for feito agora é feito na próxima vez que o computador ficar parado.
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
    // Ajustes diz quando ela trabalhou pela última vez, e o que saiu disso.
    const snapshot = read();
    write({ ...snapshot, localAi: { ...(snapshot.localAi ?? NOTHING), lastRound: round } });
  }
}

export function localAiActions(host: LocalAiHost): LocalAiActions {
  const { read, write, services } = host;
  /** A conferência ou o "Testar" em andamento: um de cada vez, e qualquer um pode ser parado. */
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

  /** Roda um trabalho de cada vez; pará-lo não é um erro. */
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
          // A voz tem um processo à parte: medida depois dos outros, quando o modelo dela está lá.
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

/** O último "Testar" fica com o modelo dele, enquanto esse mesmo modelo ainda estiver lá. */
function keepTest(before: LocalAiModel, now: LocalAiModel): LocalAiModel {
  const same = before.model && now.model && before.model.name === now.model.name && before.model.bytes === now.model.bytes;
  return same && before.test && !now.test ? { ...now, test: before.test } : now;
}
