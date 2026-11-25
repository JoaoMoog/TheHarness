import { describe, expect, it } from 'vitest';
import type { Task } from '@shared/domain';
import { createEngine } from '@shared/engine/engine';
import { createMemoryStore } from '@shared/engine/memory';
import { emptyState } from '@shared/engine/persisted';
import type { PersistedState } from '@shared/engine/persisted';
import { CardChangedError, CardRefusedError, ConnectError } from '@shared/engine/services';
import type { AzureService, CardComment, CardFieldChange, CardNow, CardState } from '@shared/engine/services';
import { isNoteOf } from '@shared/rules/cards';

const ORG = 'https://dev.azure.com/empresa';
const URL_OF = (id: number): string => `${ORG}/Pagamentos/_workitems/edit/${id}`;
const STATES: Record<string, CardState[]> = {
  Bug: [
    { name: 'New', category: 'proposed' },
    { name: 'Active', category: 'in-progress' },
    { name: 'Closed', category: 'completed' },
  ],
  'User Story': [
    { name: 'New', category: 'proposed' },
    { name: 'Active', category: 'in-progress' },
    { name: 'Resolved', category: 'resolved' },
    { name: 'Closed', category: 'completed' },
  ],
};

function task(id: string, cardId: number, type: string, state: string, category: Task['card'] extends infer C ? (C extends { category: infer K } ? K : never) : never, stage: Task['stage']): Task {
  return {
    id,
    cardId,
    title: `Card ${cardId}`,
    summary: '',
    acceptance: [],
    priority: 2,
    stage,
    lastActivityAt: '2026-11-25T08:00:00.000Z',
    repositories: [],
    review: { status: 'none' },
    promotions: { dev: { status: 'not-started' }, hml: { status: 'not-started' }, prod: { status: 'not-started' } },
    clientValidation: 'not-sent',
    documents: [],
    history: [],
    card: { url: URL_OF(cardId), state, category, type, rev: 1 },
  };
}

/** Azure as the test plays it: two cards, a call log, and what goes wrong on purpose. */
function scriptedAzure() {
  const cards = new Map<number, CardNow & { type: string }>([
    [102, { rev: 1, state: 'New', category: 'proposed', done: 1, left: 4, type: 'Bug' }],
    [101, { rev: 1, state: 'Active', category: 'in-progress', done: null, left: null, type: 'User Story' }],
  ]);
  const comments = new Map<number, CardComment[]>();
  const log: string[] = [];
  const fail: { change?: Error[]; comment?: Error[] } = {};
  let commentId = 700;
  const azure: Partial<AzureService> = {
    async statesOf(_org, _project, type) {
      return STATES[type] ?? [];
    },
    async hasHours(_org, _project, type) {
      log.push(`fields ${type}`);
      return type === 'Bug';
    },
    async cardNow(_org, id) {
      log.push(`read ${id}`);
      const { type: _type, ...now } = cards.get(id)!;
      return now;
    },
    async changeCard(_org, id, changes: CardFieldChange[], rev) {
      log.push(`change ${id}@${rev} ${changes.map((change) => `${change.path.split('.').at(-1)}=${change.value}`).join(' ')}`);
      const planned = fail.change?.shift();
      if (planned) throw planned;
      const card = cards.get(id)!;
      if (card.rev !== rev) throw new CardChangedError();
      for (const change of changes) {
        if (change.path === '/fields/System.State') {
          card.state = String(change.value);
          card.category = STATES[card.type]!.find((state) => state.name === change.value)!.category;
        }
        if (change.path.endsWith('CompletedWork')) card.done = Number(change.value);
        if (change.path.endsWith('RemainingWork')) card.left = Number(change.value);
      }
      card.rev += 1;
      const { type: _type, ...now } = card;
      return now;
    },
    async comments(_org, _project, id) {
      return [...(comments.get(id) ?? [])].reverse();
    },
    async saveComment(_org, _project, id, text, existing) {
      log.push(`comment ${id}${existing ? ` #${existing}` : ' new'}`);
      const planned = fail.comment?.shift();
      if (planned) throw planned;
      const list = comments.get(id) ?? [];
      const number = existing ?? ++commentId;
      comments.set(id, [...list.filter((comment) => comment.id !== number), { id: number, text }]);
      return number;
    },
  };
  return { azure, cards, comments, log, fail };
}

/** The app with Azure connected, a bug still new (102) and a story under way (101). */
async function open(azure: Partial<AzureService>, extra: { settings?: Partial<PersistedState['settings']>; tasks?: Task[]; hoursStep?: number } = {}) {
  let clock = new Date(2026, 10, 25, 9, 0);
  const state: PersistedState = {
    ...emptyState(),
    tasks: extra.tasks ?? [task('t-102', 102, 'Bug', 'New', 'proposed', 'todo'), task('t-101', 101, 'User Story', 'Active', 'in-progress', 'doing')],
    variables: { AZURE_DEVOPS_ORG: { value: ORG, source: 'connect' } },
    connections: [{ id: 'azure', connected: true, account: 'voce@empresa.com.br', method: 'pat', checkedAt: '2026-11-25T08:00:00.000Z' }],
  };
  state.settings = { ...state.settings, ...extra.settings };
  const store = createMemoryStore(state);
  const engine = await createEngine({
    store,
    now: () => clock,
    newId: (prefix) => `${prefix}-1`,
    services: { azure: azure as AzureService },
    hoursStep: extra.hoursStep,
  });
  const taskOf = (id: string): Task => engine.getSnapshot().tasks.find((each) => each.id === id)!;
  /** Lets the sending that a call started finish. */
  const settle = async (): Promise<void> => {
    for (let round = 0; round < 20; round++) await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return { engine, store, taskOf, settle, at: (hour: number, minute = 0) => (clock = new Date(2026, 10, 25, hour, minute)) };
}

describe('the card follows the person: starting', () => {
  it('moves a new card to its first "in progress" state, only if it is still as read, and "Desfazer" takes it back', async () => {
    const azure = scriptedAzure();
    const { engine, taskOf, settle } = await open(azure.azure);
    await engine.focusTask('t-102', 'branch');
    await settle();
    expect(azure.log).toContain('change 102@1 State=Active');
    expect(taskOf('t-102').card).toMatchObject({ state: 'Active', category: 'in-progress', rev: 2 });
    expect(taskOf('t-102').board?.move).toBeUndefined();
    expect(taskOf('t-102').board?.moved).toMatchObject({ from: 'New', to: 'Active' });
    expect(taskOf('t-102').history[0]?.text).toBe('O card 102 foi para Active.');

    await engine.undoCardMove('t-102');
    await settle();
    expect(azure.log).toContain('change 102@2 State=New');
    expect(taskOf('t-102').card?.state).toBe('New');
    expect(taskOf('t-102').board?.moved).toBeUndefined();
    // "Not this one": the task is no longer the one the person is on.
    expect(engine.getSnapshot().focus).toBeUndefined();
  });

  it('leaves alone a card already under way', async () => {
    const azure = scriptedAzure();
    const { engine, settle } = await open(azure.azure);
    await engine.focusTask('t-101');
    await settle();
    expect(azure.log.filter((line) => line.startsWith('change'))).toEqual([]);
  });

  it('reads the card again when it changed meanwhile, and sends nothing when someone moved it already', async () => {
    const azure = scriptedAzure();
    azure.cards.get(102)!.rev = 5;
    const { engine, taskOf, settle } = await open(azure.azure);
    await engine.focusTask('t-102');
    await settle();
    expect(azure.log.filter((line) => line.startsWith('change'))).toEqual(['change 102@1 State=Active', 'change 102@5 State=Active']);
    expect(taskOf('t-102').card?.rev).toBe(6);

    const moved = scriptedAzure();
    Object.assign(moved.cards.get(102)!, { rev: 3, state: 'Active', category: 'in-progress' });
    const second = await open(moved.azure);
    await second.engine.focusTask('t-102');
    await second.settle();
    expect(moved.log.filter((line) => line.startsWith('change'))).toEqual(['change 102@1 State=Active']);
    expect(second.taskOf('t-102').board?.move).toBeUndefined();
    expect(second.taskOf('t-102').card).toMatchObject({ state: 'Active', rev: 3 });
  });

  it('keeps Azure’s "no" on the task, in its words, and does not ask again soon', async () => {
    const azure = scriptedAzure();
    azure.fail.change = [new CardRefusedError('TF401320: Rule Error for field Remaining Work. Error code: Required.')];
    const { engine, taskOf, settle } = await open(azure.azure);
    await engine.focusTask('t-102');
    await settle();
    expect(taskOf('t-102').board?.problem).toMatchObject({ what: 'move', said: 'TF401320: Rule Error for field Remaining Work. Error code: Required.' });
    expect(taskOf('t-102').board?.move).toBeUndefined();
  });

  it('keeps what could not go out (no network) and sends it at the next reading', async () => {
    const azure = scriptedAzure();
    azure.fail.change = [new ConnectError('offline')];
    const { engine, taskOf, settle } = await open(azure.azure, { tasks: [task('t-102', 102, 'Bug', 'New', 'proposed', 'todo')] });
    await engine.focusTask('t-102');
    await settle();
    expect(taskOf('t-102').board?.move).toMatchObject({ why: 'start', from: 'New' });
    await engine.refreshCards().catch(() => undefined);
    await settle();
    expect(taskOf('t-102').card?.state).toBe('Active');
  });
});

describe('the card follows the person: hours', () => {
  it('sends the time in whole steps, done up and left down, and keeps the rest', async () => {
    const azure = scriptedAzure();
    const { engine, taskOf, settle, at } = await open(azure.azure);
    await engine.focusTask('t-102');
    await settle();
    at(9, 40);
    await engine.pauseFocus({ why: 'called' });
    await settle();
    // 40 minutes: 30 go now (0.5 h), 10 wait for the next step.
    expect(azure.log).toContain('change 102@2 CompletedWork=1.5 RemainingWork=3.5');
    expect(taskOf('t-102').board?.hours).toEqual({ pending: 10, logged: 30 });
    expect(taskOf('t-102').board?.hoursField).toBe('yes');
  });

  it('does not add twice a write cut short that Azure did take', async () => {
    const azure = scriptedAzure();
    // Azure took 30 minutes (1 → 1.5), and the app closed before writing it down.
    Object.assign(azure.cards.get(102)!, { rev: 2, done: 1.5, left: 3.5 });
    const cut = task('t-102', 102, 'Bug', 'New', 'proposed', 'doing');
    cut.board = { hoursField: 'yes', hours: { pending: 40, logged: 0, sending: { minutes: 30, doneBefore: 1, leftBefore: 4, rev: 1 } } };
    const { taskOf, settle } = await open(azure.azure, { tasks: [cut] });
    await settle();
    expect(azure.log.filter((line) => line.startsWith('change'))).toEqual([]);
    expect(taskOf('t-102').board?.hours).toEqual({ pending: 10, logged: 30 });
  });

  it('keeps the hours here when the card’s type has none, or when the person said so', async () => {
    const azure = scriptedAzure();
    const { engine, taskOf, settle, at } = await open(azure.azure);
    await engine.focusTask('t-101');
    at(10, 0);
    await engine.pauseFocus();
    await settle();
    expect(taskOf('t-101').board?.hoursField).toBe('no');
    expect(taskOf('t-101').board?.hours?.pending).toBe(60);
    expect(azure.log.filter((line) => line.startsWith('change'))).toEqual([]);

    const quiet = scriptedAzure();
    const second = await open(quiet.azure, { settings: { cardHours: false } });
    await second.engine.focusTask('t-101');
    second.at(10, 0);
    await second.engine.pauseFocus();
    await second.settle();
    expect(second.taskOf('t-101').board?.hours).toBeUndefined();
    expect(quiet.log.filter((line) => line.startsWith('fields'))).toEqual([]);
  });
});

describe('the card follows the person: "onde parei"', () => {
  it('is one comment a day: made once, then changed', async () => {
    const azure = scriptedAzure();
    const { engine, taskOf, settle, at } = await open(azure.azure);
    await engine.saveStoppedNote('t-101', 'Falta o teste da noite.');
    await settle();
    at(15, 10);
    await engine.saveStoppedNote('t-101', 'Teste feito; falta subir.');
    await settle();
    expect(azure.log.filter((line) => line.startsWith('comment'))).toEqual(['comment 101 new', 'comment 101 #701']);
    const [comment] = azure.comments.get(101)!;
    expect(isNoteOf('2026-11-25', comment!.text)).toBe(true);
    expect(comment!.text).toContain('Falta o teste da noite.');
    expect(comment!.text).toContain('Teste feito; falta subir.');
    expect(taskOf('t-101').board?.notes).toEqual([expect.objectContaining({ id: 701, sent: 2 })]);
  });

  it('finds its own comment after a cut, instead of writing another', async () => {
    const azure = scriptedAzure();
    azure.comments.set(101, [{ id: 650, text: '<p><b>Onde parei, 25/11</b> <i>(anotado no Harness)</i></p><ul><li>10:00 — Começo.</li></ul>' }]);
    const cut = task('t-101', 101, 'User Story', 'Active', 'in-progress', 'doing');
    cut.board = { notes: [{ day: '2026-11-25', lines: [{ at: new Date(2026, 10, 25, 10).toISOString(), note: 'Começo.' }, { at: new Date(2026, 10, 25, 11).toISOString(), note: 'Meio.' }], sent: 0 }] };
    const { taskOf, settle } = await open(azure.azure, { tasks: [cut] });
    await settle();
    expect(azure.log.filter((line) => line.startsWith('comment'))).toEqual(['comment 101 #650']);
    expect(taskOf('t-101').board?.notes?.[0]).toMatchObject({ id: 650, sent: 2 });
  });
});

describe('"Concluir"', () => {
  it('shows where the card goes, and the task is done once Azure took it', async () => {
    const azure = scriptedAzure();
    const { engine, taskOf, settle } = await open(azure.azure);
    await engine.focusTask('t-101');
    expect(await engine.previewConclude('t-101')).toEqual({ from: 'Active', to: 'Resolved' });
    // A type with no "resolved" state is closed.
    expect(await engine.previewConclude('t-102')).toEqual({ from: 'New', to: 'Closed' });
    await engine.concludeTask('t-101');
    await settle();
    expect(azure.log).toContain('change 101@1 State=Resolved');
    expect(taskOf('t-101')).toMatchObject({ stage: 'done', card: { state: 'Resolved', category: 'resolved' } });
    expect(engine.getSnapshot().focus).toBeUndefined();
  });

  it('is done here for a task without a card, and says so when Azure cannot be reached', async () => {
    const azure = scriptedAzure();
    const local = { ...task('t-1', 0, 'Bug', '', 'proposed', 'doing') };
    delete local.card;
    delete local.cardId;
    const { engine, taskOf } = await open(azure.azure, { tasks: [local, task('t-101', 101, 'User Story', 'Active', 'in-progress', 'doing')] });
    await engine.concludeTask('t-1');
    expect(taskOf('t-1').stage).toBe('done');

    azure.azure.statesOf = async () => {
      throw new ConnectError('offline');
    };
    await expect(engine.concludeTask('t-101')).rejects.toMatchObject({ kind: 'offline' });
    expect(taskOf('t-101').stage).toBe('doing');
  });
});

describe('nothing reaches Azure', () => {
  it('without Azure connected: the task starts, its card stays as it is', async () => {
    const azure = scriptedAzure();
    const engine = await createEngine({
      store: createMemoryStore({ ...emptyState(), tasks: [task('t-102', 102, 'Bug', 'New', 'proposed', 'todo')] }),
      services: { azure: azure.azure as AzureService },
    });
    await engine.focusTask('t-102');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(engine.getSnapshot().tasks[0]).toMatchObject({ stage: 'doing', card: { state: 'New' } });
    expect(engine.getSnapshot().tasks[0]?.board).toBeUndefined();
    expect(azure.log).toEqual([]);
  });
});
