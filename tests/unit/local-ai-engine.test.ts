import { describe, expect, it } from 'vitest';
import type { Snapshot } from '../../src/shared/api';
import type { BrainNote, LocalAiChoice, LocalAiModel, LocalAiPurpose, LocalAiTest } from '../../src/shared/domain';
import { createMemoryBrainStore } from '../../src/shared/engine/brain-store';
import { createEngine } from '../../src/shared/engine/engine';
import { createMemoryStore } from '../../src/shared/engine/memory';
import { emptyState, toSnapshot } from '../../src/shared/engine/persisted';
import { localAiActions } from '../../src/shared/engine/local-ai';
import { meaningFor } from '../../src/shared/engine/meaning';
import type { LocalAiService, VoiceService } from '../../src/shared/engine/services';

/**
 * The local AI as the screens see it, with a scripted service in place of the
 * main process: what is on the computer, "Escolher arquivos" with its
 * progress, stopping, freeing the disk and "Testar".
 */

const READY: LocalAiModel = { model: { name: 'Qwen3.5 4B', bytes: 2_740_937_888, from: 'chosen' } };
const SEARCH: LocalAiModel = { model: { name: 'Qwen3-Embedding 0.6B', bytes: 639_150_592, from: 'chosen' } };

function host(service: LocalAiService, voice?: VoiceService) {
  let snapshot: Snapshot = { ...toSnapshot(emptyState()), localAi: { search: {}, gardener: {}, voice: {} } };
  const seen: Snapshot[] = [];
  const actions = localAiActions({
    read: () => snapshot,
    write: (next) => {
      snapshot = next;
      seen.push(next);
    },
    services: { localAi: service, ...(voice ? { voice } : {}) },
  });
  return { actions, now: () => snapshot, seen };
}

function scripted(overrides: Partial<LocalAiService> = {}): LocalAiService & { here: Record<LocalAiPurpose, LocalAiModel> } {
  const here: Record<LocalAiPurpose, LocalAiModel> = { search: SEARCH, gardener: {}, voice: {} };
  return {
    here,
    async status() {
      return { ...here };
    },
    async choose(progress) {
      progress(10);
      progress(60);
      here.gardener = READY;
      return { at: '2026-11-26T18:00:00.000Z', kept: ['Qwen3.5 4B'], unknown: ['foto.png'], incomplete: [] } satisfies LocalAiChoice;
    },
    async remove(purpose) {
      here[purpose] = {};
    },
    async meaning() {
      return new Map();
    },
    async index() {
      return { added: 0, removed: 0 };
    },
    async judgePair() {
      return null;
    },
    release() {},
    async test() {
      const at = '2026-11-26T18:01:00.000Z';
      return { search: { at, ok: true, loadSeconds: 1.2, perSecond: 9 }, gardener: { at, ok: true, loadSeconds: 2.4, perSecond: 2.6 } } satisfies Partial<
        Record<LocalAiPurpose, LocalAiTest>
      >;
    },
    ...overrides,
  };
}

describe('the local AI, as the screens see it', () => {
  it('shows what is on the computer, the progress of a choice and what came of it', async () => {
    const service = scripted();
    const { actions, now, seen } = host(service);
    await actions.refresh();
    expect(now().localAi).toEqual({ search: SEARCH, gardener: {}, voice: {} });

    await actions.chooseLocalAiFiles();
    expect([...new Set(seen.map((each) => each.localAi?.checking).filter((value) => value !== undefined))]).toEqual([10, 60]);
    expect(now().localAi?.checking).toBeUndefined();
    expect(now().localAi?.chosen).toMatchObject({ kept: ['Qwen3.5 4B'], unknown: ['foto.png'] });
    expect(now().localAi?.gardener).toEqual(READY);
  });

  it('keeps the last "Testar" with its model, and forgets it when the model goes', async () => {
    const service = scripted();
    service.here.gardener = READY;
    const { actions, now } = host(service);
    await actions.refresh();
    await actions.testLocalAi();
    expect(now().localAi?.testing).toBeUndefined();
    expect(now().localAi?.gardener.test).toMatchObject({ ok: true, perSecond: 2.6 });

    await actions.refresh();
    expect(now().localAi?.gardener.test).toMatchObject({ loadSeconds: 2.4 });

    await actions.removeLocalAi('gardener');
    expect(now().localAi?.gardener).toEqual({});
    expect(now().localAi?.search.test).toMatchObject({ perSecond: 9 });
  });

  it('"Testar" also measures the voice, in its own process, once its model is there', async () => {
    const service = scripted();
    const tested: string[] = [];
    const voice: VoiceService = {
      async warm() {},
      async transcribe() {
        return { text: '', seconds: 0 };
      },
      async test() {
        tested.push('voice');
        return { at: '2026-11-26T18:02:00.000Z', ok: true, loadSeconds: 0.4, answerSeconds: 3.1 };
      },
      release() {},
    };
    const { actions, now } = host(service, voice);
    await actions.refresh();
    await actions.testLocalAi();
    // No speech model yet: nothing to measure.
    expect(tested).toEqual([]);
    expect(now().localAi?.voice.test).toBeUndefined();

    service.here.voice = { model: { name: 'Whisper small', bytes: 264_464_607, from: 'chosen' } };
    await actions.refresh();
    await actions.testLocalAi();
    expect(tested).toEqual(['voice']);
    expect(now().localAi?.voice.test).toMatchObject({ ok: true, loadSeconds: 0.4, answerSeconds: 3.1 });
    // And it stays with its model, as the others' do.
    await actions.refresh();
    expect(now().localAi?.voice.test).toMatchObject({ answerSeconds: 3.1 });
  });

  it('"Parar" stops a choice under way, and nothing is said to have failed', async () => {
    const service = scripted({
      async choose(progress, signal) {
        progress(5);
        await new Promise((_resolve, reject) =>
          signal.addEventListener('abort', () => reject(Object.assign(new Error('stopped'), { name: 'AbortError' }))),
        );
        return null;
      },
    });
    const { actions, now } = host(service);
    const choosing = actions.chooseLocalAiFiles();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(now().localAi?.checking).toBe(5);
    // One thing at a time: a "Testar" asked meanwhile does nothing.
    await actions.testLocalAi();
    expect(now().localAi?.testing).toBeUndefined();
    await actions.cancelLocalAi();
    await choosing;
    expect(now().localAi?.checking).toBeUndefined();
    expect(now().localAi?.chosen).toBeUndefined();
  });

  it('closing the window without choosing leaves the last outcome as it was', async () => {
    const service = scripted({ choose: async () => null });
    const { actions, now } = host(service);
    await actions.chooseLocalAiFiles();
    expect(now().localAi?.chosen).toBeUndefined();
  });

  it('without a local AI in this app, the methods say so', async () => {
    const actions = localAiActions({ read: () => toSnapshot(emptyState()), write: () => undefined, services: {} });
    await actions.refresh();
    await expect(actions.chooseLocalAiFiles()).rejects.toThrow(/localAi/);
    await expect(actions.testLocalAi()).rejects.toThrow(/localAi/);
  });
});

describe('the search by meaning, for the librarian', () => {
  const note = (id: string, status: BrainNote['status'] = 'active'): BrainNote => ({
    id,
    text: `nota ${id}`,
    kind: 'how-it-works',
    repositoryIds: [],
    paths: [],
    source: { kind: 'taught' },
    trust: 'high',
    status,
    createdAt: '',
    updatedAt: '',
    uses: 0,
  });

  function picture(on: boolean, model: boolean): Snapshot {
    const base = toSnapshot(emptyState());
    return {
      ...base,
      settings: { ...base.settings, localAi: { search: on, gardener: true, voice: true } },
      brain: [note('a'), note('b', 'archived')],
      localAi: { search: model ? SEARCH : {}, gardener: {}, voice: {} },
    };
  }

  it('asks only when it is on, with its model here, and only about notes in use', async () => {
    const asked: string[][] = [];
    const service = scripted({
      async meaning(_text, notes) {
        asked.push(notes.map((each) => each.id));
        return new Map([['a', 0.7]]);
      },
    });
    expect(await meaningFor(picture(false, true), { localAi: service }, 'estorno')).toBeUndefined();
    expect(await meaningFor(picture(true, false), { localAi: service }, 'estorno')).toBeUndefined();
    expect(asked).toEqual([]);
    expect(await meaningFor(picture(true, true), { localAi: service }, 'estorno')).toEqual(new Map([['a', 0.7]]));
    expect(asked).toEqual([['a']]);
  });

  it('a model that fails, or finds nothing, leaves the words to do the search alone', async () => {
    const failing = scripted({
      async meaning() {
        throw new Error('crashed');
      },
    });
    expect(await meaningFor(picture(true, true), { localAi: failing }, 'estorno')).toBeUndefined();
    expect(await meaningFor(picture(true, true), { localAi: scripted() }, 'estorno')).toBeUndefined();
  });
});

describe('a model pointed at in Administração', () => {
  it('is seen when the app opens: what is on the computer is read once the engine is there', async () => {
    let opened = false;
    // As in the app, where the file Administração points to is read through the engine itself.
    const service = scripted({
      async status() {
        return opened ? { search: SEARCH, gardener: READY, voice: {} } : { search: {}, gardener: {}, voice: {} };
      },
    });
    const engine = await createEngine({ store: createMemoryStore(emptyState()), brain: createMemoryBrainStore(), services: { localAi: service } });
    opened = true;
    await expect.poll(() => engine.getSnapshot().localAi?.gardener.model?.name).toBe(READY.model?.name);
    engine.dispose();
  });

  it('counts at once, without opening the app again', async () => {
    const service = scripted();
    const engine = await createEngine({ store: createMemoryStore(emptyState()), brain: createMemoryBrainStore(), services: { localAi: service } });
    await expect.poll(() => engine.getSnapshot().localAi?.search.model?.name).toBe(SEARCH.model?.name);
    expect(engine.getSnapshot().localAi?.gardener.model).toBeUndefined();
    // The IT team left the gardener's model in a folder, and said where.
    service.here.gardener = READY;
    await engine.setVariable('IA_LOCAL_MODELO', '/modelos/Qwen3.5-4B-Q4_K_M.gguf');
    expect(engine.getSnapshot().localAi?.gardener.model?.name).toBe(READY.model?.name);
  });
});
