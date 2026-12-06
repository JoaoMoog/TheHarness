import { describe, expect, it } from 'vitest';
import { NotAvailableError, createEngine } from '@shared/application/engine';
import type { Engine, Store } from '@shared/application/engine';
import { createMemoryStore } from '@shared/application/memory-store';
import type { MemoryStore } from '@shared/application/memory-store';
import { DEFAULT_SETTINGS, STATE_VERSION, emptyState, migrate, toPersisted, toSnapshot } from '@shared/application/persisted';
import { NO_FEATURES } from '@shared/domain/connections/features';
import { imagesInUse } from '@shared/domain/tasks/images';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';

const NOW = new Date(2026, 10, 25, 9, 30);

/** Um motor sobre a memória, com ids e um relógio que não dependem do dia em que o teste roda. */
async function open(store: Store = createMemoryStore()): Promise<Engine> {
  let sequence = 0;
  return createEngine({ store, now: () => NOW, newId: (prefix) => `${prefix}-n${++sequence}` });
}

describe('o app de verdade, sem nada conectado', () => {
  it('abre vazio, com os dados da própria pessoa e não os de exemplo', async () => {
    const engine = await open();
    const snapshot = engine.getSnapshot();
    expect(snapshot.isSampleData).toBe(false);
    expect(snapshot.tasks).toEqual([]);
    expect(snapshot.inbox).toEqual([]);
    expect(snapshot.pending).toEqual([]);
    expect(snapshot.settings).toEqual(DEFAULT_SETTINGS);
    expect(snapshot.connections.every((connection) => connection.status !== 'connected')).toBe(true);
  });

  it('guarda um pedido, transforma em tarefa, recebe uma pendência e lembra onde a pessoa parou', async () => {
    const store = createMemoryStore();
    const engine = await open(store);
    let seen = 0;
    engine.subscribe(() => seen++);

    const request = await engine.addInboxItem({ text: 'Trocar o texto do botão de pagar.', from: 'Paula Reis', source: 'teams' });
    const task = await engine.convertInboxItem(request.id, { title: 'Texto do botão de pagar', summary: request.text, acceptance: [] });
    expect(task).toMatchObject({ id: 't-n2', stage: 'todo', requestedBy: 'Paula Reis' });
    expect(task.cardId).toBeUndefined();

    await engine.startTask({ taskId: task.id, repositoryIds: ['portal-web'], branch: 'feature/texto' });
    await engine.saveStoppedNote(task.id, 'Falta revisar o texto em inglês.');
    const later = await engine.addInboxItem({ text: 'E o de cancelar também.', from: 'Paula Reis', source: 'teams' });
    const followUp = await engine.attachRequestToTask(later.id, task.id);
    await engine.setPendingDone(followUp.id, true);

    const { tasks, inbox, pending } = engine.getSnapshot();
    expect(inbox).toEqual([]);
    expect(tasks[0]).toMatchObject({ stage: 'doing', stoppedAt: { note: 'Falta revisar o texto em inglês.' } });
    // Sem a conexão com as pastas: começar não cria branch, seja o que for que se pediu.
    expect(tasks[0]!.repositories).toEqual([]);
    expect(pending[0]).toMatchObject({ id: later.id, taskId: task.id, doneAt: NOW.toISOString() });
    expect(seen).toBeGreaterThanOrEqual(7);

    // E tudo isso é o que o app encontra ao abrir de novo.
    await engine.flush();
    const again = await open(store);
    expect(again.getSnapshot().tasks).toEqual(tasks);
    expect(again.getSnapshot().pending).toEqual(pending);
  });

  it('desfaz "É pendência de…" com exatidão: o pedido volta para a Caixa de entrada como estava', async () => {
    const engine = await open();
    const first = await engine.addInboxItem({ text: 'Primeiro pedido.', source: 'other' });
    const task = await engine.convertInboxItem(first.id, { title: 'Primeiro', summary: '', acceptance: [] });
    const request = await engine.addInboxItem({ text: 'Mais um ajuste.', from: 'Marina Duarte', source: 'teams' });

    const followUp = await engine.attachRequestToTask(request.id, task.id);
    const back = await engine.detachPending(followUp.id);
    expect(back).toEqual(request);
    expect(engine.getSnapshot().inbox).toEqual([request]);
    expect(engine.getSnapshot().pending).toEqual([]);
  });

  it('recusa o que precisa de uma conexão, e diz qual', async () => {
    const engine = await open();
    await expect(engine.promote({ taskId: 't-1', environment: 'hml' })).rejects.toBeInstanceOf(NotAvailableError);
    await expect(engine.requestReview('t-1')).rejects.toThrow(/requestReview/);
    // Cards precisam do Azure.
    await expect(engine.previewCard('t-1')).rejects.toBeInstanceOf(NotAvailableError);
    await expect(engine.createCard('t-1')).rejects.toBeInstanceOf(NotAvailableError);
    await expect(engine.runPipeline({ pipelineId: 'p', branch: 'b', upToStageId: 's' })).rejects.toBeInstanceOf(NotAvailableError);
  });

  it('escreve uma vez para uma rajada de mudanças, nunca duas escritas ao mesmo tempo, e o último retrato vence', async () => {
    let running = 0;
    let most = 0;
    const kept: number[] = [];
    const slow: Store = {
      load: async () => ({ state: emptyState(), problems: [] }),
      async save(state) {
        most = Math.max(most, ++running);
        await new Promise((resolve) => setTimeout(resolve, 5));
        kept.push(state.inbox.length);
        running--;
      },
    };
    const engine = await open(slow);
    for (let index = 0; index < 20; index++) void engine.addInboxItem({ text: `Pedido ${index}`, source: 'other' });
    await engine.flush();

    expect(most).toBe(1);
    expect(kept.at(-1)).toBe(20);
    expect(kept.length).toBeLessThan(20);
  });

  it('avisa a pessoa quando não consegue guardar, e continua funcionando', async () => {
    const failures: unknown[] = [];
    const broken: Store = {
      load: async () => ({ state: emptyState(), problems: [] }),
      save: async () => {
        throw new Error('disk full');
      },
    };
    const engine = await createEngine({ store: broken, onSaveFailed: (error) => failures.push(error) });
    await engine.addInboxItem({ text: 'Pedido.', source: 'other' });
    await engine.flush();
    expect(failures).toHaveLength(1);
    expect(engine.getSnapshot().inbox).toHaveLength(1);
  });

  it('mostra um problema do app até ele sumir, sem escrever nada por causa dele', async () => {
    const store: MemoryStore = createMemoryStore();
    const engine = await open(store);
    engine.setProblem({ kind: 'shortcut-taken', shortcut: 'capture' }, true);
    engine.setProblem({ kind: 'shortcut-taken', shortcut: 'capture' }, true);
    expect(engine.getSnapshot().problems).toEqual([{ kind: 'shortcut-taken', shortcut: 'capture' }]);
    engine.setProblem({ kind: 'shortcut-taken', shortcut: 'capture' }, false);
    expect(engine.getSnapshot().problems).toEqual([]);
    await engine.flush();
    expect(store.saves).toBe(0);
  });

  it('começa com o que o armazenamento achou de errado ao ler', async () => {
    const store: Store = { load: async () => ({ state: emptyState(), problems: [{ kind: 'data-restored' }] }), save: async () => undefined };
    expect((await open(store)).getSnapshot().problems).toEqual([{ kind: 'data-restored' }]);
  });
});

describe('o que fica guardado no disco', () => {
  it('lê de volta exatamente o que escreveu', () => {
    const sample = toPersisted(buildSampleSnapshot(NOW));
    expect(migrate(JSON.parse(JSON.stringify(sample)))).toEqual(sample);
  });

  it('perdoa o que falta ou veio cortado, e descarta o que não faz sentido', () => {
    const state = migrate({
      version: 1,
      tasks: [{ id: 't-1', title: 'Só o título' }, { id: 't-2' }, 'lixo', null],
      inbox: [{ id: 'in-1', text: 'Pedido', source: 'pombo-correio', images: [{ src: 'a.png', width: '40' }, { width: 3 }] }, { text: 'sem id' }],
      pending: [
        { id: 'pe-1', taskId: 't-1', text: 'Da tarefa que existe' },
        { id: 'pe-2', taskId: 't-9', text: 'De uma tarefa que sumiu' },
      ],
      settings: { maxTasksInProgress: 400, captureShortcut: 'Ctrl + Alt + M' },
    });

    expect(state.tasks).toHaveLength(1);
    expect(state.tasks[0]).toMatchObject({
      id: 't-1',
      stage: 'todo',
      priority: 2,
      repositories: [],
      review: { status: 'none' },
      clientValidation: 'not-sent',
      history: [],
    });
    expect(state.tasks[0]!.promotions.prod).toEqual({ status: 'not-started' });
    expect(state.inbox).toEqual([
      { id: 'in-1', text: 'Pedido', source: 'other', receivedAt: new Date(0).toISOString(), images: [{ src: 'a.png', width: 40, height: 0 }] },
    ]);
    expect(state.pending.map((item) => item.id)).toEqual(['pe-1']);
    expect(state.settings).toEqual({ ...DEFAULT_SETTINGS, captureShortcut: 'Ctrl + Alt + M' });
    expect(state.systems).toEqual([]);
  });

  it('guarda de onde veio uma tarefa, o que o app estava fazendo com um pedido, e o Automático', () => {
    const sample = buildSampleSnapshot(NOW);
    const picture = {
      ...sample,
      settings: { ...sample.settings, automatic: true },
      aiUsage: { ...sample.aiUsage, automatic: { day: '2026-11-25', used: 42 } },
      inbox: sample.inbox.map((item, index) =>
        index === 0
          ? { ...item, messageIds: ['m-1', 'm-2'], auto: { step: 'organizing' as const, trigger: 'auto' as const, attempts: 1, at: NOW.toISOString() } }
          : item,
      ),
      tasks: sample.tasks.map((task, index) =>
        index === 0
          ? {
              ...task,
              origin: {
                request: { id: 'in-9', text: 'Pedido', from: 'Marina Duarte', source: 'teams' as const, receivedAt: NOW.toISOString(), images: [{ src: 'harness-img://anexos/b.png', width: 10, height: 5 }] },
                draftBy: 'ai' as const,
                automatic: true,
                createdAt: NOW.toISOString(),
                waiting: 'daily-limit' as const,
              },
            }
          : task,
      ),
    };
    const kept = toPersisted(picture, NOW);
    expect(kept.version).toBe(5);
    const back = toSnapshot(migrate(JSON.parse(JSON.stringify(kept))), [], new Set(), NOW);
    expect(back.settings.automatic).toBe(true);
    expect(back.aiUsage.automatic).toEqual({ day: '2026-11-25', used: 42 });
    expect(back.inbox[0]).toEqual(picture.inbox[0]);
    expect(back.tasks[0]!.origin).toEqual(picture.tasks[0]!.origin);
  });

  it('abre um arquivo da 0.4 com o Automático desligado e nada em andamento', () => {
    const state = migrate({
      version: 2,
      tasks: [{ id: 't-1', title: 'Antiga' }],
      inbox: [{ id: 'in-1', text: 'Pedido antigo', source: 'teams' }],
      settings: { prevalidateOnCreate: false },
      aiUsage: { month: '2026-11', used: 12 },
    });
    expect(state.version).toBe(STATE_VERSION);
    expect(state.settings.automatic).toBe(false);
    expect(state.tasks[0]!.origin).toBeUndefined();
    expect(state.inbox[0]!.auto).toBeUndefined();
    expect(state.aiUsage).toEqual({ month: '2026-11', used: 12 });
  });

  it('descarta uma origem sem o pedido dela, e um passo que não conhece', () => {
    const state = migrate({
      version: 3,
      tasks: [
        { id: 't-1', title: 'Sem pedido', origin: { request: { text: 'sem id' }, draftBy: 'ai' } },
        { id: 't-2', title: 'Com pedido', origin: { request: { id: 'in-7', text: 'Pedido', source: 'fax' }, draftBy: 'robô', waiting: 'amanhã' } },
      ],
      inbox: [
        { id: 'in-1', text: 'a', auto: { step: 'pensando' } },
        { id: 'in-2', text: 'b', auto: { step: 'queued', trigger: 'click', attempts: -2 } },
      ],
    });
    expect(state.tasks[0]!.origin).toBeUndefined();
    expect(state.tasks[1]!.origin).toEqual({
      request: { id: 'in-7', text: 'Pedido', source: 'other', receivedAt: new Date(0).toISOString() },
      draftBy: 'person',
      automatic: false,
      createdAt: new Date(0).toISOString(),
    });
    expect(state.inbox[0]!.auto).toBeUndefined();
    expect(state.inbox[1]!.auto).toEqual({ step: 'queued', trigger: 'click', attempts: 0, at: new Date(0).toISOString() });
  });

  it('guarda os prints dos pedidos, das pendências e dos pedidos de onde vieram as tarefas', () => {
    const sample = buildSampleSnapshot(NOW);
    const image = (name: string) => [{ src: `harness-img://anexos/${name}.png`, width: 1, height: 1 }];
    const used = imagesInUse({
      inbox: [{ ...sample.inbox[0]!, images: image('pedido') }],
      pending: [{ ...sample.pending[0]!, images: image('pendencia') }],
      tasks: [
        { ...sample.tasks[0]!, origin: { request: { id: 'in-9', text: 'x', source: 'teams', receivedAt: '', images: image('tarefa') }, draftBy: 'ai', automatic: true, createdAt: '' } },
        sample.tasks[1]!,
      ],
    });
    expect([...used].sort()).toEqual(['harness-img://anexos/pedido.png', 'harness-img://anexos/pendencia.png', 'harness-img://anexos/tarefa.png']);
  });

  it('recusa um arquivo que não é dele, ou que um app mais novo escreveu', () => {
    expect(() => migrate(null)).toThrow();
    expect(() => migrate([1, 2, 3])).toThrow();
    expect(() => migrate({ tasks: [] })).toThrow(/not a Harness data file/);
    expect(() => migrate({ version: STATE_VERSION + 1, tasks: [] })).toThrow(/newer version/);
  });

  it('descreve um começo sem nada conectado: sem pipelines, sem agentes, Teams por copiar e colar', () => {
    const snapshot = toSnapshot(emptyState());
    expect(snapshot.pipelines).toEqual([]);
    expect(snapshot.connections.find((connection) => connection.id === 'teams')?.status).toBe('manual');
    expect(snapshot.features).toEqual(NO_FEATURES);
  });
});
