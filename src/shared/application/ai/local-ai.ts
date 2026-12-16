import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { LocalAiDownloadProblem, LocalAiModel, LocalAiPurpose, LocalAiRound, LocalAiState } from '../../domain/model';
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

export type LocalAiActions = Pick<MaestroApi, 'chooseLocalAiFiles' | 'cancelLocalAi' | 'removeLocalAi' | 'testLocalAi' | 'downloadLocalAi'> & {
  /** Lê de novo o que está neste computador: quando o app abre, e depois de uma mudança. */
  refresh(): Promise<void>;
  /**
   * A voz pronta para ouvir: se o modelo dela falta, o app o baixa sozinho (uma
   * vez só, mesmo que peçam de vários lugares) e espera. Verdadeiro quando ele
   * está lá no fim.
   */
  voiceReady(): Promise<boolean>;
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
  /** O que está sendo baixado agora, por uso: quem pede de novo espera o mesmo. */
  const downloads = new Map<LocalAiPurpose, { promise: Promise<boolean>; controller: AbortController }>();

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

  /** Baixa o modelo de um uso, dizendo o andamento na tela; verdadeiro quando ele está lá no fim. */
  function download(purpose: LocalAiPurpose): Promise<boolean> {
    const going = downloads.get(purpose);
    if (going) return going.promise;
    const service = need();
    const controller = new AbortController();
    const setModel = (patch: (model: LocalAiModel) => LocalAiModel): void => change((state) => ({ ...state, [purpose]: patch(state[purpose]) }));
    const promise = (async () => {
      setModel(({ downloadProblem: _before, ...model }) => ({ ...model, downloading: 0 }));
      try {
        await service.download(purpose, (percent) => setModel((model) => ({ ...model, downloading: percent })), controller.signal);
        return true;
      } catch (error) {
        if (!isAbort(error) && !controller.signal.aborted) setModel((model) => ({ ...model, downloadProblem: downloadProblemOf(error) }));
        return false;
      } finally {
        setModel(({ downloading: _done, ...model }) => model);
        downloads.delete(purpose);
        await refresh().catch(() => undefined);
      }
    })();
    downloads.set(purpose, { promise, controller });
    return promise;
  }

  return {
    refresh,

    async downloadLocalAi(purpose) {
      await download(purpose);
    },

    async voiceReady() {
      if (!services.localAi) return false;
      if (read().localAi?.voice.model) return true;
      await refresh().catch(() => undefined);
      if (read().localAi?.voice.model) return true;
      return download('voice');
    },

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
      for (const going of downloads.values()) going.controller.abort();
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

/** O motivo que o serviço deu, nas palavras que a tela conhece; a rede, quando não deu nenhum. */
function downloadProblemOf(error: unknown): LocalAiDownloadProblem {
  const problem = (error as { problem?: unknown } | null)?.problem;
  return problem === 'no-space' || problem === 'wrong-file' ? problem : 'offline';
}

/** O último "Testar" fica com o modelo dele, enquanto esse mesmo modelo ainda estiver lá. */
function keepTest(before: LocalAiModel, now: LocalAiModel): LocalAiModel {
  const same = before.model && now.model && before.model.name === now.model.name && before.model.bytes === now.model.bytes;
  // Um download em andamento, ou o motivo de o último não ter dado certo, continua até o modelo chegar.
  const kept: LocalAiModel = {
    ...now,
    ...(before.downloading !== undefined ? { downloading: before.downloading } : {}),
    ...(before.downloadProblem && !now.model ? { downloadProblem: before.downloadProblem } : {}),
  };
  return same && before.test && !now.test ? { ...kept, test: before.test } : kept;
}
