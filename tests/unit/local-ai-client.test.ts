import { fork } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LocalAiClient } from '../../src/main/workers/local-ai/client';
import type { ForkWorker } from '../../src/main/workers/local-ai/client';
import type { LocalAiHello } from '../../src/main/workers/local-ai/protocol';

/**
 * O lado do app no processo da IA local, contra um processo de mentira
 * (tests/fixtures/fake-local-ai.mjs) que fala o mesmo protocolo.
 */

const FAKE = join(import.meta.dirname, '..', 'fixtures', 'fake-local-ai.mjs');
const children: ChildProcess[] = [];

afterEach(() => {
  for (const child of children.splice(0)) child.kill();
});

function forkFake(env: Record<string, string> = {}): ForkWorker {
  return () => {
    const child = fork(FAKE, [], { env: { ...process.env, ...env }, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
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
}

const exited = (child: ChildProcess): Promise<void> =>
  child.exitCode !== null || child.signalCode !== null ? Promise.resolve() : new Promise((resolve) => child.once('exit', () => resolve()));

type FakeHello = LocalAiHello & { pid: number };

describe('o cliente da IA local', () => {
  it('inicia o processo uma vez só, e repassa os pedidos e as respostas', async () => {
    const client = new LocalAiClient(forkFake());
    const hello = (await client.start()) as FakeHello;
    expect(hello.engine).toBe('fake');
    expect(await client.start()).toBe(await client.start());

    await client.request({ kind: 'load', purpose: 'search', modelPath: '/modelos/busca.gguf', contextSize: 512 });
    expect(client.loaded('search')).toBe('/modelos/busca.gguf');
    expect(await client.request({ kind: 'embed', texts: ['abc', 'de'] })).toEqual({ vectors: [[3, 1], [2, 1]] });
    const asked = await client.request({ kind: 'ask', system: '', prompt: 'oi', schema: {}, maxTokens: 8 });
    expect(asked.answer).toEqual({ echo: 'oi' });
    await client.request({ kind: 'unload', purpose: 'search' });
    expect(client.loaded('search')).toBeUndefined();
    expect(children).toHaveLength(1);
    client.stop();
  });

  it('envia um pedido por vez, em ordem', async () => {
    const client = new LocalAiClient(forkFake());
    const answers = await Promise.all(
      ['um', 'dois', 'três'].map((prompt) => client.request({ kind: 'ask', system: '', prompt, schema: {}, maxTokens: 8 })),
    );
    expect(answers.map((each) => (each.answer as { echo: string }).echo)).toEqual(['um', 'dois', 'três']);
    client.stop();
  });

  it('para um processo que demora demais, e inicia um novo para o próximo pedido', async () => {
    const client = new LocalAiClient(forkFake(), { askMs: 300 });
    await client.request({ kind: 'load', purpose: 'gardener', modelPath: '/modelos/ia.gguf', contextSize: 1024 });
    const first = children[0]!;
    await expect(client.request({ kind: 'ask', system: '', prompt: 'slow', schema: {}, maxTokens: 8 })).rejects.toMatchObject({ problem: 'timeout' });
    await exited(first);
    expect(client.running).toBe(false);
    // O modelo foi junto com o processo: quem pedir em seguida carrega de novo.
    expect(client.loaded('gardener')).toBeUndefined();

    const asked = await client.request({ kind: 'ask', system: '', prompt: 'de novo', schema: {}, maxTokens: 8 });
    expect(asked.answer).toEqual({ echo: 'de novo' });
    expect(children).toHaveLength(2);
    client.stop();
  });

  it('cancelar para o pedido em andamento junto com o processo; um que esperava só sai da fila', async () => {
    const client = new LocalAiClient(forkFake());
    await client.start();
    const first = children[0]!;
    const running = new AbortController();
    const waiting = new AbortController();
    const slow = client.request({ kind: 'ask', system: '', prompt: 'slow', schema: {}, maxTokens: 8 }, running.signal);
    const next = client.request({ kind: 'ask', system: '', prompt: 'depois', schema: {}, maxTokens: 8 }, waiting.signal);
    waiting.abort();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(client.running).toBe(true);
    running.abort();
    await expect(slow).rejects.toMatchObject({ problem: 'stopped' });
    await expect(next).rejects.toMatchObject({ problem: 'stopped' });
    await exited(first);
    expect(client.running).toBe(false);
  });

  it('um processo que para sozinho faz falhar o que esperava, e o próximo pedido inicia um novo', async () => {
    const client = new LocalAiClient(forkFake());
    await expect(client.request({ kind: 'ask', system: '', prompt: 'crash', schema: {}, maxTokens: 8 })).rejects.toMatchObject({ problem: 'crashed' });
    expect(client.problem).toMatch(/stopped by itself/);
    const asked = await client.request({ kind: 'ask', system: '', prompt: 'voltei', schema: {}, maxTokens: 8 });
    expect(asked.answer).toEqual({ echo: 'voltei' });
    client.stop();
  });

  it('repassa o motivo que o processo dá, e desiste de um que nunca diz olá', async () => {
    const client = new LocalAiClient(forkFake());
    await expect(
      client.request({ kind: 'load', purpose: 'gardener', modelPath: '/modelos/broken.gguf', contextSize: 1024 }),
    ).rejects.toMatchObject({ problem: 'bad-file', detail: 'not a model' });
    expect(client.loaded('gardener')).toBeUndefined();
    client.stop();

    const silent = new LocalAiClient(forkFake({ FAKE_LOCAL_AI_SILENT: '1' }), { helloMs: 300 });
    await expect(silent.start()).rejects.toMatchObject({ problem: 'timeout' });
    await exited(children.at(-1)!);
    expect(silent.running).toBe(false);
  });
});
