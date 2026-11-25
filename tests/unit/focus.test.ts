import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/api';
import type { Task } from '@shared/domain';
import { STATE_VERSION, emptyState, migrate, toPersisted, toSnapshot } from '@shared/engine/persisted';
import { ALL_FEATURES } from '@shared/rules/features';
import { endFocusOn, focusTask, recoverFocus } from '@shared/state/focus';
import { saveStoppedNote } from '@shared/state/transitions';

const at = (hour: number, minute = 0, day = 25): string => new Date(2026, 10, day, hour, minute).toISOString();
const context = (now: string) => ({ now, newId: (prefix: string) => `${prefix}-1` });

function task(id: string, extra: Partial<Task> = {}): Task {
  return {
    id,
    title: `Tarefa ${id}`,
    summary: '',
    acceptance: [],
    priority: 2,
    stage: 'todo',
    lastActivityAt: at(8),
    repositories: [],
    review: { status: 'none' },
    promotions: { dev: { status: 'not-started' }, hml: { status: 'not-started' }, prod: { status: 'not-started' } },
    clientValidation: 'not-sent',
    documents: [],
    history: [],
    ...extra,
  };
}

const card = (state = 'New', category: 'proposed' | 'in-progress' = 'proposed') => ({ url: 'https://dev.azure.com/x/_workitems/edit/101', state, category, type: 'User Story', rev: 3 });

/** A picture with Azure connected, a local task and a card task. */
function picture(tasks: Task[] = [task('t-local'), task('t-101', { cardId: 101, card: card() })]): Snapshot {
  return { ...toSnapshot(emptyState()), features: ALL_FEATURES, tasks };
}

const find = (snapshot: Snapshot, id: string): Task => snapshot.tasks.find((each) => each.id === id)!;

describe('the task the person is on', () => {
  it('starts a task still to do, and its card waits to move to "in progress"', () => {
    const next = focusTask(picture(), 't-101', 'branch', context(at(9)));
    expect(next.focus).toEqual({ taskId: 't-101', since: at(9), how: 'branch' });
    expect(find(next, 't-101')).toMatchObject({ stage: 'doing', lastActivityAt: at(9), board: { move: { why: 'start', from: 'New', at: at(9) } } });
    expect(find(next, 't-101').history[0]?.at).toBe(at(9));
  });

  it('does not move a card that is under way already, or when cards cannot move', () => {
    const doing = picture([task('t-101', { cardId: 101, stage: 'doing', card: card('Active', 'in-progress') })]);
    expect(find(focusTask(doing, 't-101', 'click', context(at(9))), 't-101').board).toBeUndefined();
    const offline = { ...picture(), features: { ...ALL_FEATURES, cardsMove: false } };
    expect(find(focusTask(offline, 't-101', 'click', context(at(9))), 't-101').board).toBeUndefined();
  });

  it('switches from one task to another, and nothing is timed on either', () => {
    let snapshot = focusTask(picture(), 't-101', 'click', context(at(9)));
    snapshot = focusTask(snapshot, 't-local', 'branch', context(at(11)));
    expect(snapshot.focus).toEqual({ taskId: 't-local', since: at(11), how: 'branch' });
    expect(find(snapshot, 't-101')).not.toHaveProperty('time');
    expect(find(snapshot, 't-101').board).not.toHaveProperty('hours');
  });

  it('lets go of a finished task, and of a task that is gone or finished when the app opens', () => {
    const on = focusTask(picture(), 't-local', 'click', context(at(9)));
    expect(endFocusOn(on, 't-local', context(at(9, 30))).focus).toBeUndefined();
    expect(endFocusOn(on, 't-101', context(at(9, 30))).focus).toEqual(on.focus);

    // When the app opens, the task the person was on is still the one.
    expect(recoverFocus(on, context(at(10))).focus).toEqual(on.focus);
    expect(recoverFocus({ ...on, tasks: [] }, context(at(10))).focus).toBeUndefined();
    const finished = { ...on, tasks: on.tasks.map((each) => (each.id === 't-local' ? { ...each, stage: 'done' as const } : each)) };
    expect(recoverFocus(finished, context(at(10))).focus).toBeUndefined();
  });

  it('does nothing for a finished task, or for the one already on', () => {
    const done = picture([task('t-1', { stage: 'done' })]);
    expect(focusTask(done, 't-1', 'click', context(at(9)))).toBe(done);
    const on = focusTask(picture(), 't-local', 'click', context(at(9)));
    expect(focusTask(on, 't-local', 'branch', context(at(9, 5)))).toBe(on);
  });
});

describe('"onde parei" on the card', () => {
  it('joins today\'s comment, once per thing said', () => {
    let snapshot = saveStoppedNote(picture(), 't-101', 'Falta o teste da noite.', context(at(10)));
    snapshot = saveStoppedNote(snapshot, 't-101', 'Falta o teste da noite.', context(at(10, 5)));
    snapshot = saveStoppedNote(snapshot, 't-101', 'Teste feito; falta subir.', context(at(15)));
    expect(find(snapshot, 't-101').board?.notes).toEqual([
      { day: '2026-11-25', lines: [{ at: at(10), note: 'Falta o teste da noite.' }, { at: at(15), note: 'Teste feito; falta subir.' }], sent: 0 },
    ]);
    // A new day is a new comment; only the last days wait to be sent.
    for (const day of [26, 27, 28]) snapshot = saveStoppedNote(snapshot, 't-101', `Dia ${day}`, context(at(10, 0, day)));
    expect(find(snapshot, 't-101').board?.notes?.map((note) => note.day)).toEqual(['2026-11-26', '2026-11-27', '2026-11-28']);
  });

  it('stays on this computer for a task without a card, or when the person said so', () => {
    expect(find(saveStoppedNote(picture(), 't-local', 'Parei aqui.', context(at(10))), 't-local').board).toBeUndefined();
    const base = picture();
    const quiet = saveStoppedNote({ ...base, settings: { ...base.settings, cardNotes: false } }, 't-101', 'Parei aqui.', context(at(10)));
    expect(find(quiet, 't-101').board).toBeUndefined();
    expect(find(quiet, 't-101').stoppedAt).toEqual({ note: 'Parei aqui.', at: at(10) });
  });
});

describe('kept on disk (version 4)', () => {
  it('reads back the task on and what waits for the card', () => {
    let snapshot = focusTask(picture(), 't-101', 'branch', context(at(9)));
    snapshot = saveStoppedNote(snapshot, 't-101', 'Parei no teste.', context(at(9, 30)));
    const kept = toPersisted(snapshot);
    expect(kept.version).toBe(STATE_VERSION);
    const back = toSnapshot(migrate(JSON.parse(JSON.stringify(kept))));
    expect(back.focus).toEqual({ taskId: 't-101', since: at(9), how: 'branch' });
    expect(find(back, 't-101').board).toMatchObject({ move: { why: 'start' }, notes: [{ day: '2026-11-25', sent: 0 }] });
  });

  it('opens a file from 0.6 with nothing on, and the new settings on their defaults', () => {
    const state = migrate({ version: 3, tasks: [{ id: 't-1', title: 'Antiga' }], settings: { automatic: true } });
    expect(state.version).toBe(STATE_VERSION);
    expect(state.focus).toBeUndefined();
    expect(state.settings).toMatchObject({ automatic: true, followBranch: true, cardNotes: true, sound: false, workday: { start: '09:00', end: '18:00' } });
  });

  it('opens a file from 0.7 or 0.8 and leaves out the timing: the time on tasks, the hours for the card and the task paused', () => {
    const state = migrate({
      version: 4,
      tasks: [
        {
          id: 't-101',
          title: 'Com card',
          stage: 'doing',
          time: { stretches: [{ start: at(9), end: at(10) }], earlier: 30 },
          board: { hours: { pending: 20, logged: 60 }, hoursField: 'yes', notes: [{ day: '2026-11-25', lines: [{ at: at(10), note: 'Parei.' }], sent: 1 }] },
        },
      ],
      settings: { cardHours: true },
      focus: { taskId: 't-101', since: at(9), seenAt: at(9, 50), how: 'resume' },
      paused: { taskId: 't-101', at: at(10), why: 'meeting' },
    });
    expect(state.tasks[0]).not.toHaveProperty('time');
    expect(state.tasks[0]!.board).toEqual({ notes: [{ day: '2026-11-25', lines: [{ at: at(10), note: 'Parei.' }], sent: 1 }] });
    expect(state.settings).not.toHaveProperty('cardHours');
    // "Coming back to it" was a way to be on a task; now it is a click.
    expect(state.focus).toEqual({ taskId: 't-101', since: at(9), how: 'click' });
    const written = JSON.stringify(toPersisted(toSnapshot(state)));
    expect(written).not.toContain('paused');
    expect(written).not.toContain('stretches');
  });
});

describe('the engine, with the task the person is on', () => {
  it('puts a task on, keeps where the person stopped, and keeps the task on when the app closes', async () => {
    const { createEngine } = await import('@shared/engine/engine');
    const { createMemoryStore } = await import('@shared/engine/memory');
    const engine = await createEngine({ store: createMemoryStore(), now: () => new Date(2026, 10, 25, 9, 0), newId: (prefix) => `${prefix}-1` });
    const request = await engine.addInboxItem({ text: 'Trocar o texto do botão.', source: 'teams' });
    const made = await engine.convertInboxItem(request.id, { title: 'Texto do botão', summary: '', acceptance: [] });

    await engine.focusTask(made.id);
    expect(engine.getSnapshot().focus).toMatchObject({ taskId: made.id, how: 'click' });
    expect(engine.getSnapshot().tasks[0]!.stage).toBe('doing');

    await engine.saveStoppedNote(made.id, 'Falta trocar no rodapé.');
    expect(engine.getSnapshot().tasks[0]!.stoppedAt?.note).toBe('Falta trocar no rodapé.');
    // Noting where the person stopped stops nothing.
    expect(engine.getSnapshot().focus?.taskId).toBe(made.id);

    engine.dispose();
    expect(engine.getSnapshot().focus?.taskId).toBe(made.id);
  });

  it('lets go of a task the person finishes', async () => {
    const { createEngine } = await import('@shared/engine/engine');
    const { createMemoryStore } = await import('@shared/engine/memory');
    const engine = await createEngine({ store: createMemoryStore(), now: () => new Date(2026, 10, 25, 9, 0), newId: (prefix) => `${prefix}-1` });
    const request = await engine.addInboxItem({ text: 'Pedido', source: 'teams' });
    const made = await engine.convertInboxItem(request.id, { title: 'Pedido', summary: '', acceptance: [] });
    await engine.focusTask(made.id);
    await engine.moveTask(made.id, 'done');
    expect(engine.getSnapshot().focus).toBeUndefined();
  });
});
