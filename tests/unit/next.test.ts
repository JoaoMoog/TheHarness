import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/api';
import type { Prevalidation, Task } from '@shared/domain';
import { DEFAULT_SETTINGS } from '@shared/engine/persisted';
import { firstStepOf, minutesLeftToday, suggestNext, suggestions } from '@shared/rules/next';

/** Wednesday, 25 November 2026, 10:00. */
const NOW = new Date(2026, 10, 25, 10, 0);
const NOT_STARTED = { status: 'not-started' } as const;

function task(id: string, extra: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    summary: '',
    acceptance: [],
    priority: 2,
    stage: 'todo',
    lastActivityAt: NOW.toISOString(),
    repositories: [],
    review: { status: 'none' },
    promotions: { dev: NOT_STARTED, hml: NOT_STARTED, prod: NOT_STARTED },
    clientValidation: 'not-sent',
    documents: [],
    history: [],
    ...extra,
  };
}

function run(extra: Partial<Prevalidation>): Prevalidation {
  return { runId: 'r', status: 'done', startedAt: NOW.toISOString(), findings: [], usedNoteIds: [], codeRead: [], ...extra };
}

function picture(tasks: Task[], extra: Partial<Snapshot> = {}): Pick<Snapshot, 'tasks' | 'pending' | 'settings' | 'focus'> {
  return { tasks, pending: [], settings: { ...DEFAULT_SETTINGS }, ...extra };
}

const first = (snapshot: ReturnType<typeof picture>, options = {}) => suggestNext(snapshot, NOW, options);

describe('"Por onde começo?"', () => {
  it('puts first what has a time today, then what is late or due, urgent tasks before the rest', () => {
    const tasks = [
      task('qualquer'),
      task('vence-amanha', { dueOn: '2026-11-26' }),
      task('atrasada', { dueOn: '2026-11-23' }),
      task('urgente-hoje', { dueOn: '2026-11-25', priority: 1 }),
      task('subida', { promotions: { dev: NOT_STARTED, hml: { status: 'scheduled', scheduledFor: new Date(2026, 10, 25, 14, 0).toISOString() }, prod: NOT_STARTED } }),
    ];
    expect(suggestions(picture(tasks), NOW).map((each) => each.taskId)).toEqual(['subida', 'urgente-hoje', 'atrasada', 'vence-amanha', 'qualquer']);
    expect(first(picture(tasks))?.reasons).toEqual([{ kind: 'promotion', at: new Date(2026, 10, 25, 14, 0).toISOString() }]);
    expect(suggestions(picture(tasks), NOW)[1]?.reasons).toEqual([{ kind: 'due', days: 0 }, { kind: 'urgent' }]);
    // A promotion already gone by is not a reason any more.
    const late = [task('subida', { promotions: { dev: NOT_STARTED, hml: { status: 'scheduled', scheduledFor: new Date(2026, 10, 25, 8, 0).toISOString() }, prod: NOT_STARTED } }), task('outra', { priority: 1 })];
    expect(first(picture(late))?.taskId).toBe('outra');
  });

  it('prefers picking up what is under way, above all where the person stopped or its branch is open', () => {
    const tasks = [task('nova'), task('comecada', { stage: 'doing' }), task('com-nota', { stage: 'doing', stoppedAt: { note: 'Falta o teste.', at: NOW.toISOString() } })];
    expect(suggestions(picture(tasks), NOW).map((each) => each.taskId)).toEqual(['com-nota', 'comecada', 'nova']);
    expect(first(picture(tasks), { checkedOut: new Set(['comecada']) })?.reasons).toEqual([{ kind: 'branch' }, { kind: 'started' }]);
  });

  it('asks to finish one before starting another when the person is at their limit', () => {
    const tasks = [task('urgente-nova', { priority: 1 }), task('a', { stage: 'doing' }), task('b', { stage: 'doing' }), task('c', { stage: 'doing' })];
    const best = first(picture(tasks));
    expect(best?.taskId).toBe('a');
    expect(best?.reasons).toEqual([{ kind: 'started' }, { kind: 'finish-first' }]);
    // Below the limit, the urgent new task comes first.
    expect(first(picture(tasks.slice(0, 3)))?.taskId).toBe('urgente-nova');
  });

  it('fits the task to the time there is: small things in a short gap, not a large one', () => {
    const tasks = [
      task('grande', { priority: 1, prevalidation: run({ size: 'large' }) }),
      task('pequena', { prevalidation: run({ size: 'small' }) }),
      task('duvidas', { requestedBy: 'Marina Duarte', prevalidation: run({ size: 'medium', findings: [{ id: 'q1', section: 'questions', text: 'Qual horário?' }] }) }),
    ];
    expect(first(picture(tasks), { freeMinutes: 240 })?.taskId).toBe('grande');
    const short = suggestions(picture(tasks), NOW, { freeMinutes: 20 });
    expect(short.map((each) => each.taskId)).toEqual(['duvidas', 'pequena', 'grande']);
    expect(short[0]?.reasons).toEqual([{ kind: 'questions', count: 1, to: 'Marina Duarte' }]);
    expect(short[1]?.reasons).toEqual([{ kind: 'fits', minutes: 20 }]);
  });

  it('passes over what the person skipped, the task they are on, and what is not theirs to do now', () => {
    const tasks = [task('a', { priority: 1 }), task('b'), task('c', { stage: 'homologation' }), task('d', { stage: 'done' })];
    expect(first(picture(tasks), { skip: ['a'] })?.taskId).toBe('b');
    expect(first(picture(tasks, { focus: { taskId: 'a', since: NOW.toISOString(), seenAt: NOW.toISOString(), how: 'click' } }))?.taskId).toBe('b');
    expect(first(picture(tasks), { skip: ['a', 'b'] })).toBeNull();
    expect(first(picture([task('so-ela')]))?.reasons).toEqual([{ kind: 'next-in-line' }]);
  });

  it('says what to do first, from what the task already says', () => {
    expect(firstStepOf(task('t', { stoppedAt: { note: 'Falta o índice.', at: NOW.toISOString() }, acceptance: ['Funciona.'] }))).toEqual({ kind: 'stopped', text: 'Falta o índice.' });
    expect(
      firstStepOf(task('t', { requestedBy: 'Carlos Lima', prevalidation: run({ findings: [{ id: 'q', section: 'questions', text: '?' }, { id: 'w', section: 'where', text: 'Aqui.', repository: 'portal-api', path: 'src/Pix.cs' }] }) })),
    ).toEqual({ kind: 'questions', count: 1, to: 'Carlos Lima' });
    expect(firstStepOf(task('t', { prevalidation: run({ findings: [{ id: 'w', section: 'where', text: 'Onde valida o valor.', repository: 'portal-api', path: 'src/Pix.cs' }] }) }))).toEqual({
      kind: 'where',
      text: 'Onde valida o valor.',
      place: 'portal-api/src/Pix.cs',
    });
    expect(firstStepOf(task('t', { acceptance: ['O cliente escolhe o horário.'] }))).toEqual({ kind: 'criterion', text: 'O cliente escolhe o horário.' });
    expect(firstStepOf(task('t'))).toBeUndefined();
  });

  it('knows how much of the working day is left', () => {
    const day = { start: '09:00', end: '18:00' };
    expect(minutesLeftToday(day, NOW)).toBe(480);
    expect(minutesLeftToday(day, new Date(2026, 10, 25, 17, 40))).toBe(20);
    expect(minutesLeftToday(day, new Date(2026, 10, 25, 7, 0))).toBeUndefined();
    expect(minutesLeftToday(day, new Date(2026, 10, 25, 19, 0))).toBeUndefined();
  });
});
