import { describe, expect, it } from 'vitest';
import { NotAvailableError, createEngine } from '@shared/engine/engine';
import type { Engine, Store } from '@shared/engine/engine';
import { createMemoryStore } from '@shared/engine/memory';
import type { MemoryStore } from '@shared/engine/memory';
import { DEFAULT_SETTINGS, STATE_VERSION, emptyState, migrate, toPersisted, toSnapshot } from '@shared/engine/persisted';
import { NO_FEATURES } from '@shared/rules/features';
import { imagesInUse } from '@shared/rules/images';
import { buildSampleSnapshot } from '@shared/sample/snapshot';

const NOW = new Date(2026, 10, 25, 9, 30);

/** An engine over memory, with ids and a clock that do not depend on the day the test runs. */
async function open(store: Store = createMemoryStore()): Promise<Engine> {
  let sequence = 0;
  return createEngine({ store, now: () => NOW, newId: (prefix) => `${prefix}-n${++sequence}` });
}

describe('the real app, with nothing connected', () => {
  it('opens empty, as the person\'s own data and not the sample', async () => {
    const engine = await open();
    const snapshot = engine.getSnapshot();
    expect(snapshot.isSampleData).toBe(false);
    expect(snapshot.tasks).toEqual([]);
    expect(snapshot.inbox).toEqual([]);
    expect(snapshot.pending).toEqual([]);
    expect(snapshot.settings).toEqual(DEFAULT_SETTINGS);
    expect(snapshot.connections.every((connection) => connection.status !== 'connected')).toBe(true);
  });

  it('keeps a request, turns it into a task, takes a follow-up and remembers where the person stopped', async () => {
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
    // No folders connection: starting creates no branch, whatever was asked.
    expect(tasks[0]!.repositories).toEqual([]);
    expect(pending[0]).toMatchObject({ id: later.id, taskId: task.id, doneAt: NOW.toISOString() });
    expect(seen).toBeGreaterThanOrEqual(7);

    // And all of it is what a new start of the app finds.
    await engine.flush();
    const again = await open(store);
    expect(again.getSnapshot().tasks).toEqual(tasks);
    expect(again.getSnapshot().pending).toEqual(pending);
  });

  it('undoes "it is a follow-up" exactly: the request is back in the inbox as it was', async () => {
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

  it('refuses what needs a connection, and says which', async () => {
    const engine = await open();
    await expect(engine.promote({ taskId: 't-1', environment: 'hml' })).rejects.toBeInstanceOf(NotAvailableError);
    await expect(engine.requestReview('t-1')).rejects.toThrow(/requestReview/);
    // Cards are created from 0.6.0 on.
    await expect(engine.previewCard('t-1')).rejects.toBeInstanceOf(NotAvailableError);
    await expect(engine.createCard('t-1')).rejects.toBeInstanceOf(NotAvailableError);
    await expect(engine.runPipeline({ pipelineId: 'p', branch: 'b', upToStageId: 's' })).rejects.toBeInstanceOf(NotAvailableError);
  });

  it('writes once for a burst of changes, never two writes at the same time, and the last picture wins', async () => {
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

  it('tells the person when keeping fails, and keeps working', async () => {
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

  it('shows a problem with the app until it is gone, without writing anything for it', async () => {
    const store: MemoryStore = createMemoryStore();
    const engine = await open(store);
    engine.setProblem({ kind: 'shortcut-taken', shortcut: 'pick' }, true);
    engine.setProblem({ kind: 'shortcut-taken', shortcut: 'pick' }, true);
    expect(engine.getSnapshot().problems).toEqual([{ kind: 'shortcut-taken', shortcut: 'pick' }]);
    engine.setProblem({ kind: 'shortcut-taken', shortcut: 'pick' }, false);
    expect(engine.getSnapshot().problems).toEqual([]);
    await engine.flush();
    expect(store.saves).toBe(0);
  });

  it('starts with what the store found wrong when reading', async () => {
    const store: Store = { load: async () => ({ state: emptyState(), problems: [{ kind: 'data-restored' }] }), save: async () => undefined };
    expect((await open(store)).getSnapshot().problems).toEqual([{ kind: 'data-restored' }]);
  });
});

describe('what is kept on disk', () => {
  it('reads back exactly what it wrote', () => {
    const sample = toPersisted(buildSampleSnapshot(NOW));
    expect(migrate(JSON.parse(JSON.stringify(sample)))).toEqual(sample);
  });

  it('forgives what is missing or cut short, and drops what makes no sense', () => {
    const state = migrate({
      version: 1,
      tasks: [{ id: 't-1', title: 'Só o título' }, { id: 't-2' }, 'lixo', null],
      inbox: [{ id: 'in-1', text: 'Pedido', source: 'pombo-correio', images: [{ src: 'a.png', width: '40' }, { width: 3 }] }, { text: 'sem id' }],
      pending: [
        { id: 'pe-1', taskId: 't-1', text: 'Da tarefa que existe' },
        { id: 'pe-2', taskId: 't-9', text: 'De uma tarefa que sumiu' },
      ],
      settings: { maxTasksInProgress: 400, pickShortcut: 'Ctrl + Alt + M' },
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
    expect(state.settings).toEqual({ ...DEFAULT_SETTINGS, pickShortcut: 'Ctrl + Alt + M' });
    expect(state.systems).toEqual([]);
  });

  it('keeps where a task came from, what the app was doing with a request, and Automático', () => {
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
    expect(kept.version).toBe(3);
    const back = toSnapshot(migrate(JSON.parse(JSON.stringify(kept))), [], new Set(), NOW);
    expect(back.settings.automatic).toBe(true);
    expect(back.aiUsage.automatic).toEqual({ day: '2026-11-25', used: 42 });
    expect(back.inbox[0]).toEqual(picture.inbox[0]);
    expect(back.tasks[0]!.origin).toEqual(picture.tasks[0]!.origin);
  });

  it('opens a file from 0.4 with Automático off and nothing under way', () => {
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

  it('drops an origin without its request, and a step it does not know', () => {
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

  it('keeps the prints of requests, follow-ups and of the requests tasks came from', () => {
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

  it('refuses a file that is not its own, or that a newer app wrote', () => {
    expect(() => migrate(null)).toThrow();
    expect(() => migrate([1, 2, 3])).toThrow();
    expect(() => migrate({ tasks: [] })).toThrow(/not a Harness data file/);
    expect(() => migrate({ version: STATE_VERSION + 1, tasks: [] })).toThrow(/newer version/);
  });

  it('describes a start with nothing connected: no pipelines, no agents, Teams by copy and paste', () => {
    const snapshot = toSnapshot(emptyState());
    expect(snapshot.pipelines).toEqual([]);
    expect(snapshot.connections.find((connection) => connection.id === 'teams')?.status).toBe('manual');
    expect(snapshot.features).toEqual(NO_FEATURES);
  });
});
