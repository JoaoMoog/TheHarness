import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { Prevalidation, Task } from '@shared/domain/model';
import { focusNoticeOf, noticeStateOf, readByAutomatic } from '@shared/domain/tasks/notice';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import * as auto from '@shared/domain/tasks/auto-state';
import { t } from '@shared/presentation/textos';

/**
 * O aviso acompanha o pedido para o qual foi aberto, aonde quer que ele vá:
 * sendo lido, virando tarefa (e como vai a leitura do código dela), arquivado
 * numa tarefa ou deixado na Caixa de entrada.
 */

const NOW = new Date(2026, 10, 25, 9, 30);
const at = NOW.toISOString();
const sample = buildSampleSnapshot(NOW);
const context = { now: at, newId: (prefix: string) => `${prefix}-x` };

/** O exemplo com o in-1 transformado em tarefa pelo Automático. */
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

describe('o que o aviso diz sobre um pedido', () => {
  it('na Caixa de entrada: guardado, com as tarefas de quem pediu oferecidas primeiro', () => {
    const state = noticeStateOf(sample, 'in-1')!;
    expect(state).toMatchObject({ stage: 'saved', from: 'Marina Duarte', needsText: false, canUndo: false });
    expect(state.tasks[0]?.title).toBe('Limite do PIX por horário');
    expect(noticeStateOf(auto.markLeft(sample, 'in-1', 'failed', t.auto.failed, at), 'in-1')).toMatchObject({ stage: 'saved', why: t.auto.failed });
  });

  it('enquanto o Automático o lê, e quando ele descobriu que não é pedido', () => {
    expect(noticeStateOf(auto.queueRequest(sample, 'in-1', 'auto', at), 'in-1')).toMatchObject({ stage: 'working', tasks: [] });
    expect(noticeStateOf(auto.markOrganizing(sample, 'in-1', at), 'in-1')?.stage).toBe('working');
    expect(noticeStateOf(auto.markLeft(sample, 'in-1', 'not-a-request', 'É só um agradecimento.', at), 'in-1')).toMatchObject({
      stage: 'not-a-request',
      why: 'É só um agradecimento.',
    });
  });

  it('arquivado numa tarefa: em qual, e dá para desfazer até ser marcado como feito', () => {
    const followUp = sample.pending.find((item) => !item.doneAt)!;
    const task = sample.tasks.find((candidate) => candidate.id === followUp.taskId)!;
    expect(noticeStateOf(sample, followUp.id)).toMatchObject({ stage: 'follow-up', task: { id: task.id, title: task.title }, canUndo: true });
    const ticked = { ...sample, pending: sample.pending.map((item) => (item.id === followUp.id ? { ...item, doneAt: at } : item)) };
    expect(noticeStateOf(ticked, followUp.id)?.canUndo).toBe(false);
  });

  it('transformado em tarefa: o título e o sistema, com o print de onde veio, e "Desfazer" enquanto nada foi feito com ela', () => {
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

  it('pergunta qual sistema quando ninguém sabe, e diz o que impede o código de ser lido', () => {
    const unknown = noticeStateOf(
      withTask(({ systemId: _none, ...task }) => ({ ...task, origin: { ...task.origin!, waiting: 'system' } })),
      'in-1',
    )!;
    expect(unknown.task?.system).toBeUndefined();
    expect(unknown.systems?.map((system) => system.name)).toEqual(['Portal de Pagamentos MM', 'Approver']);
    expect(unknown.waiting).toBe('system');
  });

  it('acompanha a leitura do código até o fim, contando as dúvidas ainda abertas para quem pediu', () => {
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

  it('não mostra nada depois que o pedido sumiu', () => {
    expect(noticeStateOf(sample, 'nada')).toBeNull();
    expect(noticeStateOf({ ...sample, inbox: sample.inbox.filter((item) => item.id !== 'in-1') }, 'in-1')).toBeNull();
  });
});

describe('quando o aviso volta sozinho', () => {
  it('só quando o Automático acabou de ler o código de uma tarefa que ele criou', () => {
    const running = withTask((task) => ({ ...task, prevalidation: run('running', { automatic: true }) }));
    const done = withTask((task) => ({ ...task, prevalidation: run('done', { automatic: true }) }));
    expect(readByAutomatic(running, done)).toEqual(['in-1']);
    // Não de novo para a mesma leitura, nem para uma que a pessoa pediu, nem para uma que não terminou.
    expect(readByAutomatic(done, { ...done, tasks: [...done.tasks] })).toEqual([]);
    const clicked = withTask((task) => ({ ...task, prevalidation: run('done') }));
    expect(readByAutomatic(running, clicked)).toEqual([]);
    expect(readByAutomatic(running, withTask((task) => ({ ...task, prevalidation: run('failed', { automatic: true }) })))).toEqual([]);
  });
});

describe('os avisos sobre reuniões', () => {
  // Dez da manhã: as reuniões do exemplo estão em volta, a próxima às 10:45.
  const ten = new Date(2026, 10, 25, 10, 0);
  const day = buildSampleSnapshot(ten);

  it('uma troca de branch só diz em que a pessoa está agora: nada para digitar, nada sobre a tarefa deixada', () => {
    const focus = focusNoticeOf(day, { kind: 'switched', taskId: 't-4521' }, ten)?.focus;
    expect(focus).toMatchObject({ kind: 'switched', task: { id: 't-4521' } });
    expect(Object.keys(focus ?? {}).sort()).toEqual(['kind', 'task']);
  });

  it('depois de uma reunião, pede para voltar, com o tempo livre e o que ficou esperando', () => {
    const notice = focusNoticeOf(day, { kind: 'back', taskId: 't-4521', afterMeeting: true, held: 2 }, ten);
    expect(notice?.focus).toMatchObject({
      kind: 'back',
      afterMeeting: true,
      free: 'Livre até 10:45 (45 min) · depois: Refinamento do backlog',
      held: t.focusNotice.held(2),
    });
    // De volta depois de muito tempo, sem reunião: nada disso.
    expect(focusNoticeOf(day, { kind: 'back', taskId: 't-4521' }, ten)?.focus).not.toHaveProperty('free');
  });

  it('depois de uma reunião, sugere algo para o tempo livre', () => {
    const notice = focusNoticeOf(day, { kind: 'suggest', skip: [], freeMinutes: 45, afterMeeting: true }, ten);
    expect(notice?.focus).toMatchObject({ kind: 'suggest', afterMeeting: true, free: 'Livre até 10:45 (45 min) · depois: Refinamento do backlog' });
    expect(notice?.focus).not.toHaveProperty('held');
  });
});
