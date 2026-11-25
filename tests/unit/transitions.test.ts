import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/api';
import { buildSampleSnapshot } from '@shared/sample/snapshot';
import * as change from '@shared/state/transitions';
import type { ChangeContext } from '@shared/state/transitions';

const NOW = new Date(2026, 10, 25, 9, 30);
const LATER = '2026-11-25T15:00:00.000Z';

function context(): ChangeContext {
  let sequence = 0;
  return { now: LATER, newId: (prefix) => `${prefix}-x${++sequence}` };
}

const start = (): Snapshot => buildSampleSnapshot(NOW);

describe('requests', () => {
  it('files a new request at the top of the inbox without touching the rest', () => {
    const before = start();
    const { snapshot, result } = change.addInboxItem(before, { text: 'Trocar o texto do botão.', source: 'other' }, context());

    expect(result).toEqual({ id: 'in-x1', receivedAt: LATER, text: 'Trocar o texto do botão.', source: 'other' });
    expect(snapshot.inbox[0]).toBe(result);
    expect(snapshot.inbox).toHaveLength(before.inbox.length + 1);
    // The picture before the change is left as it was.
    expect(before.inbox).toHaveLength(3);
    expect(snapshot.tasks).toBe(before.tasks);
  });

  it('turns a request into a task that lives on this computer until it has a card', () => {
    const draft = { title: 'Histórico de aprovações', summary: 'Ver quem já aprovou.', acceptance: [], priority: 1 as const };
    const { snapshot, result } = change.convertInboxItem(start(), 'in-2', draft, context());

    expect(result).toMatchObject({ id: 't-x1', stage: 'todo', priority: 1, requestedBy: 'Carlos Lima' });
    expect(result.cardId).toBeUndefined();
    expect(result.history[0]?.text).toBe('Tarefa criada a partir de um pedido de Carlos Lima.');
    expect(snapshot.inbox.some((item) => item.id === 'in-2')).toBe(false);
    expect(snapshot.tasks[0]).toBe(result);
  });

  it('keeps the request on the task it became, with its prints and messages, exactly as it was', () => {
    const before = start();
    const picked = change.addInboxItem(
      before,
      {
        text: 'O PDF sai sem o total.',
        from: 'Marina Duarte',
        source: 'teams',
        images: [{ src: 'harness-img://anexos/a1.png', width: 640, height: 120 }],
        messageIds: ['1732530000000'],
      },
      context(),
    );
    const draft = { title: 'Total no PDF', summary: 'O PDF sai sem o total.', acceptance: [] };
    const { result } = change.convertInboxItem(picked.snapshot, picked.result.id, draft, context());

    expect(result.origin).toEqual({
      request: {
        id: picked.result.id,
        text: 'O PDF sai sem o total.',
        from: 'Marina Duarte',
        source: 'teams',
        receivedAt: LATER,
        systemId: undefined,
        images: [{ src: 'harness-img://anexos/a1.png', width: 640, height: 120 }],
        messageIds: ['1732530000000'],
      },
      draftBy: 'person',
      automatic: false,
      createdAt: LATER,
    });
  });

  it('names the task after its card when one was created for it', () => {
    const draft = { title: 'Histórico de aprovações', summary: '', acceptance: [] };
    const { result } = change.convertInboxItem(start(), 'in-2', draft, context(), { cardId: 5200 });
    expect(result).toMatchObject({ id: 't-5200', cardId: 5200 });
    expect(result.history[0]?.text).toBe('Card criado a partir de um pedido de Carlos Lima.');
  });

  it('refuses a request that is not there', () => {
    const draft = { title: 'x', summary: '', acceptance: [] };
    expect(() => change.convertInboxItem(start(), 'missing', draft, context())).toThrow(/Unknown request/);
  });
});

describe('follow-ups', () => {
  it('moves a request under a task and back, keeping its id', () => {
    const before = start();
    const attached = change.attachRequestToTask(before, 'in-1', 't-4521', context());

    expect(attached.result).toMatchObject({ id: 'in-1', taskId: 't-4521', from: 'Marina Duarte', source: 'teams' });
    expect(attached.result.text).toBe(before.inbox[0]!.text);
    expect(attached.result.createdAt).toBe(before.inbox[0]!.receivedAt);
    expect(attached.snapshot.inbox.some((item) => item.id === 'in-1')).toBe(false);
    expect(attached.snapshot.pending[0]).toBe(attached.result);
    // Writing it down is noted on the task, but does not count as working on it.
    const task = attached.snapshot.tasks.find((candidate) => candidate.id === 't-4521')!;
    expect(task.history[0]?.text).toBe('Nova pendência anotada.');
    expect(task.lastActivityAt).toBe(before.tasks.find((candidate) => candidate.id === 't-4521')!.lastActivityAt);

    const undone = change.detachPending(attached.snapshot, 'in-1');
    expect(undone.result).toMatchObject({ id: 'in-1', text: before.inbox[0]!.text, from: 'Marina Duarte', systemId: 'portal' });
    expect(undone.snapshot.inbox[0]).toBe(undone.result);
    expect(undone.snapshot.pending).toHaveLength(before.pending.length);
  });

  it('adds one by hand, ticks it off and unticks it', () => {
    const added = change.addPending(start(), 't-5120', { text: 'Conferir o lote grande.', source: 'other' }, context());
    expect(added.result).toEqual({ id: 'pe-x1', taskId: 't-5120', createdAt: LATER, text: 'Conferir o lote grande.', source: 'other' });

    const done = change.setPendingDone(added.snapshot, 'pe-x1', true, context());
    expect(done.pending.find((item) => item.id === 'pe-x1')?.doneAt).toBe(LATER);

    const reopened = change.setPendingDone(done, 'pe-x1', false, context());
    expect(reopened.pending.find((item) => item.id === 'pe-x1')).not.toHaveProperty('doneAt');

    expect(change.removePending(reopened, 'pe-x1').pending.some((item) => item.id === 'pe-x1')).toBe(false);
  });

  it('refuses a task or a follow-up that is not there', () => {
    expect(() => change.attachRequestToTask(start(), 'in-1', 'missing', context())).toThrow(/Unknown task/);
    expect(() => change.addPending(start(), 'missing', { text: 'x', source: 'other' }, context())).toThrow(/Unknown task/);
    expect(() => change.setPendingDone(start(), 'missing', true, context())).toThrow(/Unknown follow-up/);
    expect(() => change.detachPending(start(), 'missing')).toThrow(/Unknown follow-up/);
  });
});

describe('tasks', () => {
  it('moves a task by hand and writes it in the history', () => {
    const moved = change.moveTask(start(), 't-5133', 'doing', context());
    const task = moved.tasks.find((candidate) => candidate.id === 't-5133')!;
    expect(task).toMatchObject({ stage: 'doing', lastActivityAt: LATER });
    expect(task.history[0]).toEqual({ at: LATER, text: 'Movida para “Fazendo”.' });
  });

  it('does nothing when the task is already there', () => {
    const before = start();
    const same = change.moveTask(before, 't-5133', 'todo', context());
    expect(same.tasks.find((candidate) => candidate.id === 't-5133')).toBe(before.tasks.find((candidate) => candidate.id === 't-5133'));
  });

  it('starts a task with its repositories, or with none when no folder is connected', () => {
    const withRepositories = change.startTask(
      start(),
      { taskId: 't-5133', repositoryIds: ['approver-api', 'approver-web'], branch: 'feature/5133-filtro-centro-custo' },
      context(),
    );
    const started = withRepositories.tasks.find((candidate) => candidate.id === 't-5133')!;
    expect(started.stage).toBe('doing');
    expect(started.repositories.map((entry) => entry.repositoryId)).toEqual(['approver-api', 'approver-web']);
    expect(started.history[0]?.text).toBe('Tarefa iniciada. Pasta criada com approver-api e approver-web.');

    const plain = change.startTask(start(), { taskId: 't-5133', repositoryIds: [], branch: '' }, context());
    expect(plain.tasks.find((candidate) => candidate.id === 't-5133')!.history[0]?.text).toBe('Tarefa iniciada.');
  });

  it('keeps the note of where the person stopped', () => {
    const noted = change.saveStoppedNote(start(), 't-5120', 'Falta o teste do lote grande.', context());
    const task = noted.tasks.find((candidate) => candidate.id === 't-5120')!;
    expect(task.stoppedAt).toEqual({ note: 'Falta o teste do lote grande.', at: LATER });
    expect(task.history[0]?.text).toBe('Você anotou onde parou.');
  });
});

describe('settings', () => {
  it('changes only what was asked', () => {
    const before = start();
    const after = change.saveSettings(before, { maxTasksInProgress: 5 });
    expect(after.settings).toEqual({ ...before.settings, maxTasksInProgress: 5 });
  });

  it('adds a system it does not know and replaces one it does', () => {
    const before = start();
    const [portal] = before.systems;
    const renamed = change.saveSystem(before, { ...portal!, name: 'Portal' });
    expect(renamed.systems).toHaveLength(before.systems.length);
    expect(renamed.systems[0]?.name).toBe('Portal');

    const added = change.saveSystem(before, { ...portal!, id: 'novo', name: 'Novo' });
    expect(added.systems.map((system) => system.id)).toEqual(['portal', 'approver', 'novo']);
  });
});
