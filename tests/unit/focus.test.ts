import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/api';
import type { Task } from '@shared/domain';
import { STATE_VERSION, emptyState, migrate, toPersisted, toSnapshot } from '@shared/engine/persisted';
import { ALL_FEATURES } from '@shared/rules/features';
import { endFocusOn, focusTask, pauseFocus, recoverFocus, resumeFocus, seenFocus } from '@shared/state/focus';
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
    expect(next.focus).toEqual({ taskId: 't-101', since: at(9), seenAt: at(9), how: 'branch' });
    expect(find(next, 't-101')).toMatchObject({ stage: 'doing', lastActivityAt: at(9), board: { move: { why: 'start', from: 'New', at: at(9) } } });
    expect(find(next, 't-101').history[0]?.at).toBe(at(9));
  });

  it('does not move a card that is under way already, or when cards cannot move', () => {
    const doing = picture([task('t-101', { cardId: 101, stage: 'doing', card: card('Active', 'in-progress') })]);
    expect(find(focusTask(doing, 't-101', 'click', context(at(9))), 't-101').board).toBeUndefined();
    const offline = { ...picture(), features: { ...ALL_FEATURES, cardsMove: false } };
    expect(find(focusTask(offline, 't-101', 'click', context(at(9))), 't-101').board).toBeUndefined();
  });

  it('counts the stretch on the task left behind, and its minutes wait to go to its card', () => {
    let snapshot = focusTask(picture(), 't-101', 'click', context(at(9)));
    snapshot = focusTask(snapshot, 't-local', 'click', context(at(10, 30)));
    expect(snapshot.focus?.taskId).toBe('t-local');
    expect(find(snapshot, 't-101').time).toEqual({ stretches: [{ start: at(9), end: at(10, 30) }], earlier: 0 });
    expect(find(snapshot, 't-101').board?.hours).toEqual({ pending: 90, logged: 0 });
    // A task without a card keeps its time only here.
    snapshot = pauseFocus(snapshot, 'click', context(at(11)));
    expect(find(snapshot, 't-local').time?.stretches).toEqual([{ start: at(10, 30), end: at(11) }]);
    expect(find(snapshot, 't-local').board).toBeUndefined();
  });

  it('keeps the hours off the card when the person said so', () => {
    const base = picture();
    let snapshot = focusTask({ ...base, settings: { ...base.settings, cardHours: false } }, 't-101', 'click', context(at(9)));
    snapshot = pauseFocus(snapshot, 'click', context(at(10)));
    expect(find(snapshot, 't-101').board?.hours).toBeUndefined();
    expect(find(snapshot, 't-101').time?.stretches).toHaveLength(1);
  });

  it('pauses where the person went idle, never later than now, and comes back with one call', () => {
    let snapshot = focusTask(picture(), 't-local', 'click', context(at(9)));
    snapshot = pauseFocus(snapshot, 'away', context(at(10)), at(9, 40));
    expect(snapshot.focus).toBeUndefined();
    expect(snapshot.paused).toEqual({ taskId: 't-local', at: at(9, 40), why: 'away' });
    expect(find(snapshot, 't-local').time?.stretches).toEqual([{ start: at(9), end: at(9, 40) }]);

    snapshot = resumeFocus(snapshot, context(at(10, 5)));
    expect(snapshot.paused).toBeUndefined();
    expect(snapshot.focus).toMatchObject({ taskId: 't-local', since: at(10, 5), how: 'resume' });
    // A moment in the future is now.
    expect(pauseFocus(snapshot, 'called', context(at(10, 10)), at(12)).paused?.at).toBe(at(10, 10));
  });

  it('ends a stretch cut short where it was last seen, when the app opens again', () => {
    let snapshot = focusTask(picture(), 't-local', 'click', context(at(9)));
    snapshot = seenFocus(snapshot, context(at(9, 25)));
    const opened = recoverFocus(snapshot, context(at(14)));
    expect(opened.focus).toBeUndefined();
    expect(opened.paused).toEqual({ taskId: 't-local', at: at(9, 25), why: 'quit' });
    expect(find(opened, 't-local').time?.stretches).toEqual([{ start: at(9), end: at(9, 25) }]);
    // Never seen after it began: nothing counts.
    const right = recoverFocus(focusTask(picture(), 't-local', 'click', context(at(9))), context(at(14)));
    expect(find(right, 't-local').time).toBeUndefined();
  });

  it('lets go of a finished task, and of a task that is gone', () => {
    let snapshot = focusTask(picture(), 't-local', 'click', context(at(9)));
    snapshot = endFocusOn(snapshot, 't-local', context(at(9, 30)));
    expect(snapshot.focus).toBeUndefined();
    expect(snapshot.paused).toBeUndefined();
    expect(find(snapshot, 't-local').time?.stretches).toHaveLength(1);

    const gone = { ...focusTask(picture(), 't-local', 'click', context(at(9))), tasks: [] };
    expect(recoverFocus(gone, context(at(10))).focus).toBeUndefined();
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
  it('reads back the task on, the one paused, the time and what waits for the card', () => {
    let snapshot = focusTask(picture(), 't-101', 'click', context(at(9)));
    snapshot = saveStoppedNote(snapshot, 't-101', 'Parei aqui.', context(at(9, 30)));
    snapshot = focusTask(snapshot, 't-local', 'branch', context(at(10)));
    snapshot = pauseFocus(snapshot, 'called', context(at(10, 20)));
    snapshot = focusTask(snapshot, 't-101', 'resume', context(at(11)));
    const settings = { ...snapshot.settings, sound: true, followBranch: false, workday: { start: '08:30', end: '17:30' }, pauseShortcut: 'Ctrl + Alt + Q' };
    const kept = toPersisted({ ...snapshot, settings, paused: { taskId: 't-local', at: at(10, 20), why: 'called' } });
    expect(kept.version).toBe(STATE_VERSION);
    const back = toSnapshot(migrate(JSON.parse(JSON.stringify(kept))));
    expect(back.focus).toEqual(snapshot.focus);
    expect(back.paused).toEqual({ taskId: 't-local', at: at(10, 20), why: 'called' });
    expect(back.settings).toEqual(settings);
    expect(find(back, 't-101').time).toEqual(find(snapshot, 't-101').time);
    expect(find(back, 't-101').board).toEqual(find(snapshot, 't-101').board);
  });

  it('opens a file from 0.6 with nothing on, and the new settings on their defaults', () => {
    const state = migrate({ version: 3, tasks: [{ id: 't-1', title: 'Antiga' }], settings: { automatic: true } });
    expect(state.version).toBe(STATE_VERSION);
    expect(state.focus).toBeUndefined();
    expect(state.tasks[0]!.time).toBeUndefined();
    expect(state.settings).toMatchObject({ automatic: true, followBranch: true, cardNotes: true, cardHours: true, sound: false, workday: { start: '09:00', end: '18:00' } });
  });

  it('drops what makes no sense: a task on that is gone, a stretch backwards, a day that ends before it starts', () => {
    const state = migrate({
      version: 4,
      tasks: [{ id: 't-1', title: 'Uma', time: { stretches: [{ start: at(10), end: at(9) }, { start: at(9), end: at(9, 30) }, 'lixo'] }, board: { hours: { pending: -5, logged: 'x' }, notes: [{ day: '2026-11-25', lines: [] }], problem: { what: 'tudo', said: 'x' } } }],
      focus: { taskId: 't-9', since: at(9) },
      paused: { taskId: 't-1', at: at(9), why: 'férias' },
      settings: { workday: { start: '18:00', end: '09:00' } },
    });
    expect(state.tasks[0]!.time).toEqual({ stretches: [{ start: at(9), end: at(9, 30) }], earlier: 0 });
    expect(state.tasks[0]!.board).toEqual({ hours: { pending: 0, logged: 0 } });
    expect(state.focus).toBeUndefined();
    expect(state.paused).toEqual({ taskId: 't-1', at: at(9), why: 'click' });
    expect(state.settings.workday).toEqual({ start: '09:00', end: '18:00' });
  });
});

describe('the engine, with the task the person is on', () => {
  it('focuses, pauses with where the person stopped, comes back, and stops the clock when closing', async () => {
    const { createEngine } = await import('@shared/engine/engine');
    const { createMemoryStore } = await import('@shared/engine/memory');
    let clock = new Date(2026, 10, 25, 9, 0);
    const engine = await createEngine({ store: createMemoryStore(), now: () => clock, newId: (prefix) => `${prefix}-1` });
    const request = await engine.addInboxItem({ text: 'Trocar o texto do botão.', source: 'teams' });
    const made = await engine.convertInboxItem(request.id, { title: 'Texto do botão', summary: '', acceptance: [] });

    await engine.focusTask(made.id);
    expect(engine.getSnapshot().focus).toMatchObject({ taskId: made.id, how: 'click' });
    expect(engine.getSnapshot().tasks[0]!.stage).toBe('doing');

    clock = new Date(2026, 10, 25, 9, 40);
    await engine.pauseFocus({ why: 'called', note: '  Falta trocar no rodapé.  ' });
    const paused = engine.getSnapshot();
    expect(paused.paused).toEqual({ taskId: made.id, at: clock.toISOString(), why: 'called' });
    expect(paused.tasks[0]!.stoppedAt?.note).toBe('Falta trocar no rodapé.');
    expect(paused.tasks[0]!.time?.stretches).toEqual([{ start: new Date(2026, 10, 25, 9, 0).toISOString(), end: clock.toISOString() }]);

    clock = new Date(2026, 10, 25, 10, 0);
    await engine.resumeFocus();
    expect(engine.getSnapshot().focus).toMatchObject({ taskId: made.id, how: 'resume' });
    clock = new Date(2026, 10, 25, 10, 5);
    engine.seenFocus();
    expect(engine.getSnapshot().focus?.seenAt).toBe(clock.toISOString());

    clock = new Date(2026, 10, 25, 10, 30);
    engine.dispose();
    expect(engine.getSnapshot().focus).toBeUndefined();
    expect(engine.getSnapshot().paused?.why).toBe('quit');
    expect(engine.getSnapshot().tasks[0]!.time?.stretches).toHaveLength(2);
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
    expect(engine.getSnapshot().paused).toBeUndefined();
  });
});
