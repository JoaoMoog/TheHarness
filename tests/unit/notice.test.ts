import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/api';
import type { Prevalidation, Task } from '@shared/domain';
import { focusNoticeOf, noticeStateOf, readByAutomatic } from '@shared/rules/notice';
import { buildSampleSnapshot } from '@shared/sample/snapshot';
import * as auto from '@shared/state/auto';
import { t } from '@shared/textos';

/**
 * The notice follows the request it was opened for, wherever it went: being
 * read, made into a task (and how the reading of its code goes), filed under
 * a task, or left in the inbox.
 */

const NOW = new Date(2026, 10, 25, 9, 30);
const at = NOW.toISOString();
const sample = buildSampleSnapshot(NOW);
const context = { now: at, newId: (prefix: string) => `${prefix}-x` };

/** The sample with in-1 made into a task by Automático. */
function withTask(change: (task: Task) => Task = (task) => task): Snapshot {
  const made = auto.createTaskFromRequest(sample, 'in-1', sample.inbox[0]!.suggestion!, { automatic: true, draftBy: 'ai' }, context);
  return { ...made.snapshot, tasks: made.snapshot.tasks.map((task) => (task.id === made.result.id ? change(task) : task)) };
}

const run = (status: Prevalidation['status'], extra: Partial<Prevalidation> = {}): Prevalidation => ({
  runId: 'pv-1',
  status,
  startedAt: at,
  findings: [],
  usedNoteIds: [],
  codeRead: [],
  ...extra,
});

describe('what the notice says about a request', () => {
  it('in the inbox: kept, with the tasks of whoever asked offered first', () => {
    const state = noticeStateOf(sample, 'in-1')!;
    expect(state).toMatchObject({ stage: 'saved', from: 'Marina Duarte', needsText: false, canUndo: false });
    expect(state.tasks[0]?.title).toBe('Limite do PIX por horário');
    expect(noticeStateOf(auto.markLeft(sample, 'in-1', 'failed', t.auto.failed, at), 'in-1')).toMatchObject({ stage: 'saved', why: t.auto.failed });
  });

  it('while Automático reads it, and when it found it is not a request', () => {
    expect(noticeStateOf(auto.queueRequest(sample, 'in-1', 'auto', at), 'in-1')).toMatchObject({ stage: 'working', tasks: [] });
    expect(noticeStateOf(auto.markOrganizing(sample, 'in-1', at), 'in-1')?.stage).toBe('working');
    expect(noticeStateOf(auto.markLeft(sample, 'in-1', 'not-a-request', 'É só um agradecimento.', at), 'in-1')).toMatchObject({
      stage: 'not-a-request',
      why: 'É só um agradecimento.',
    });
  });

  it('filed under a task: which one, and undone until it is ticked off', () => {
    const followUp = sample.pending.find((item) => !item.doneAt)!;
    const task = sample.tasks.find((candidate) => candidate.id === followUp.taskId)!;
    expect(noticeStateOf(sample, followUp.id)).toMatchObject({ stage: 'follow-up', task: { id: task.id, title: task.title }, canUndo: true });
    const ticked = { ...sample, pending: sample.pending.map((item) => (item.id === followUp.id ? { ...item, doneAt: at } : item)) };
    expect(noticeStateOf(ticked, followUp.id)?.canUndo).toBe(false);
  });

  it('made into a task: its title and system, with the print it came from, and "Desfazer" while nothing was done with it', () => {
    const state = noticeStateOf(withTask(), 'in-1')!;
    expect(state).toMatchObject({
      stage: 'task',
      id: 'in-1',
      task: { title: 'Relatório mensal de pagamentos não mostra os estornos', system: 'Portal de Pagamentos MM' },
      canUndo: true,
    });
    expect(state.systems).toBeUndefined();
    expect(noticeStateOf(withTask((task) => ({ ...task, stage: 'doing' })), 'in-1')?.canUndo).toBe(false);
  });

  it('asks which system when nobody knows, and says what stops the code from being read', () => {
    const unknown = noticeStateOf(
      withTask(({ systemId: _none, ...task }) => ({ ...task, origin: { ...task.origin!, waiting: 'system' } })),
      'in-1',
    )!;
    expect(unknown.task?.system).toBeUndefined();
    expect(unknown.systems?.map((system) => system.name)).toEqual(['Portal de Pagamentos MM', 'Approver']);
    expect(unknown.waiting).toBe('system');
  });

  it('follows the reading of the code to the end, counting the questions still open for whoever asked', () => {
    const reading = (prevalidation: Prevalidation) => noticeStateOf(withTask((task) => ({ ...task, prevalidation })), 'in-1')?.prevalidation;
    expect(reading(run('queued', { automatic: true }))).toMatchObject({ status: 'queued' });
    expect(reading(run('running'))).toMatchObject({ status: 'running' });
    expect(
      reading(
        run('done', {
          findings: [
            { id: 'a', section: 'questions', text: 'Inclui estornos parciais?' },
            { id: 'b', section: 'questions', text: 'Qual mês?', verdict: { kind: 'answered', answer: 'O atual.' } },
            { id: 'c', section: 'risks', text: 'O total muda.' },
          ],
        }),
      ),
    ).toEqual({ status: 'done', questions: 1, askTo: 'Marina Duarte' });
    expect(reading(run('interrupted'))?.status).toBe('ended');
  });

  it('is nothing once the request is gone', () => {
    expect(noticeStateOf(sample, 'nada')).toBeNull();
    expect(noticeStateOf({ ...sample, inbox: sample.inbox.filter((item) => item.id !== 'in-1') }, 'in-1')).toBeNull();
  });
});

describe('when the notice comes back on its own', () => {
  it('only when Automático has just finished reading the code of a task it made', () => {
    const running = withTask((task) => ({ ...task, prevalidation: run('running', { automatic: true }) }));
    const done = withTask((task) => ({ ...task, prevalidation: run('done', { automatic: true }) }));
    expect(readByAutomatic(running, done)).toEqual(['in-1']);
    // Not again for the same reading, nor for one the person asked for, nor for one that did not finish.
    expect(readByAutomatic(done, { ...done, tasks: [...done.tasks] })).toEqual([]);
    const clicked = withTask((task) => ({ ...task, prevalidation: run('done') }));
    expect(readByAutomatic(running, clicked)).toEqual([]);
    expect(readByAutomatic(running, withTask((task) => ({ ...task, prevalidation: run('failed', { automatic: true }) })))).toEqual([]);
  });
});

describe('the notices about meetings', () => {
  // Ten in the morning: the sample's meetings are around it, the next one at 10:45.
  const ten = new Date(2026, 10, 25, 10, 0);
  const day = buildSampleSnapshot(ten);

  it('a branch switch only says what the person is on now: nothing to type, nothing about the task left', () => {
    const focus = focusNoticeOf(day, { kind: 'switched', taskId: 't-4521' }, ten)?.focus;
    expect(focus).toMatchObject({ kind: 'switched', task: { id: 't-4521' } });
    expect(Object.keys(focus ?? {}).sort()).toEqual(['kind', 'task']);
  });

  it('after a meeting, asks to go back with the time free and what waited', () => {
    const notice = focusNoticeOf(day, { kind: 'back', taskId: 't-4521', afterMeeting: true, held: 2 }, ten);
    expect(notice?.focus).toMatchObject({
      kind: 'back',
      afterMeeting: true,
      free: 'Livre até 10:45 (45 min) · depois: Refinamento do backlog',
      held: t.focusNotice.held(2),
    });
    // Back after a long while, without a meeting: none of that.
    expect(focusNoticeOf(day, { kind: 'back', taskId: 't-4521' }, ten)?.focus).not.toHaveProperty('free');
  });

  it('after a meeting, suggests something for the time free', () => {
    const notice = focusNoticeOf(day, { kind: 'suggest', skip: [], freeMinutes: 45, afterMeeting: true }, ten);
    expect(notice?.focus).toMatchObject({ kind: 'suggest', afterMeeting: true, free: 'Livre até 10:45 (45 min) · depois: Refinamento do backlog' });
    expect(notice?.focus).not.toHaveProperty('held');
  });
});
