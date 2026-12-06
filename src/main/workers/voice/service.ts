import { freemem } from 'node:os';
import { readFile } from 'node:fs/promises';
import type { HeardProblem, LocalAiEngineProblem, LocalAiTest } from '@shared/domain/model';
import type { VoiceService } from '@shared/application/ports';
import { readWav } from '@shared/domain/checkin/voice';
import type { ForkWorker } from '../worker-client';
import { VoiceClient, VoiceError } from './client';

/**
 * A voz no processo principal: acha o modelo de voz, mantém o processo dele de
 * pé enquanto uma conversa continua (carregar leva um ou dois segundos), e o
 * solta um pouco depois. Nada do que ela ouve é escrito em lugar nenhum.
 */

export interface VoiceServiceOptions {
  /** O modelo de voz a usar, como os arquivos da IA local o têm; null quando não há nenhum. */
  model: () => Promise<{ path: string; bytes: number } | null>;
  fork: ForkWorker;
  /** A frase curta falada do "Testar" (resources/voz/teste.wav). */
  testClip: () => string;
  /** Núcleos para transformar fala em texto. */
  threads?: number;
  /** Quanto tempo o processo fica de pé sem nada para ouvir. */
  idleMs?: number;
  /** Memória livre, em bytes (a do sistema, por padrão). */
  freeBytes?: () => number;
  now?: () => Date;
}

/** Dois minutos sem nada para ouvir, e o processo (e a memória dele) vai embora. */
const IDLE_MS = 2 * 60_000;
/** Memória que sobra para todo o resto enquanto o modelo está carregado. */
const SPARE_BYTES = 1024 ** 3;

/** Metade dos núcleos, de 2 a 4: a pessoa está esperando, mas a janela precisa continuar fluida. */
export function voiceThreads(cores: number): number {
  return Math.max(2, Math.min(4, Math.floor(cores / 2)));
}

export function createVoiceService(options: VoiceServiceOptions): VoiceService {
  const client = new VoiceClient(options.fork);
  const threads = options.threads ?? 2;
  const now = options.now ?? (() => new Date());
  let idle: ReturnType<typeof setTimeout> | undefined;

  function rest(): void {
    clearTimeout(idle);
    idle = setTimeout(() => client.stop(), options.idleMs ?? IDLE_MS);
    idle.unref?.();
  }

  /** O modelo carregado, uma vez: as respostas da conversa vêm uma atrás da outra. Null quando não há modelo de voz aqui. */
  async function ready(signal: AbortSignal): Promise<{ seconds: number } | null> {
    const model = await options.model();
    if (!model) return null;
    if (client.loadedModel === model.path) return { seconds: 0 };
    const free = (options.freeBytes ?? freemem)();
    if (free < model.bytes + SPARE_BYTES) throw new VoiceError('no-memory', `${Math.round(free / 1e6)} MB free`);
    return client.request({ kind: 'load', modelPath: model.path }, signal);
  }

  return {
    async warm(signal) {
      await ready(signal);
      rest();
    },

    async transcribe(samples, signal) {
      try {
        if (!(await ready(signal))) return { problem: 'no-model' };
        const heard = await client.request({ kind: 'transcribe', samples, language: 'pt', threads }, signal);
        return { text: heard.text, seconds: heard.seconds };
      } catch (error) {
        return { problem: signal.aborted ? 'stopped' : heardProblemOf(error) };
      } finally {
        rest();
      }
    },

    async test(signal) {
      const at = now().toISOString();
      const stop = (): void => client.stop();
      signal.addEventListener('abort', stop, { once: true });
      try {
        // Carregado do zero, para que o tempo que isso leva também seja medido.
        client.stop();
        const loaded = await ready(signal);
        if (!loaded) return { at, ok: false, problem: 'bad-file' };
        const { samples } = readWav(new Uint8Array(await readFile(options.testClip())));
        const heard = await client.request({ kind: 'transcribe', samples, language: 'pt', threads }, signal);
        return { at, ok: true, loadSeconds: rounded(loaded.seconds), answerSeconds: rounded(heard.seconds) } satisfies LocalAiTest;
      } catch (error) {
        if (signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
        return { at, ok: false, problem: problemOf(error) };
      } finally {
        signal.removeEventListener('abort', stop);
        client.stop();
      }
    },

    release() {
      clearTimeout(idle);
      client.stop();
    },
  };
}

const rounded = (value: number): number => Math.round(value * 10) / 10;

/** Por que o que foi dito não virou texto. */
function heardProblemOf(error: unknown): HeardProblem {
  return error instanceof VoiceError && error.problem === 'stopped' ? 'stopped' : problemOf(error);
}

/** O que deu errado, nas poucas palavras que as telas conhecem. */
function problemOf(error: unknown): LocalAiEngineProblem {
  if (!(error instanceof VoiceError)) return 'crashed';
  switch (error.problem) {
    case 'missing-runtime':
    case 'no-memory':
    case 'bad-file':
    case 'timeout':
      return error.problem;
    case 'not-loaded':
      return 'bad-file';
    default:
      return 'crashed';
  }
}
