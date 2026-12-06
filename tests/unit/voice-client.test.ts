import { fork } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { VoiceService } from '../../src/shared/application/ports';
import { VoiceClient, VoiceError } from '../../src/main/workers/voice/client';
import { createVoiceService } from '../../src/main/workers/voice/service';
import type { VoiceServiceOptions } from '../../src/main/workers/voice/service';
import type { ForkWorker } from '../../src/main/workers/worker-client';

/**
 * O processo da voz, visto pelo app: iniciado no primeiro pedido, um pedido
 * por vez, interrompido quando demora demais, quando a pessoa cancela e quando
 * ele cai. O de mentira é tests/fixtures/fake-voice.mjs.
 */

const FAKE = join(import.meta.dirname, '..', 'fixtures', 'fake-voice.mjs');
const children: ChildProcess[] = [];

afterEach(() => {
  for (const child of children.splice(0)) child.kill();
});

const forkFake =
  (env: NodeJS.ProcessEnv = {}): ForkWorker =>
  () => {
    // 'advanced' mantém os arrays tipados, como faz o processo à parte do Electron.
    const child = fork(FAKE, [], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'], serialization: 'advanced', env: { ...process.env, ...env } });
    children.push(child);
    return {
      post: (message) => {
        child.send(message);
      },
      onMessage: (listener) => {
        child.on('message', listener);
      },
      onExit: (listener) => {
        child.on('exit', (code) => listener(code));
      },
      kill: () => {
        child.kill();
      },
    };
  };

const sound = (length: number): Float32Array => Float32Array.from({ length }, (_, index) => (index % 4) / 8);
const problemOf = async (promise: Promise<unknown>): Promise<string> => {
  try {
    await promise;
    return 'no problem';
  } catch (error) {
    return error instanceof VoiceError ? error.problem : String(error);
  }
};

describe('o processo da voz', () => {
  it('diz olá, carrega um modelo e transforma som em texto, com o som chegando inteiro', async () => {
    const client = new VoiceClient(forkFake());
    expect(await client.start()).toEqual({ engine: 'fake', loadedFrom: [] });
    await client.request({ kind: 'load', modelPath: '/modelos/ggml-small-q8_0.bin' });
    expect(client.loadedModel).toBe('/modelos/ggml-small-q8_0.bin');
    const heard = await client.request({ kind: 'transcribe', samples: sound(16_000), language: 'pt', threads: 2 });
    expect(heard.text).toBe(`ouvi 16000 amostras, soma ${(16_000 * (0 + 1 + 2 + 3) / 4 / 8).toFixed(2)}`);
    client.stop();
    expect(client.running).toBe(false);
    expect(client.loadedModel).toBeUndefined();
  });

  it('um pedido por vez, em ordem', async () => {
    const client = new VoiceClient(forkFake());
    await client.request({ kind: 'load', modelPath: 'small.bin' });
    const both = await Promise.all([
      client.request({ kind: 'transcribe', samples: sound(100), language: 'pt', threads: 2 }),
      client.request({ kind: 'transcribe', samples: sound(200), language: 'pt', threads: 2 }),
    ]);
    expect(both.map((each) => each.text.split(',')[0])).toEqual(['ouvi 100 amostras', 'ouvi 200 amostras']);
  });

  it('um arquivo de modelo que não é modelo diz isso', async () => {
    const client = new VoiceClient(forkFake());
    expect(await problemOf(client.request({ kind: 'load', modelPath: '/modelos/broken.bin' }))).toBe('bad-file');
  });

  it('interrompe o processo quando demora demais, quando é cancelado e quando ele cai', async () => {
    const slow = new VoiceClient(forkFake(), { transcribeMs: 300 });
    await slow.request({ kind: 'load', modelPath: 'small.bin' });
    expect(await problemOf(slow.request({ kind: 'transcribe', samples: sound(7), language: 'pt', threads: 2 }))).toBe('timeout');
    expect(slow.running).toBe(false);

    const cancelled = new VoiceClient(forkFake());
    await cancelled.request({ kind: 'load', modelPath: 'small.bin' });
    const stop = new AbortController();
    const asked = cancelled.request({ kind: 'transcribe', samples: sound(7), language: 'pt', threads: 2 }, stop.signal);
    setTimeout(() => stop.abort(), 50);
    expect(await problemOf(asked)).toBe('stopped');
    expect(cancelled.running).toBe(false);

    const fallen = new VoiceClient(forkFake());
    await fallen.request({ kind: 'load', modelPath: 'small.bin' });
    expect(await problemOf(fallen.request({ kind: 'transcribe', samples: sound(13), language: 'pt', threads: 2 }))).toBe('crashed');
    expect(fallen.problem).toContain("the voice's process stopped by itself");
  });

  it('um processo que nunca diz olá é abandonado', async () => {
    const client = new VoiceClient(forkFake({ FAKE_VOICE_SILENT: '1' }), { helloMs: 300 });
    expect(await problemOf(client.start())).toBe('timeout');
    expect(client.running).toBe(false);
  });
});

describe('a voz no app', () => {
  const TEST_CLIP = join(import.meta.dirname, '..', '..', 'resources', 'voz', 'teste.wav');
  const MODEL = { path: '/modelos/ggml-small-q8_0.bin', bytes: 264_464_607 };
  const service = (options: Partial<VoiceServiceOptions> = {}): VoiceService =>
    createVoiceService({ model: async () => MODEL, fork: forkFake(), testClip: () => TEST_CLIP, freeBytes: () => 8e9, ...options });

  it('transforma o que foi dito em texto, carregando o modelo uma vez só', async () => {
    const voice = service();
    const signal = new AbortController().signal;
    const first = await voice.transcribe(sound(16_000), signal);
    expect(first).toMatchObject({ text: expect.stringContaining('ouvi 16000 amostras') });
    expect(await voice.transcribe(sound(8_000), signal)).toMatchObject({ text: expect.stringContaining('ouvi 8000 amostras') });
    voice.release();
  });

  it('diz o motivo, em vez de falhar: sem modelo de voz, sem memória suficiente, interrompido pela pessoa', async () => {
    const signal = new AbortController().signal;
    expect(await service({ model: async () => null }).transcribe(sound(100), signal)).toEqual({ problem: 'no-model' });
    expect(await service({ freeBytes: () => 1e9 }).transcribe(sound(100), signal)).toEqual({ problem: 'no-memory' });

    const voice = service();
    const stop = new AbortController();
    const asked = voice.transcribe(sound(7), stop.signal);
    setTimeout(() => stop.abort(), 200);
    expect(await asked).toEqual({ problem: 'stopped' });
    voice.release();
  });

  it('"Testar" carrega o modelo do zero e ouve a frase de teste, sem o microfone', async () => {
    const result = await service().test(new AbortController().signal);
    expect(result).toMatchObject({ ok: true });
    expect(result.loadSeconds).toBeGreaterThanOrEqual(0);
    expect(result.answerSeconds).toBeGreaterThanOrEqual(0);
  });

  it('libera o processo depois de um tempo sem nada para ouvir', async () => {
    let started = 0;
    const counting: ForkWorker = () => {
      started += 1;
      return forkFake()();
    };
    const voice = service({ fork: counting, idleMs: 100 });
    const signal = new AbortController().signal;
    await voice.transcribe(sound(100), signal);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await voice.transcribe(sound(100), signal);
    expect(started).toBe(2);
    voice.release();
  });
});
