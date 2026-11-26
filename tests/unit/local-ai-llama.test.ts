import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WorkError, normalized, openLlama } from '../../src/main/local-ai/llama';
import type { LlamaWork } from '../../src/main/local-ai/llama';

/**
 * The local AI's engine, for real: node-llama-cpp's native part on this
 * machine (Linux here, Windows on the Windows run), with the tiny model made by
 * scripts/make-tiny-gguf.py. Its weights are random, so these tests check the
 * shape of what comes back, never what it says.
 */

const TINY = join(import.meta.dirname, '..', 'fixtures', 'tiny.gguf');
/** Regenerating the tiny model on purpose changes this; by accident, the test says so. */
const TINY_SHA256 = 'eddb8b702549501a21833f6a8ffa87093a6df1eaca51730db1e325e21e561ea7';

const RELATION = {
  type: 'object',
  properties: {
    relation: { enum: ['same', 'refines', 'compatible', 'contradicts', 'unrelated'] },
    sure: { type: 'boolean' },
  },
};

let work: LlamaWork;

beforeAll(() => {
  work = openLlama({ threads: 2 });
});

afterAll(async () => {
  await work.dispose();
});

describe('the local AI engine', () => {
  it('uses the tiny model the repository keeps', async () => {
    const bytes = await readFile(TINY);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(TINY_SHA256);
  });

  it('starts, and says which version and where its native files came from', async () => {
    const hello = await work.hello();
    expect(hello.engine).toBe('3.22.4');
    expect(hello.threads).toBe(2);
    expect(hello.loadedFrom.some((file) => file.includes('llama-addon.node'))).toBe(true);
  }, 60_000);

  it('answers in the asked JSON shape, and each question starts from nothing', async () => {
    const loaded = await work.load('gardener', TINY, 1024);
    expect(loaded).toMatchObject({ purpose: 'gardener', contextSize: 1024 });
    for (const prompt of ['Nota A: cai às 22h. Nota B: para às 22h.', 'Outra pergunta, sem nada da anterior.']) {
      const asked = await work.ask({ system: 'Responda só com o JSON pedido.', prompt, schema: RELATION, maxTokens: 64 });
      const answer = asked.answer as { relation: string; sure: boolean };
      expect(['same', 'refines', 'compatible', 'contradicts', 'unrelated']).toContain(answer.relation);
      expect(typeof answer.sure).toBe('boolean');
      expect(asked.tokens).toBeGreaterThan(0);
    }
    // Loading the same file again does nothing.
    expect((await work.load('gardener', TINY, 1024)).seconds).toBe(0);
  }, 60_000);

  it('turns texts into vectors of length 1, in order', async () => {
    await work.load('search', TINY, 512);
    const vectors = await work.embed(['Todo PDF do Portal é gerado no portal-api.', 'A homologação cai às 22h.', 'x'.repeat(5000)]);
    expect(vectors).toHaveLength(3);
    for (const vector of vectors) {
      expect(vector).toHaveLength(64);
      expect(vector.every(Number.isFinite)).toBe(true);
      expect(Math.hypot(...vector)).toBeCloseTo(1, 5);
    }
  }, 60_000);

  it('says the model is not loaded, and that a file is not a model', async () => {
    await work.unload('gardener');
    await expect(work.ask({ system: '', prompt: 'oi', schema: RELATION, maxTokens: 8 })).rejects.toMatchObject({ problem: 'not-loaded' });
    await work.unload('search');
    await expect(work.embed(['oi'])).rejects.toBeInstanceOf(WorkError);

    const folder = await mkdtemp(join(tmpdir(), 'harness-model-'));
    const notAModel = join(folder, 'nao-e-modelo.gguf');
    await writeFile(notAModel, 'isto não é um modelo');
    await expect(work.load('gardener', notAModel, 1024)).rejects.toMatchObject({ problem: 'bad-file' });
    await expect(work.load('search', join(folder, 'sumiu.gguf'), 512)).rejects.toMatchObject({ problem: 'bad-file' });
  }, 60_000);
});

describe('vectors', () => {
  it('have length 1, and a zero vector stays zero', () => {
    expect(normalized([3, 4])).toEqual([0.6, 0.8]);
    expect(normalized([0, 0])).toEqual([0, 0]);
  });
});
