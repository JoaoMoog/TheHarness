import { freemem } from 'node:os';
import { readFile } from 'node:fs/promises';
import type { HeardProblem, LocalAiEngineProblem, LocalAiTest } from '@shared/domain';
import type { VoiceService } from '@shared/engine/services';
import { readWav } from '@shared/rules/voice';
import type { ForkWorker } from '../worker-client';
import { VoiceClient, VoiceError } from './client';

/**
 * The voice in the main process: finds the speech model, keeps its process up
 * while a conversation goes on (loading takes a second or two), and lets it
 * go a little after. Nothing it hears is written anywhere.
 */

export interface VoiceServiceOptions {
  /** The speech model to use, as the local AI's files have it; null when there is none. */
  model: () => Promise<{ path: string; bytes: number } | null>;
  fork: ForkWorker;
  /** The short spoken sentence of "Testar" (resources/voz/teste.wav). */
  testClip: () => string;
  /** Cores for turning speech into text. */
  threads?: number;
  /** How long the process stays up with nothing to hear. */
  idleMs?: number;
  /** Free memory, in bytes (the system's, by default). */
  freeBytes?: () => number;
  now?: () => Date;
}

/** Two minutes with nothing to hear, and the process (and its memory) goes. */
const IDLE_MS = 2 * 60_000;
/** Memory left for everything else while the model is loaded. */
const SPARE_BYTES = 1024 ** 3;

/** Half the cores, from 2 to 4: the person is waiting, but the window must stay smooth. */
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

  /** The model loaded, once: the conversation's answers come one after another. Null when there is no speech model here. */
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
        // Loaded afresh, so the time it takes is measured too.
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

/** Why what was said did not become text. */
function heardProblemOf(error: unknown): HeardProblem {
  return error instanceof VoiceError && error.problem === 'stopped' ? 'stopped' : problemOf(error);
}

/** What went wrong, in the few words the screens know. */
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
