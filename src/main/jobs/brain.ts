import { freemem } from 'node:os';
import { powerMonitor } from 'electron';
import { meetingAt } from '@shared/domain/calendar/calendar';
import { memoryToWork } from '@shared/domain/ai/local-ai';
import { data } from '../app/data';

/**
 * A vez do jardineiro: quando o computador está ocioso há algum tempo, e no
 * máximo uma vez por hora, o Cérebro é cuidado (arquivos conferidos, notas
 * promovidas, arquivadas ou juntadas, o diário e as páginas da pasta
 * arrumados). Ele nunca roda enquanto a pessoa trabalha: espera o computador
 * descansar.
 *
 * A IA local trabalha nessa mesma vez só quando, além disso, o computador está
 * na tomada, a pessoa não está em reunião (ocioso não é ausente: numa chamada
 * de vídeo o computador também fica ocioso) e há memória para os modelos dela.
 * Enquanto ela trabalha, se a pessoa voltar ou o computador passar para a
 * bateria, ela para na hora: o processo dela é encerrado e a memória volta.
 */

const LOOK_EVERY_MS = 60_000;
/** Ocioso por pelo menos este tempo, em segundos: a pessoa se afastou. */
const IDLE_FOR_S = 5 * 60;
/** No máximo uma vez neste intervalo. */
const AT_MOST_EVERY_MS = 60 * 60_000;
/** Enquanto a IA local trabalha: de quanto em quanto tempo olhar se a pessoa voltou. */
const WATCH_EVERY_MS = 2_000;
/** Ocioso por menos que isto, em segundos: a pessoa voltou. */
const BACK_S = 10;

export interface ThinkState {
  onBattery: boolean;
  inMeeting: boolean;
  /** A memória livre e o maior modelo que existe, em bytes. */
  freeBytes: number;
  modelBytes: number;
}

/** Verdadeiro quando a IA local pode trabalhar agora. */
export function mayThink(state: ThinkState): boolean {
  return !state.onBattery && !state.inMeeting && state.modelBytes > 0 && state.freeBytes >= memoryToWork(state.modelBytes);
}

/** O computador como está agora. */
function thinkStateNow(): ThinkState {
  const snapshot = data().getSnapshot();
  const models = [snapshot.localAi?.search.model?.bytes ?? 0, snapshot.localAi?.gardener.model?.bytes ?? 0];
  return {
    onBattery: powerMonitor.isOnBatteryPower(),
    inMeeting: Boolean(meetingAt(snapshot.meetings?.items ?? [], new Date())),
    freeBytes: freemem(),
    modelBytes: Math.max(...models),
  };
}

export interface TendOptions {
  tend?: (options: { signal: AbortSignal; localAi: boolean }) => Promise<void>;
  /** Há quanto tempo o computador está ocioso, em segundos. */
  idleSeconds?: () => number;
  /** Verdadeiro quando a IA local pode trabalhar agora. */
  localAiMayWork?: () => boolean;
  lookEveryMs?: number;
  watchEveryMs?: number;
  idleFor?: number;
  atMostEveryMs?: number;
}

export function tendWhenIdle(options: TendOptions = {}): () => void {
  const tend = options.tend ?? ((round) => data().tendBrain(round));
  const idleSeconds = options.idleSeconds ?? (() => powerMonitor.getSystemIdleTime());
  const localAiMayWork =
    options.localAiMayWork ??
    (() => {
      try {
        return mayThink(thinkStateNow());
      } catch {
        // Não deu para ler o estado do computador: as regras trabalham sozinhas, como sempre.
        return false;
      }
    });
  let last = 0;
  let running = false;
  const timer = setInterval(() => {
    if (running || Date.now() - last < (options.atMostEveryMs ?? AT_MOST_EVERY_MS)) return;
    if (idleSeconds() < (options.idleFor ?? IDLE_FOR_S)) return;
    running = true;
    last = Date.now();
    const controller = new AbortController();
    const localAi = localAiMayWork();
    // A pessoa voltou, ou o computador passou para a bateria: a IA local para na hora.
    const watch = localAi
      ? setInterval(() => {
          if (idleSeconds() < BACK_S || !localAiMayWork()) controller.abort();
        }, options.watchEveryMs ?? WATCH_EVERY_MS)
      : undefined;
    void tend({ signal: controller.signal, localAi })
      .catch(() => undefined)
      .finally(() => {
        clearInterval(watch);
        running = false;
      });
  }, options.lookEveryMs ?? LOOK_EVERY_MS);
  return () => clearInterval(timer);
}
