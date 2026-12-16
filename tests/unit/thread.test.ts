import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { Task } from '@shared/domain/model';
import { emptyState, migrate, toPersisted, toSnapshot } from '@shared/application/persisted';
import { ALL_FEATURES } from '@shared/domain/connections/features';
import {
  acceptOrderChange,
  addLater,
  asksBeforeSwitch,
  chooseToday,
  doneToday,
  dropLater,
  finishStep,
  keepOrder,
  lastNoticeTime,
  laterNotes,
  minutesOnTask,
  nextNoticeTime,
  oneThingOn,
  readTodayAnswer,
  recentSessions,
  rulesToday,
  todayCandidates,
  orderChange,
  parkedNow,
  readNoticeTimes,
  shouldAskStill,
  shouldAskToday,
  skipToday,
  stepOf,
  stillOn,
  suggestToday,
  switchThread,
  todayList,
  unpark,
  withStep,
  PARKED_MAX,
} from '@shared/domain/control/thread';

/**
 * "Uma coisa por vez": o fio que o Maestro guarda para a pessoa não depender
 * da memória ao trocar de tarefa, ser interrompida ou voltar.
 */

const at = (hour: number, minute = 0, day = 16): Date => new Date(2026, 11, day, hour, minute);
const iso = (hour: number, minute = 0, day = 16): string => at(hour, minute, day).toISOString();

function task(id: string, extra: Partial<Task> = {}): Task {
  return {
    id,
    title: `Tarefa ${id}`,
    summary: '',
    acceptance: [],
    priority: 2,
    stage: 'doing',
    lastActivityAt: iso(8),
    repositories: [],
    review: { status: 'none' },
    promotions: {
      dev: { status: 'not-started' },
      hml: { status: 'not-started' },
      prod: { status: 'not-started' },
    },
    clientValidation: 'not-sent',
    documents: [],
    history: [],
    ...extra,
  };
}

function picture(extra: Partial<Snapshot> = {}): Snapshot {
  return { ...toSnapshot(emptyState()), features: ALL_FEATURES, ...extra };
}

const five = (): Task[] => ['a', 'b', 'c', 'd', 'e'].map((id) => task(id, { stage: id === 'a' ? 'doing' : 'todo' }));

describe('o interruptor', () => {
  it('vem ligado e só desliga quando a pessoa desliga', () => {
    expect(oneThingOn({})).toBe(true);
    expect(oneThingOn({ oneThing: false })).toBe(false);
  });

  it('os horários dos avisos juntos: padrão 11:00 e 15:00, só HH:MM válidos', () => {
    expect(readNoticeTimes(['9:00', '10:30', 'xx', '25:00', '10:30'])).toEqual(['10:30']);
    expect(lastNoticeTime({}, at(12))?.getHours()).toBe(11);
    expect(lastNoticeTime({}, at(10))).toBeUndefined();
    expect(nextNoticeTime({}, at(16)).getDate()).toBe(17);
  });
});

describe('próximo passo', () => {
  it('guarda, troca, apaga e, feito, vai para o "Feito hoje"', () => {
    let snapshot = withStep(picture({ tasks: [task('a')] }), 'a', '  Abrir o teste do login  ', 'me', iso(9));
    expect(stepOf(snapshot, 'a')).toEqual({
      text: 'Abrir o teste do login',
      at: iso(9),
      by: 'me',
    });
    snapshot = finishStep(snapshot, 'a', iso(9, 10));
    expect(stepOf(snapshot, 'a')).toBeUndefined();
    expect(doneToday(snapshot, at(12)).steps.map((step) => step.text)).toEqual(['Abrir o teste do login']);
    // No dia seguinte, o "Feito hoje" começa vazio.
    expect(doneToday(snapshot, at(9, 0, 17)).steps).toEqual([]);
    expect(stepOf(withStep(withStep(snapshot, 'a', 'x', 'ai', iso(10)), 'a', '', 'me', iso(11)), 'a')).toBeUndefined();
  });
});

describe('trocar de tarefa com o fio guardado', () => {
  it('pergunta antes só quando sai de uma tarefa em andamento', () => {
    const snapshot = picture({
      tasks: [task('a'), task('b', { stage: 'todo' })],
      focus: { taskId: 'a', since: iso(9), how: 'click' },
    });
    expect(asksBeforeSwitch(snapshot, 'b')).toBe(true);
    expect(asksBeforeSwitch(snapshot, 'a')).toBe(false);
    expect(asksBeforeSwitch({ ...snapshot, tasks: [task('a', { stage: 'todo' }), task('b')] }, 'b')).toBe(false);
  });

  it('por prioridade, a tarefa deixada entra na lista de voltar, com o passo guardado', () => {
    let snapshot = picture({
      tasks: [task('a'), task('b')],
      focus: { taskId: 'a', since: iso(9), how: 'click' },
    });
    snapshot = switchThread(snapshot, { from: 'a', to: 'b', why: 'urgent', step: 'Rodar o teste de novo' }, iso(10));
    expect(stepOf(snapshot, 'a')?.text).toBe('Rodar o teste de novo');
    snapshot = {
      ...snapshot,
      focus: { taskId: 'b', since: iso(10), how: 'click' },
    };
    expect(parkedNow(snapshot).map(({ task: each, forDone }) => [each.id, forDone])).toEqual([['a', false]]);
    // Quando a que passou na frente acaba, a lista diz que dá para voltar.
    expect(
      parkedNow({
        ...snapshot,
        tasks: [task('a'), task('b', { stage: 'done' })],
      })[0]?.forDone,
    ).toBe(true);
    expect(parkedNow(unpark(snapshot, 'a'))).toEqual([]);
  });

  it('travada ou outro motivo não entra na lista; a lista guarda no máximo 3', () => {
    let snapshot = picture({ tasks: five() });
    expect(switchThread(snapshot, { from: 'a', to: 'b', why: 'stuck' }, iso(10)).thread?.parked).toEqual([]);
    for (const [from, to] of [
      ['a', 'b'],
      ['b', 'c'],
      ['c', 'd'],
      ['d', 'e'],
    ] as const)
      snapshot = switchThread(snapshot, { from, to, why: 'priority' }, iso(10));
    expect(snapshot.thread?.parked?.map((each) => each.taskId)).toEqual(['d', 'c', 'b']);
    expect(snapshot.thread?.parked).toHaveLength(PARKED_MAX);
  });
});

describe('as 3 de hoje', () => {
  it('pergunta uma vez por dia quando há mais de 3 abertas, e não com o interruptor desligado', () => {
    const snapshot = picture({ tasks: five() });
    expect(shouldAskToday(snapshot, at(9))).toBe(true);
    expect(shouldAskToday({ ...snapshot, settings: { ...snapshot.settings, oneThing: false } }, at(9))).toBe(false);
    expect(shouldAskToday(skipToday(snapshot, at(9)), at(10))).toBe(false);
    expect(shouldAskToday(skipToday(snapshot, at(9)), at(9, 0, 17))).toBe(true);
    expect(shouldAskToday(picture({ tasks: five().slice(0, 3) }), at(9))).toBe(false);
  });

  it('a sugestão põe a urgente e a que vence hoje na frente; a lista mostra só as escolhidas', () => {
    const tasks = [...five(), task('u', { stage: 'todo', priority: 1 })];
    const suggested = suggestToday(picture({ tasks }), at(9));
    expect(suggested.taskIds[0]).toBe('u');
    expect(suggested.minimal).toBe('u');
    const chosen = chooseToday(picture({ tasks }), ['b', 'c', 'zz'], 'c', at(9));
    expect(todayList(chosen, at(10))).toMatchObject({ minimal: 'c', rest: 4 });
    expect(todayList(chosen, at(10))?.tasks.map((each) => each.id)).toEqual(['b', 'c']);
  });

  it('a ordem não muda sozinha: a urgente nova é oferecida, e aceitar ou manter decide', () => {
    let snapshot = chooseToday(picture({ tasks: five() }), ['b', 'c', 'd'], 'b', at(9));
    expect(orderChange(snapshot, at(10))).toBeUndefined();
    snapshot = {
      ...snapshot,
      tasks: [...snapshot.tasks, task('u', { stage: 'todo', priority: 1 })],
    };
    expect(orderChange(snapshot, at(10))?.task.id).toBe('u');
    expect(todayList(snapshot, at(10))?.tasks.map((each) => each.id)).toEqual(['b', 'c', 'd']);
    expect(todayList(acceptOrderChange(snapshot, 'u', at(10)), at(10))?.tasks.map((each) => each.id)).toEqual(['u', 'b', 'c']);
    expect(orderChange(keepOrder(snapshot, 'u', at(10)), at(11))).toBeUndefined();
  });
});

describe('anotar para depois', () => {
  it('guarda a ideia com a tarefa em que estava e apaga quando pedir', () => {
    const snapshot = addLater(picture(), '  Ver o log do Datadog  ', iso(9), 'a');
    const [note] = laterNotes(snapshot);
    expect(note).toMatchObject({ text: 'Ver o log do Datadog', taskId: 'a' });
    expect(laterNotes(dropLater(snapshot, note!.id))).toEqual([]);
    expect(addLater(picture(), '   ', iso(9))).toEqual(picture());
  });
});

describe('tempo visível e a pergunta aos 90 minutos', () => {
  it('conta desde que a tarefa virou a atual, e "continuar" zera a conta', () => {
    const snapshot = picture({
      tasks: [task('a')],
      focus: { taskId: 'a', since: iso(9), how: 'click' },
    });
    expect(minutesOnTask(snapshot, at(10))).toBe(60);
    expect(shouldAskStill(snapshot, at(10))).toBe(false);
    expect(shouldAskStill(snapshot, at(10, 30))).toBe(true);
    const kept = stillOn(snapshot, 'a', iso(10, 30));
    expect(shouldAskStill(kept, at(11))).toBe(false);
    expect(shouldAskStill(kept, at(12))).toBe(true);
  });
});

describe('guardar e abrir de novo', () => {
  it('o fio volta igual, e tarefas que sumiram saem', () => {
    let snapshot = picture({
      tasks: [task('a'), task('b')],
      focus: { taskId: 'a', since: iso(9), how: 'click' },
    });
    snapshot = withStep(snapshot, 'a', 'Abrir o PR', 'ai', iso(9));
    snapshot = switchThread(snapshot, { from: 'a', to: 'b', why: 'request' }, iso(10));
    snapshot = addLater(snapshot, 'Ideia', iso(10));
    snapshot = chooseToday(snapshot, ['a', 'b'], 'a', at(9));
    const back = toSnapshot(migrate(JSON.parse(JSON.stringify(toPersisted(snapshot)))));
    expect(back.thread).toEqual(snapshot.thread);
    const without = toSnapshot(migrate(JSON.parse(JSON.stringify({ ...toPersisted(snapshot), tasks: [task('b')] }))));
    expect(without.thread?.steps?.['a']).toBeUndefined();
    expect(without.thread?.parked ?? []).toEqual([]);
    expect(laterNotes(without)).toHaveLength(1);
  });
});

describe('as de hoje pelo que a pessoa está fazendo', () => {
  const session = (taskId: string, hoursAgo: number) => ({
    id: `s-${taskId}`,
    source: 'chat' as const,
    app: 'VS Code',
    title: `Sessão de ${taskId}`,
    startedAt: at(9 - hoursAgo).toISOString(),
    lastAt: at(9 - hoursAgo).toISOString(),
    turns: 6,
    prompts: ['corrigir o teste do limite'],
    files: [],
    commits: [{ sha: 'abc', subject: 'Teste do limite', at: at(9 - hoursAgo).toISOString() }],
    taskId,
    big: false,
    bigWhy: [],
  });
  const reading = (sessions: ReturnType<typeof session>[]) => ({ at: iso(9), sessions, places: [] });

  it('a tarefa mexida no VS Code nas últimas horas sobe na frente das que só estão a fazer', () => {
    const snapshot = picture({ tasks: five(), codeSessions: reading([session('d', 3)]) });
    expect(recentSessions(snapshot, { id: 'd' }, at(9))).toHaveLength(1);
    expect(recentSessions(snapshot, { id: 'd' }, at(9, 0, 19))).toHaveLength(0);
    const rules = rulesToday(snapshot, at(9), (reason) => reason);
    expect(rules.taskIds.slice(0, 2)).toEqual(['d', 'a']);
    expect(rules.why['d']).toBe('in-session');
    // A IA recebe a sessão, os pedidos e os commits, nunca o código.
    const candidate = todayCandidates(snapshot, at(9)).find((each) => each.id === 'd');
    expect(candidate?.sessions[0]).toMatchObject({ title: 'Sessão de d', hoursAgo: 3, commits: ['Teste do limite'] });
  });

  it('da resposta da IA só valem tarefas que ela recebeu, no máximo 3, e o porquê fica guardado', () => {
    const snapshot = picture({ tasks: five() });
    const candidates = todayCandidates(snapshot, at(9));
    const picked = readTodayAnswer({ picks: [{ id: 'zz', why: 'x' }, { id: 'c', why: 'Fechar hoje' }, { id: 'c', why: 'repetida' }, { id: 'b', why: 'Depois' }], minimal: 'zz', headline: 'Hoje: fechar a c' }, candidates);
    expect(picked).toEqual({ taskIds: ['c', 'b'], minimal: 'c', why: { c: 'Fechar hoje', b: 'Depois' }, headline: 'Hoje: fechar a c', by: 'ai' });
    expect(readTodayAnswer({ picks: [{ id: 'zz', why: 'x' }] }, candidates)).toBeNull();
    const chosen = chooseToday(snapshot, picked!.taskIds, picked!.minimal, at(9), picked!);
    expect(todayList(chosen, at(10))).toMatchObject({ why: { c: 'Fechar hoje' }, headline: 'Hoje: fechar a c' });
    const back = toSnapshot(migrate(JSON.parse(JSON.stringify(toPersisted(chosen)))));
    expect(back.thread?.today?.why).toEqual({ c: 'Fechar hoje', b: 'Depois' });
  });
});
