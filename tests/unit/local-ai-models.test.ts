import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CATALOG, importModelFiles, modelHere, removeModels } from '../../src/main/local-ai/models';
import type { ModelCatalog, ModelPin } from '../../src/main/local-ai/models';

/**
 * Bringing the local AI's files in: recognized by their contents, checked
 * while copied, parts joined in order, and the problems named back.
 */

const sha = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');

/** Made-up "models": a GGUF header and some bytes, small enough for a test. */
function bytesOf(seed: number, size: number): Buffer {
  const bytes = Buffer.alloc(size);
  bytes.write('GGUF', 0, 'latin1');
  for (let index = 4; index < size; index += 1) bytes[index] = (index * 31 + seed * 7) % 251;
  return bytes;
}

const SEARCH = bytesOf(1, 3000);
const SMALL = bytesOf(2, 5000);
const BIG = bytesOf(3, 9000);
const BIG_PARTS = [BIG.subarray(0, 4000), BIG.subarray(4000, 8000), BIG.subarray(8000)];

function pin(id: string, purpose: ModelPin['purpose'], name: string, bytes: Buffer, parts: Buffer[] = [bytes]): ModelPin {
  return {
    id,
    purpose,
    name,
    file: `${id}.gguf`,
    bytes: bytes.length,
    sha256: sha(bytes),
    parts: parts.map((part) => ({ bytes: part.length, sha256: sha(part) })),
    contextSize: 512,
    source: { repo: `teste/${id}`, revision: 'abc', license: 'Apache-2.0' },
  };
}

const CATALOG_FOR_TESTS: ModelCatalog = {
  partBytes: 4000,
  models: [pin('busca', 'search', 'Busca', SEARCH), pin('pequeno', 'gardener', 'Pequeno', SMALL), pin('grande', 'gardener', 'Grande', BIG, BIG_PARTS)],
};

async function folders(): Promise<{ from: string; dir: string }> {
  const root = await mkdtemp(join(tmpdir(), 'harness-ia-local-'));
  return { from: join(root, 'baixados'), dir: join(root, 'ia-local') };
}

async function files(folder: string, named: Record<string, Buffer>): Promise<string[]> {
  const { mkdir } = await import('node:fs/promises');
  await mkdir(folder, { recursive: true });
  return Promise.all(
    Object.entries(named).map(async ([name, bytes]) => {
      const path = join(folder, name);
      await writeFile(path, bytes);
      return path;
    }),
  );
}

const options = (dir: string) => ({ dir, catalog: CATALOG_FOR_TESTS, freeBytes: async () => 1e12 });

describe('the local AI catalog', () => {
  it('pins each real file: its size, its fingerprint, and parts that add up to it', () => {
    // One model for each: the "Prova do Cérebro" left the gardener's smaller one out, and the
    // "Prova da voz" the bigger speech model (tests/eval).
    expect(CATALOG.models.map((model) => model.purpose)).toEqual(['voice', 'search', 'gardener']);
    for (const model of CATALOG.models) {
      expect(model.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(model.source.revision).toMatch(/^[0-9a-f]{40}$/);
      // Qwen's under Apache 2.0; whisper.cpp's speech model under MIT.
      expect(model.source.license).toBe(model.purpose === 'voice' ? 'MIT' : 'Apache-2.0');
      expect(model.parts.reduce((sum, part) => sum + part.bytes, 0)).toBe(model.bytes);
      // GitHub takes files of up to 2 GiB.
      for (const part of model.parts) expect(part.bytes).toBeLessThan(2 ** 31);
      model.parts.slice(0, -1).forEach((part) => expect(part.bytes).toBe(CATALOG.partBytes));
    }
  });
});

describe('bringing the local AI files in', () => {
  it('recognizes files by their contents, whatever their names, joins the parts in order and keeps them', async () => {
    const { from, dir } = await folders();
    // Out of order, and renamed the way a browser does.
    const chosen = await files(from, {
      'parte (2).bin': BIG_PARTS[2]!,
      'qualquer-nome.gguf': SEARCH,
      'Grande.gguf.parte-1-de-3': BIG_PARTS[0]!,
      'Grande.gguf.parte-2-de-3 (1)': BIG_PARTS[1]!,
    });
    const progress: number[] = [];
    const choice = await importModelFiles(chosen, { ...options(dir), onProgress: (percent) => progress.push(percent) });

    expect(choice).toMatchObject({ kept: ['Grande', 'Busca'], unknown: [], incomplete: [] });
    expect(await readFile(join(dir, 'grande.gguf'))).toEqual(BIG);
    expect(await readFile(join(dir, 'busca.gguf'))).toEqual(SEARCH);
    expect(progress.at(-1)).toBe(100);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    // Nothing half-copied is left behind.
    expect((await readdir(dir)).sort()).toEqual(['busca.gguf', 'busca.gguf.conferido', 'grande.gguf', 'grande.gguf.conferido']);

    expect(await modelHere('gardener', options(dir))).toMatchObject({ from: 'chosen', path: join(dir, 'grande.gguf') });
    expect(await modelHere('search', options(dir))).toMatchObject({ from: 'chosen', path: join(dir, 'busca.gguf') });

    // Choosing them again costs nothing.
    const again = await importModelFiles(chosen, options(dir));
    expect(again.kept).toEqual(['Grande', 'Busca']);
  });

  it('names what is not a local AI file, and the parts still missing', async () => {
    const { from, dir } = await folders();
    const chosen = await files(from, { 'foto.png': Buffer.from('não é modelo'), 'grande-1': BIG_PARTS[0]!, 'grande-3': BIG_PARTS[2]! });
    const choice = await importModelFiles(chosen, options(dir));
    expect(choice).toMatchObject({ kept: [], unknown: ['foto.png'], incomplete: [{ model: 'Grande', missing: [2], of: 3 }] });
    expect(await modelHere('gardener', options(dir))).toBeNull();
  });

  it('a file of the right size but other contents is named, and nothing of it is kept', async () => {
    const { from, dir } = await folders();
    const fake = Buffer.from(SMALL);
    fake[100] = (fake[100]! + 1) % 256;
    const chosen = await files(from, { 'pequeno.gguf': fake });
    const choice = await importModelFiles(chosen, options(dir));
    expect(choice).toMatchObject({ kept: [], unknown: ['pequeno.gguf'] });
    expect(await readdir(dir)).toEqual([]);
  });

  it('keeps one gardener: the bigger one when both come, and a new one lets the old one go', async () => {
    const { from, dir } = await folders();
    const both = await files(from, { 'p.gguf': SMALL, 'g1': BIG_PARTS[0]!, 'g2': BIG_PARTS[1]!, 'g3': BIG_PARTS[2]! });
    expect((await importModelFiles(both, options(dir))).kept).toEqual(['Grande']);

    const small = await files(join(from, 'outro'), { 'p.gguf': SMALL });
    expect((await importModelFiles(small, options(dir))).kept).toEqual(['Pequeno']);
    expect(await modelHere('gardener', options(dir))).toMatchObject({ from: 'chosen', pin: { id: 'pequeno' } });
    expect((await readdir(dir)).sort()).toEqual(['pequeno.gguf', 'pequeno.gguf.conferido']);

    await removeModels('gardener', options(dir));
    expect(await readdir(dir)).toEqual([]);
  });

  it('says when the disk has no room, before copying anything', async () => {
    const { from, dir } = await folders();
    const chosen = await files(from, { 'p.gguf': SMALL });
    const choice = await importModelFiles(chosen, { ...options(dir), freeBytes: async () => 1000 });
    expect(choice.kept).toEqual([]);
    expect(choice.noSpace).toEqual({ needed: SMALL.length + 256 * 1024 * 1024, free: 1000 });
    expect(await readdir(dir)).toEqual([]);
  });

  it('stops when cancelled, and keeps nothing half-copied', async () => {
    const { from, dir } = await folders();
    const chosen = await files(from, { 'p.gguf': SMALL });
    const stop = new AbortController();
    stop.abort();
    await expect(importModelFiles(chosen, { ...options(dir), signal: stop.signal })).rejects.toThrow();
    expect(await readdir(dir)).toEqual([]);
  });

  it('a file set in Administração is used as it is, if it is a model; if not, says so', async () => {
    const { from, dir } = await folders();
    const [model, other] = await files(from, { 'meu-modelo.gguf': SMALL, 'texto.txt': Buffer.from('oi') });
    expect(await modelHere('gardener', { ...options(dir), variable: `"${model}"` })).toEqual({ from: 'variable', path: model, bytes: SMALL.length });
    expect(await modelHere('gardener', { ...options(dir), variable: other })).toEqual({ from: 'bad-variable', path: other });
    expect(await modelHere('search', { ...options(dir), variable: join(from, 'sumiu.gguf') })).toMatchObject({ from: 'bad-variable' });
  });

  it("the voice's model is whisper.cpp's kind of file, not llama.cpp's, and the other way round", async () => {
    const { from, dir } = await folders();
    const speech = Buffer.concat([Buffer.from('lmgg', 'latin1'), Buffer.alloc(64, 7)]);
    const [voice, gguf] = await files(from, { 'ggml-small-q8_0.bin': speech, 'meu-modelo.gguf': SMALL });
    expect(await modelHere('voice', { ...options(dir), variable: voice })).toEqual({ from: 'variable', path: voice, bytes: speech.length });
    expect(await modelHere('voice', { ...options(dir), variable: gguf })).toEqual({ from: 'bad-variable', path: gguf });
    expect(await modelHere('search', { ...options(dir), variable: voice })).toEqual({ from: 'bad-variable', path: voice });
    expect(await modelHere('voice', options(dir))).toBeNull();
  });
});
