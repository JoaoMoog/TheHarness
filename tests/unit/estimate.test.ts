import { describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { FinishedWork, Task } from '@shared/domain/model';
import { candidatesFor, estimateByHistory, estimateWithAi, finishedHere, hoursOf, rangeOf, readEstimateAnswer, similarity, spanOf, wantsEstimate, workHoursBetween } from '@shared/domain/tasks/estimate';
import { estimateActions } from '@shared/application/tasks/estimates';
import type { AiService, AzureService, Services } from '@shared/application/ports';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { sampleFinishedCards } from '@shared/adapters/sample/production';
import { migrate, toPersisted } from '@shared/application/persisted';
import { t } from '@shared/presentation/textos';

// Uma quinta-feira.
const NOW = new Date('2026-12-10T12:00:00.000Z');

const work = (id: string, title: string, startedAt: string, finishedAt: string, extra: Partial<FinishedWork> = {}): FinishedWork => ({ id, title, startedAt, finishedAt, ...extra });

describe('as regras da estimativa pelo histórico', () => {
  it('conta só os dias úteis, 8 horas cada', () => {
    // Segunda 9h até terça 9h: um dia útil.
    expect(workHoursBetween('2026-12-07T09:00:00Z', '2026-12-08T09:00:00Z')).toBeCloseTo(8);
    // Sexta 9h até segunda 9h: o fim de semana não conta.
    expect(workHoursBetween('2026-12-04T09:00:00Z', '2026-12-07T09:00:00Z')).toBeCloseTo(8, 0);
    expect(workHoursBetween('2026-12-07T09:00:00Z', '2026-12-07T08:00:00Z')).toBe(0);
  });

  it('as horas lançadas no card valem mais que as datas; um card parado mais de 30 dias não conta', () => {
    expect(hoursOf(work('a', 'x', '2026-11-02T09:00:00Z', '2026-11-20T17:00:00Z', { completedWork: 6 }))).toEqual({ hours: 6, basis: 'completed-work' });
    expect(hoursOf(work('b', 'x', '2026-12-07T09:00:00Z', '2026-12-08T09:00:00Z'))?.basis).toBe('calendar');
    expect(hoursOf(work('c', 'x', '2026-06-01T09:00:00Z', '2026-09-01T09:00:00Z'))).toBeUndefined();
  });

  it('parecida é quem divide as palavras do título; o mesmo tipo e o mesmo sistema ajudam', () => {
    const subject = { title: 'Erro ao gerar segunda via de boleto', type: 'Bug', systemId: 'portal' };
    const same = work('a', 'Segunda via de boleto com data errada', '2026-12-01T09:00:00Z', '2026-12-02T17:00:00Z', { type: 'Bug', systemId: 'portal' });
    const other = work('b', 'Tela de login com dois fatores', '2026-12-01T09:00:00Z', '2026-12-02T17:00:00Z');
    expect(similarity(subject, same)).toBeGreaterThan(0.5);
    expect(similarity(subject, other)).toBe(0);
    // Plural e singular contam igual.
    expect(similarity({ title: 'Boletos vencidos' }, work('c', 'Boleto vencido', '', ''))).toBeGreaterThan(0.9);
  });

  it('o meio das parecidas: com poucas, do menor ao maior; com mais, os quartis', () => {
    expect(rangeOf([8, 16])).toEqual({ low: 8, high: 16 });
    expect(rangeOf([2, 4, 8, 16, 40])).toEqual({ low: 4, high: 16 });
    expect(rangeOf([])).toBeUndefined();
  });

  it('diz em horas até um dia, e em dias (de meio em meio) depois', () => {
    expect(spanOf(2.4, 5.6)).toEqual({ unit: 'hours', low: 2, high: 6 });
    expect(spanOf(8, 20)).toEqual({ unit: 'days', low: 1, high: 2.5 });
    expect(t.estimate.line('days', 1, 2)).toBe('Parecidas levaram 1 a 2 dias');
    expect(t.estimate.line('hours', 3, 3)).toBe('Parecidas levaram cerca de 3 horas');
  });

  it('com duas parecidas ou mais, há estimativa; com menos, não', () => {
    const history = sampleFinishedCards(NOW);
    const bug = estimateByHistory({ title: 'Erro ao gerar segunda via de boleto', type: 'Bug' }, history, NOW.toISOString());
    expect(bug.none).toBeUndefined();
    expect(bug.similar.length).toBeGreaterThanOrEqual(2);
    expect(bug.similar[0]!.title).toMatch(/boleto/i);
    expect(bug.low).toBeLessThanOrEqual(bug.high!);
    const nothing = estimateByHistory({ title: 'Migrar o servidor de e-mail para outro provedor' }, history, NOW.toISOString());
    expect(nothing.none).toBe(true);
    expect(nothing.compared).toBe(history.length);
  });

  it('a IA só escolhe entre as candidatas mandadas; o tempo é sempre o que elas levaram', () => {
    const candidates = candidatesFor({ title: 'Erro ao gerar segunda via de boleto', type: 'Bug' }, sampleFinishedCards(NOW));
    const ids = candidates.map((each) => each.id);
    const read = readEstimateAnswer(JSON.stringify({ similar: [ids[1], 'inventada', ids[1]], note: 'Mesmo cálculo do boleto.' }), ids);
    expect(read).toEqual({ similar: [ids[1]], note: 'Mesmo cálculo do boleto.' });
    const estimate = estimateWithAi(candidates, read!, 14, NOW.toISOString(), { credits: 0.3 });
    expect(estimate).toMatchObject({ by: 'ai', low: candidates[1]!.hours, high: candidates[1]!.hours, note: 'Mesmo cálculo do boleto.' });
    expect(readEstimateAnswer('não é json', ids)).toBeNull();
  });

  it('uma tarefa aberta sem estimativa (ou com uma velha) pede estimativa; uma terminada, não', () => {
    expect(wantsEstimate({ stage: 'todo' }, NOW)).toBe(true);
    expect(wantsEstimate({ stage: 'done' }, NOW)).toBe(false);
    const recent = { at: NOW.toISOString(), status: 'done' as const, similar: [], by: 'history' as const, compared: 3 };
    expect(wantsEstimate({ stage: 'doing', estimate: recent }, NOW)).toBe(false);
    expect(wantsEstimate({ stage: 'doing', estimate: { ...recent, at: '2026-11-01T00:00:00Z' } }, NOW)).toBe(true);
  });

  it('as tarefas terminadas aqui, sem card, também contam', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const done: Task = { ...snapshot.tasks[0]!, id: 't-aqui', cardId: undefined, stage: 'done', lastActivityAt: '2026-12-09T17:00:00Z', origin: { request: { id: 'in', text: '', source: 'other', receivedAt: '' }, draftBy: 'person', automatic: false, createdAt: '2026-12-08T09:00:00Z' } };
    expect(finishedHere([done], snapshot.systems)).toEqual([expect.objectContaining({ id: 't-aqui', startedAt: '2026-12-08T09:00:00Z' })]);
  });
});

function host(withAi = true) {
  let snapshot: Snapshot = buildSampleSnapshot(NOW);
  snapshot = { ...snapshot, tasks: snapshot.tasks.map((task) => ({ ...task, estimate: undefined })) };
  const finishedCards = vi.fn(async () => sampleFinishedCards(NOW));
  const assist = vi.fn(async (input: { kind: string; candidates?: Array<{ id: string }> }) => ({
    answer: JSON.stringify({ similar: (input.candidates ?? []).slice(0, 2).map((each) => each.id), note: 'Parecidas no cálculo.' }),
    credits: 0.4,
    model: 'pretend',
  }));
  const services: Services = {
    azure: { finishedCards } as unknown as AzureService,
    ...(withAi ? { ai: { assist } as unknown as AiService } : {}),
  };
  const actions = estimateActions({
    read: () => snapshot,
    write: (next) => {
      snapshot = next;
    },
    context: () => ({ now: NOW.toISOString(), newId: (prefix: string) => `${prefix}-1` }),
    services,
  });
  return { actions, finishedCards, assist, snapshot: () => snapshot };
}

describe('a estimativa, com o Azure e a IA', () => {
  it('estima sozinha as tarefas abertas pelo histórico do Azure, e a IA refina as que a pessoa está pegando', async () => {
    const { actions, finishedCards, assist, snapshot } = host();
    await actions.tick();
    expect(finishedCards).toHaveBeenCalledTimes(1);
    const open = snapshot().tasks.filter((task) => task.stage !== 'done');
    expect(open.every((task) => task.estimate?.status === 'done')).toBe(true);
    const boleto = snapshot().tasks.find((task) => task.title === 'Erro ao gerar segunda via de boleto')!;
    expect(boleto.estimate!.similar.length).toBeGreaterThan(0);
    // No máximo duas pela IA, sozinha, numa volta.
    expect(assist.mock.calls.length).toBeLessThanOrEqual(2);
    expect(snapshot().tasks.filter((task) => task.estimate?.by === 'ai').length).toBe(assist.mock.calls.length);
  });

  it('"Pedir à IA" refaz na hora e conta o gasto na tarefa', async () => {
    const { actions, assist, snapshot } = host();
    const id = snapshot().tasks.find((task) => task.title === 'Erro ao gerar segunda via de boleto')!.id;
    await actions.estimateTask(id, true);
    expect(assist).toHaveBeenCalled();
    const task = snapshot().tasks.find((each) => each.id === id)!;
    expect(task.estimate).toMatchObject({ by: 'ai', note: 'Parecidas no cálculo.' });
    expect(task.aiSpend?.byKind.assist?.credits).toBeCloseTo(0.4);
  });

  it('sem a IA, fica a estimativa pelas regras; e ela sobrevive a fechar e abrir o app', async () => {
    const { actions, snapshot } = host(false);
    await actions.tick();
    const task = snapshot().tasks.find((each) => each.title === 'Erro ao gerar segunda via de boleto')!;
    expect(task.estimate?.by).toBe('history');
    const again = migrate(JSON.parse(JSON.stringify(toPersisted(snapshot(), NOW))));
    expect(again.tasks.find((each) => each.id === task.id)?.estimate).toMatchObject({ by: 'history', status: 'done' });
  });
});
