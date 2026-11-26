import { fork } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ForkWorker } from '../../src/main/local-ai/client';
import { createLocalAiService } from '../../src/main/local-ai/service';
import type { NoteText } from '../../src/shared/engine/services';

/**
 * The search by meaning in the main process, against the stand-in process
 * (tests/fixtures/fake-local-ai.mjs): notes become vectors once, again only
 * when their text changes, and are forgotten when they go.
 */

const FAKE = join(import.meta.dirname, '..', 'fixtures', 'fake-local-ai.mjs');
const children: ChildProcess[] = [];

afterEach(() => {
  for (const child of children.splice(0)) child.kill();
});

const forkFake: ForkWorker = () => {
  const child = fork(FAKE, [], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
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

const NOTES: NoteText[] = [
  { id: 'a', text: 'A devolução de pagamentos é feita pelo portal-api.', paths: [] },
  { id: 'b', text: 'A homologação do Portal cai às 22h.', paths: [] },
  { id: 'c', text: 'O PDF do extrato é gerado na pasta Reports.', paths: ['src/Reports'] },
];

async function setUp(model: string | null = 'busca.gguf') {
  const root = await mkdtemp(join(tmpdir(), 'harness-sentido-'));
  const vectorsFile = join(root, 'dados', 'cerebro', '.indice', 'vetores.json');
  let pointed: string | undefined;
  if (model) {
    pointed = join(root, model);
    await writeFile(pointed, Buffer.concat([Buffer.from('GGUF'), Buffer.alloc(64)]));
  }
  const service = createLocalAiService({
    dir: () => join(root, 'ia-local'),
    variable: (purpose) => (purpose === 'search' ? pointed : undefined),
    pickFiles: async () => [],
    fork: forkFake,
    vectorsFile: () => vectorsFile,
    idleMs: 60_000,
  });
  const kept = async (): Promise<{ model: string; items: Record<string, unknown> }> => JSON.parse(await readFile(vectorsFile, 'utf8'));
  return { root, service, kept, point: (path: string) => (pointed = path) };
}

const signal = (): AbortSignal => AbortSignal.timeout(20_000);

describe('the search by meaning, in the main process', () => {
  it('turns notes into vectors once, again only when they change, and forgets the ones gone', async () => {
    const { service, kept } = await setUp();
    expect(await service.index(NOTES, signal())).toEqual({ added: 3, removed: 0 });
    expect(Object.keys((await kept()).items).sort()).toEqual(['a', 'b', 'c']);
    expect((await kept()).model).toBe('busca.gguf:68');

    expect(await service.index(NOTES, signal())).toEqual({ added: 0, removed: 0 });
    const changed = [{ ...NOTES[0]!, text: 'A devolução de pagamentos agora é feita pelo portal-web.' }, NOTES[1]!];
    expect(await service.index(changed, signal())).toEqual({ added: 1, removed: 1 });
    expect(Object.keys((await kept()).items).sort()).toEqual(['a', 'b']);
  });

  it('says how alike each note is to a request, only for notes already turned into vectors and unchanged since', async () => {
    const { service } = await setUp();
    expect(await service.meaning('estorno', NOTES, signal())).toEqual(new Map());
    await service.index(NOTES.slice(0, 2), signal());
    const found = await service.meaning('estorno de um pagamento', [{ ...NOTES[0]!, text: 'outro texto' }, ...NOTES.slice(1)], signal());
    expect([...found.keys()]).toEqual(['b']);
    expect(Number.isFinite(found.get('b'))).toBe(true);
  });

  it('starts over when the model changes, and does nothing without one', async () => {
    const { root, service, point } = await setUp();
    await service.index(NOTES, signal());
    const other = join(root, 'outro.gguf');
    await writeFile(other, Buffer.concat([Buffer.from('GGUF'), Buffer.alloc(10)]));
    point(other);
    expect(await service.meaning('estorno', NOTES, signal())).toEqual(new Map());
    expect(await service.index(NOTES, signal())).toEqual({ added: 3, removed: 0 });

    const none = await setUp(null);
    expect(await none.service.index(NOTES, signal())).toEqual({ added: 0, removed: 0 });
    expect(await none.service.meaning('estorno', NOTES, signal())).toEqual(new Map());
  });
});

describe("the gardener's model, in the main process", () => {
  it('asks about two texts once, in either order and whatever the model, and keeps no word of them', async () => {
    const root = await mkdtemp(join(tmpdir(), 'harness-jardineiro-'));
    const model = async (name: string): Promise<string> => {
      const path = join(root, name);
      await writeFile(path, Buffer.concat([Buffer.from('GGUF'), Buffer.alloc(64)]));
      return path;
    };
    let pointed = await model('jardineiro.gguf');
    const brainIndex = join(root, 'dados', 'cerebro', '.indice');
    const service = createLocalAiService({
      dir: () => join(root, 'ia-local'),
      variable: (purpose) => (purpose === 'gardener' ? pointed : undefined),
      pickFiles: async () => [],
      fork: forkFake,
      vectorsFile: () => join(brainIndex, 'vetores.json'),
      idleMs: 60_000,
    });
    const [a, b] = [NOTES[0]!, NOTES[1]!];
    expect(await service.judgePair(a, b, signal())).toEqual({ relation: 'same', why: 'Pergunta 1.', text: '' });
    expect(await service.judgePair(b, a, signal())).toBeNull();
    pointed = await model('outro-jardineiro.gguf');
    expect(await service.judgePair(a, b, signal())).toBeNull();
    // Only fingerprints of the texts are kept.
    const kept = await readFile(join(brainIndex, 'pares.json'), 'utf8');
    expect(kept).not.toMatch(/devolução|homologação|portal/);
    // A text that changed is a new pair.
    expect(await service.judgePair({ ...a, text: 'A devolução de pagamentos agora é feita pelo portal-web.' }, b, signal())).toMatchObject({ relation: 'same' });
    service.release();
  });
});
