import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { localAiCopyOf } from '../../src/shared/domain/ai/local-ai';
import { CATALOG, downloadModel, importModelFiles, modelHere, modelUrls, removeModels } from '../../src/main/workers/local-ai/models';
import type { ModelCatalog, ModelPin } from '../../src/main/workers/local-ai/models';

/**
 * Trazendo os arquivos da IA local: reconhecidos pelo conteúdo, conferidos
 * enquanto são copiados, as partes juntadas em ordem e os problemas informados.
 */

const sha = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');

/** "Modelos" inventados: um cabeçalho GGUF e alguns bytes, pequenos o bastante para um teste. */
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
const CATALOG_OUTSIDE = CATALOG_FOR_TESTS;

describe('o catálogo da IA local', () => {
  it('fixa cada arquivo real: o tamanho, a impressão digital e as partes que somam o todo', () => {
    // Um modelo para cada uso: a "Prova do Cérebro" deixou de fora o menor do jardineiro, e a
    // "Prova da voz", o modelo de voz maior (tests/eval).
    expect(CATALOG.models.map((model) => model.purpose)).toEqual(['voice', 'search', 'gardener']);
    for (const model of CATALOG.models) {
      expect(model.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(model.source.revision).toMatch(/^[0-9a-f]{40}$/);
      // Os do Qwen sob Apache 2.0; o modelo de voz do whisper.cpp sob MIT.
      expect(model.source.license).toBe(model.purpose === 'voice' ? 'MIT' : 'Apache-2.0');
      expect(model.parts.reduce((sum, part) => sum + part.bytes, 0)).toBe(model.bytes);
      // O GitHub aceita arquivos de até 2 GiB.
      for (const part of model.parts) expect(part.bytes).toBeLessThan(2 ** 31);
      model.parts.slice(0, -1).forEach((part) => expect(part.bytes).toBe(CATALOG.partBytes));
    }
  });
});

describe('trazendo os arquivos da IA local', () => {
  it('reconhece os arquivos pelo conteúdo, seja qual for o nome, junta as partes em ordem e os guarda', async () => {
    const { from, dir } = await folders();
    // Fora de ordem, e renomeados do jeito que um navegador faz.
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
    // Nada copiado pela metade fica para trás.
    expect((await readdir(dir)).sort()).toEqual(['busca.gguf', 'busca.gguf.conferido', 'grande.gguf', 'grande.gguf.conferido']);

    expect(await modelHere('gardener', options(dir))).toMatchObject({ from: 'chosen', path: join(dir, 'grande.gguf') });
    expect(await modelHere('search', options(dir))).toMatchObject({ from: 'chosen', path: join(dir, 'busca.gguf') });

    // Escolher de novo não custa nada.
    const again = await importModelFiles(chosen, options(dir));
    expect(again.kept).toEqual(['Grande', 'Busca']);
  });

  it('aponta o que não é arquivo da IA local, e as partes que ainda faltam', async () => {
    const { from, dir } = await folders();
    const chosen = await files(from, { 'foto.png': Buffer.from('não é modelo'), 'grande-1': BIG_PARTS[0]!, 'grande-3': BIG_PARTS[2]! });
    const choice = await importModelFiles(chosen, options(dir));
    expect(choice).toMatchObject({ kept: [], unknown: ['foto.png'], incomplete: [{ model: 'Grande', missing: [2], of: 3 }] });
    expect(await modelHere('gardener', options(dir))).toBeNull();
  });

  it('um arquivo do tamanho certo mas com outro conteúdo é apontado, e nada dele é guardado', async () => {
    const { from, dir } = await folders();
    const fake = Buffer.from(SMALL);
    fake[100] = (fake[100]! + 1) % 256;
    const chosen = await files(from, { 'pequeno.gguf': fake });
    const choice = await importModelFiles(chosen, options(dir));
    expect(choice).toMatchObject({ kept: [], unknown: ['pequeno.gguf'] });
    expect(await readdir(dir)).toEqual([]);
  });

  it('guarda um jardineiro só: o maior quando vêm os dois, e um novo faz o antigo sair', async () => {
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

  it('avisa quando falta espaço no disco, antes de copiar qualquer coisa', async () => {
    const { from, dir } = await folders();
    const chosen = await files(from, { 'p.gguf': SMALL });
    const choice = await importModelFiles(chosen, { ...options(dir), freeBytes: async () => 1000 });
    expect(choice.kept).toEqual([]);
    expect(choice.noSpace).toEqual({ needed: SMALL.length + 256 * 1024 * 1024, free: 1000 });
    expect(await readdir(dir)).toEqual([]);
  });

  it('para quando é cancelado, e não guarda nada copiado pela metade', async () => {
    const { from, dir } = await folders();
    const chosen = await files(from, { 'p.gguf': SMALL });
    const stop = new AbortController();
    stop.abort();
    await expect(importModelFiles(chosen, { ...options(dir), signal: stop.signal })).rejects.toThrow();
    expect(await readdir(dir)).toEqual([]);
  });

  it('um arquivo definido em Administração é usado como está, se for um modelo; se não for, avisa', async () => {
    const { from, dir } = await folders();
    const [model, other] = await files(from, { 'meu-modelo.gguf': SMALL, 'texto.txt': Buffer.from('oi') });
    expect(await modelHere('gardener', { ...options(dir), variable: `"${model}"` })).toEqual({ from: 'variable', path: model, bytes: SMALL.length });
    expect(await modelHere('gardener', { ...options(dir), variable: other })).toEqual({ from: 'bad-variable', path: other });
    expect(await modelHere('search', { ...options(dir), variable: join(from, 'sumiu.gguf') })).toMatchObject({ from: 'bad-variable' });
  });

  it('o modelo de voz é o tipo de arquivo do whisper.cpp, não o do llama.cpp, e vice-versa', async () => {
    const { from, dir } = await folders();
    const speech = Buffer.concat([Buffer.from('lmgg', 'latin1'), Buffer.alloc(64, 7)]);
    const [voice, gguf] = await files(from, { 'ggml-small-q8_0.bin': speech, 'meu-modelo.gguf': SMALL });
    expect(await modelHere('voice', { ...options(dir), variable: voice })).toEqual({ from: 'variable', path: voice, bytes: speech.length });
    expect(await modelHere('voice', { ...options(dir), variable: gguf })).toEqual({ from: 'bad-variable', path: gguf });
    expect(await modelHere('search', { ...options(dir), variable: voice })).toEqual({ from: 'bad-variable', path: voice });
    expect(await modelHere('voice', options(dir))).toBeNull();
  });
});

describe('baixando sozinho um modelo da IA local', () => {
  const VOICE = bytesOf(4, 6000);
  const CATALOG_FOR_TESTS: ModelCatalog = { ...CATALOG_OUTSIDE, models: [...CATALOG_OUTSIDE.models, pin('voz', 'voice', 'Voz', VOICE)] };
  const options = (dir: string) => ({ dir, catalog: CATALOG_FOR_TESTS, freeBytes: async () => 1e12 });
  /** Uma internet de mentira: cada endereço devolve os bytes dele, ou 404. */
  function web(files: Record<string, Buffer>, asked: string[] = []) {
    return async (url: string): Promise<Response> => {
      asked.push(url);
      const bytes = files[url];
      return bytes ? new Response(new Uint8Array(bytes)) : new Response('não', { status: 404 });
    };
  }

  const COPY = 'https://github.com/empresa/maestro/releases/download/ia-local-1';

  it('a voz vem inteira da cópia conferida, e passa a valer', async () => {
    const { dir } = await folders();
    const voice = CATALOG_FOR_TESTS.models.find((model) => model.purpose === 'voice')!;
    const [github] = modelUrls(voice, COPY);
    const seen: number[] = [];
    await downloadModel('voice', { ...options(dir), copy: COPY, fetch: web({ [github![0]!]: VOICE }), onProgress: (percent) => seen.push(percent) });
    expect(seen.at(-1)).toBe(100);
    const here = await modelHere('voice', { dir, catalog: CATALOG_FOR_TESTS });
    expect(here).toMatchObject({ from: 'chosen', pin: { id: voice.id } });
    // Nada pela metade fica na pasta.
    expect((await readdir(dir)).filter((name) => name.includes('baixando'))).toEqual([]);
  });

  it('as partes vêm em ordem e são juntadas; sem a cópia, o huggingface.co', async () => {
    const { dir } = await folders();
    const big = CATALOG_FOR_TESTS.models.find((model) => model.id === 'grande')!;
    const [github, hub] = modelUrls(big, COPY);
    expect(github).toHaveLength(3);
    expect(github![1]).toMatch(/\.parte-2-de-3$/);
    const asked: string[] = [];
    // A cópia não responde; o huggingface.co tem o arquivo inteiro.
    await downloadModel('gardener', { ...options(dir), copy: COPY, catalog: { ...CATALOG_FOR_TESTS, models: [big] }, fetch: web({ [hub![0]!]: BIG }, asked) });
    expect(asked[0]).toBe(github![0]);
    expect(await modelHere('gardener', { dir, catalog: CATALOG_FOR_TESTS })).toMatchObject({ from: 'chosen' });
  });

  it('um arquivo diferente do esperado é recusado, e nada fica guardado', async () => {
    const { dir } = await folders();
    const voice = CATALOG_FOR_TESTS.models.find((model) => model.purpose === 'voice')!;
    const all = modelUrls(voice, COPY).flat();
    const wrong = Object.fromEntries(all.map((url) => [url, SEARCH]));
    await expect(downloadModel('voice', { ...options(dir), copy: COPY, fetch: web(wrong) })).rejects.toMatchObject({ problem: 'wrong-file' });
    expect(await modelHere('voice', { dir, catalog: CATALOG_FOR_TESTS })).toBeNull();
    expect(await readdir(dir)).toEqual([]);
  });

  it('sem espaço no disco, nem começa', async () => {
    const { dir } = await folders();
    await expect(downloadModel('voice', { ...options(dir), freeBytes: async () => 10, fetch: web({}) })).rejects.toMatchObject({ problem: 'no-space' });
  });

  it('a cópia fica ao lado das atualizações; sem ATUALIZACOES, só o huggingface.co', () => {
    const voice = CATALOG.models.find((model) => model.purpose === 'voice')!;
    const copy = localAiCopyOf('github:empresa/maestro');
    expect(modelUrls(voice, copy?.files)[0]).toEqual(['https://github.com/empresa/maestro/releases/download/ia-local-1/ggml-small-q8_0.bin']);
    expect(localAiCopyOf('https://versoes.empresa.com/maestro/')?.files).toBe('https://versoes.empresa.com/maestro/ia-local-1');
    expect(localAiCopyOf(undefined)).toBeNull();
    const [only, ...rest] = modelUrls(voice);
    expect(rest).toEqual([]);
    expect(only![0]).toMatch(/^https:\/\/huggingface\.co\//);
  });
});
