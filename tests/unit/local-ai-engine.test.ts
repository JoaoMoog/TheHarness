import { voiceActions } from '../../src/shared/application/checkin/voice';
import { describe, expect, it } from 'vitest';
import type { Snapshot } from '../../src/shared/contracts/api';
import type { BrainNote, LocalAiChoice, LocalAiModel, LocalAiPurpose, LocalAiTest } from '../../src/shared/domain/model';
import { createMemoryBrainStore } from '../../src/shared/application/brain/brain-store';
import { createEngine } from '../../src/shared/application/engine';
import { createMemoryStore } from '../../src/shared/application/memory-store';
import { emptyState, toSnapshot } from '../../src/shared/application/persisted';
import { localAiActions } from '../../src/shared/application/ai/local-ai';
import { meaningFor } from '../../src/shared/application/brain/meaning';
import type { LocalAiService, VoiceService } from '../../src/shared/application/ports';

/**
 * A IA local como as telas a veem, com um serviço de mentira no lugar do
 * processo principal: o que está no computador, "Escolher arquivos" com o
 * progresso, parar, liberar o disco e "Testar".
 */

const READY: LocalAiModel = { model: { name: 'Qwen3.5 4B', bytes: 2_740_937_888, from: 'chosen' } };
const SEARCH: LocalAiModel = { model: { name: 'Qwen3-Embedding 0.6B', bytes: 639_150_592, from: 'chosen' } };
const VOICE_READY: LocalAiModel = { model: { name: 'Whisper small', bytes: 264_464_607, from: 'chosen' } };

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
    async download(purpose, progress) {
      progress(0);
      progress(50);
      here[purpose] = purpose === 'voice' ? VOICE_READY : READY;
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

describe('a IA local, como as telas a veem', () => {
  it('mostra o que está no computador, o progresso de uma escolha e o que saiu dela', async () => {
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

  it('guarda o último "Testar" com o modelo, e o esquece quando o modelo sai', async () => {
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

  it('"Testar" também mede a voz, no processo à parte dela, quando o modelo dela está lá', async () => {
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
    // Ainda sem modelo de voz: nada para medir.
    expect(tested).toEqual([]);
    expect(now().localAi?.voice.test).toBeUndefined();

    service.here.voice = { model: { name: 'Whisper small', bytes: 264_464_607, from: 'chosen' } };
    await actions.refresh();
    await actions.testLocalAi();
    expect(tested).toEqual(['voice']);
    expect(now().localAi?.voice.test).toMatchObject({ ok: true, loadSeconds: 0.4, answerSeconds: 3.1 });
    // E o teste fica junto do modelo dele, como os dos outros.
    await actions.refresh();
    expect(now().localAi?.voice.test).toMatchObject({ answerSeconds: 3.1 });
  });

  it('"Parar" interrompe uma escolha em andamento, e nada aparece como falha', async () => {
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
    // Uma coisa de cada vez: um "Testar" pedido nesse meio-tempo não faz nada.
    await actions.testLocalAi();
    expect(now().localAi?.testing).toBeUndefined();
    await actions.cancelLocalAi();
    await choosing;
    expect(now().localAi?.checking).toBeUndefined();
    expect(now().localAi?.chosen).toBeUndefined();
  });

  it('fechar a janela sem escolher deixa o último resultado como estava', async () => {
    const service = scripted({ choose: async () => null });
    const { actions, now } = host(service);
    await actions.chooseLocalAiFiles();
    expect(now().localAi?.chosen).toBeUndefined();
  });

  it('sem uma IA local neste app, os métodos dizem isso', async () => {
    const actions = localAiActions({ read: () => toSnapshot(emptyState()), write: () => undefined, services: {} });
    await actions.refresh();
    await expect(actions.chooseLocalAiFiles()).rejects.toThrow(/localAi/);
    await expect(actions.testLocalAi()).rejects.toThrow(/localAi/);
  });
});

describe('a busca por significado, para o bibliotecário', () => {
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

  it('pergunta só quando está ligada, com o modelo dela aqui, e só sobre notas em uso', async () => {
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

  it('um modelo que falha, ou não encontra nada, deixa as palavras fazerem a busca sozinhas', async () => {
    const failing = scripted({
      async meaning() {
        throw new Error('crashed');
      },
    });
    expect(await meaningFor(picture(true, true), { localAi: failing }, 'estorno')).toBeUndefined();
    expect(await meaningFor(picture(true, true), { localAi: scripted() }, 'estorno')).toBeUndefined();
  });
});

describe('um modelo indicado em Administração', () => {
  it('aparece quando o app abre: o que está no computador é lido assim que o motor está lá', async () => {
    let opened = false;
    // Como no app, em que o arquivo indicado em Administração é lido pelo próprio motor.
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

  it('vale na hora, sem abrir o app de novo', async () => {
    const service = scripted();
    const engine = await createEngine({ store: createMemoryStore(emptyState()), brain: createMemoryBrainStore(), services: { localAi: service } });
    await expect.poll(() => engine.getSnapshot().localAi?.search.model?.name).toBe(SEARCH.model?.name);
    expect(engine.getSnapshot().localAi?.gardener.model).toBeUndefined();
    // A equipe de TI deixou o modelo do jardineiro numa pasta, e disse onde.
    service.here.gardener = READY;
    await engine.setVariable('IA_LOCAL_MODELO', '/modelos/Qwen3.5-4B-Q4_K_M.gguf');
    expect(engine.getSnapshot().localAi?.gardener.model?.name).toBe(READY.model?.name);
  });
});

describe('a voz sem o arquivo dela', () => {
  it('o app baixa o modelo sozinho, dizendo o andamento, e só uma vez', async () => {
    const service = scripted();
    const { actions, now, seen } = host(service);
    const [first, second] = await Promise.all([actions.voiceReady(), actions.voiceReady()]);
    expect(first && second).toBe(true);
    expect(seen.some((snapshot) => snapshot.localAi?.voice.downloading === 50)).toBe(true);
    expect(now().localAi?.voice.model?.name).toBe('Whisper small');
    expect(now().localAi?.voice.downloading).toBeUndefined();
  });

  it('quando a rede não deixa, diz por quê, e tentar de novo limpa o motivo', async () => {
    let fail = true;
    const service = scripted({
      async download(purpose, progress) {
        progress(0);
        if (fail) throw Object.assign(new Error('blocked'), { problem: 'offline' });
        service.here[purpose] = VOICE_READY;
      },
    });
    const { actions, now } = host(service);
    expect(await actions.voiceReady()).toBe(false);
    expect(now().localAi?.voice.downloadProblem).toBe('offline');
    fail = false;
    await actions.downloadLocalAi('voice');
    expect(now().localAi?.voice).toMatchObject({ model: { name: 'Whisper small' } });
    expect(now().localAi?.voice.downloadProblem).toBeUndefined();
  });

  it('o microfone espera o download e ouve de novo, sem a pessoa fazer nada', async () => {
    const service = scripted();
    const { actions } = host(service);
    const voice: VoiceService = {
      async warm() {},
      async transcribe() {
        return service.here.voice.model ? { text: 'cria um card de bug', seconds: 1 } : { problem: 'no-model' };
      },
      async test() {
        return { at: '', ok: true };
      },
      release() {},
    };
    const heard = await voiceActions({ services: { voice }, ready: () => actions.voiceReady() }).transcribe(new Float32Array(16_000));
    expect(heard).toEqual({ text: 'cria um card de bug', seconds: 1 });
  });
});
