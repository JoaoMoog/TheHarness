import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { Task } from '@shared/domain/model';
import { DEFAULT_SETTINGS, emptyState, migrate, toPersisted, toSnapshot } from '@shared/application/persisted';
import { ALL_FEATURES } from '@shared/domain/connections/features';
import { agendaOf, withoutAi } from '@shared/domain/checkin/conversation';
import { answerCurrent, currentTurn, openConversation } from '@shared/domain/checkin/conversation-state';
import {
  dayLogSettingsOf,
  dayLogStatus,
  dayLogWaiting,
  defaultDayLog,
  markDayLogDone,
  markReminded,
  nextReminder,
  readDayLogSettings,
  reminderDue,
  snoozeDayLog,
} from '@shared/domain/checkin/day-log';

/**
 * O lembrete de registrar o dia: no horário marcado, uma vez por dia, nos dias
 * escolhidos; não aparece quando o dia já foi registrado; "mais tarde" o traz
 * de volta; e o aviso abre o check-in em "O que você fez hoje?".
 */

/** Quarta-feira, 25 de novembro de 2026; o horário vai das 09:00 às 18:00, o lembrete às 17:30. */
const at = (hour: number, minute = 0, day = 25): Date => new Date(2026, 10, day, hour, minute);
let sequence = 0;
const context = (now: Date) => ({ now: now.toISOString(), newId: (prefix: string) => `${prefix}-${++sequence}` });

function task(id: string, extra: Partial<Task> = {}): Task {
  return {
    id,
    title: `Tarefa ${id}`,
    summary: '',
    acceptance: [],
    priority: 2,
    stage: 'doing',
    lastActivityAt: at(8).toISOString(),
    repositories: [],
    review: { status: 'none' },
    promotions: { dev: { status: 'not-started' }, hml: { status: 'not-started' }, prod: { status: 'not-started' } },
    clientValidation: 'not-sent',
    documents: [],
    history: [],
    ...extra,
  };
}

function picture(extra: Partial<Snapshot> = {}): Snapshot {
  return { ...toSnapshot(emptyState()), features: ALL_FEATURES, ...extra };
}

describe('o horário do lembrete', () => {
  it('vem, por padrão, meia hora antes do fim do dia de trabalho, de segunda a sexta', () => {
    expect(defaultDayLog({ start: '09:00', end: '18:00' })).toEqual({ on: true, at: '17:30', weekdays: [1, 2, 3, 4, 5] });
    expect(defaultDayLog({ start: '08:00', end: '08:20' }).at).toBe('08:00');
    expect(dayLogSettingsOf({ ...DEFAULT_SETTINGS, dayLog: { on: false, at: '19:00', weekdays: [6] } })).toEqual({ on: false, at: '19:00', weekdays: [6] });
  });

  it('só aceita uma hora certa e dias de 0 a 6', () => {
    expect(readDayLogSettings({ on: true, at: '25:00', weekdays: [1] })).toBeUndefined();
    expect(readDayLogSettings({ at: '18:15', weekdays: [5, 1, 1, 9, 'x'] })).toEqual({ on: true, at: '18:15', weekdays: [1, 5] });
    expect(readDayLogSettings('17:00')).toBeUndefined();
  });
});

describe('quando o aviso aparece', () => {
  it('aparece na hora, uma vez por dia', () => {
    const snapshot = picture();
    expect(dayLogStatus(snapshot, at(17, 29))).toBe('later');
    expect(reminderDue(snapshot, at(17, 30))).toBe(true);
    const reminded = markReminded(snapshot, at(17, 30));
    expect(reminderDue(reminded, at(17, 45))).toBe(false);
    expect(dayLogStatus(reminded, at(17, 45))).toBe('reminded');
    // No dia seguinte, de novo.
    expect(reminderDue(reminded, at(17, 30, 26))).toBe(true);
  });

  it('não aparece com o dia já registrado, no fim de semana, desligado, ou muito depois da hora', () => {
    expect(reminderDue(markDayLogDone(picture(), at(16)), at(17, 30))).toBe(false);
    // 28 de novembro de 2026 é sábado.
    expect(dayLogStatus(picture(), at(17, 30, 28))).toBe('not-today');
    expect(dayLogStatus(picture({ settings: { ...DEFAULT_SETTINGS, dayLog: { on: false, at: '17:30', weekdays: [1, 2, 3, 4, 5] } } }), at(17, 30))).toBe('off');
    expect(reminderDue(picture(), at(21, 29))).toBe(true);
    expect(dayLogStatus(picture(), at(21, 30))).toBe('missed');
  });

  it('espera a reunião acabar', () => {
    expect(reminderDue(picture(), at(17, 30), { busy: true })).toBe(false);
    expect(reminderDue(picture(), at(17, 31))).toBe(true);
  });

  it('"Lembrar em 30 min" traz o aviso de volta', () => {
    const snoozed = snoozeDayLog(markReminded(picture(), at(17, 30)), at(17, 32));
    expect(dayLogStatus(snoozed, at(17, 50))).toBe('snoozed');
    expect(dayLogWaiting(snoozed, at(17, 50))).toBe(true);
    expect(reminderDue(snoozed, at(18, 2))).toBe(true);
    expect(reminderDue(markReminded(snoozed, at(18, 2)), at(18, 10))).toBe(false);
  });

  it('diz quando é o próximo', () => {
    expect(nextReminder(picture(), at(10))).toEqual(at(17, 30));
    // Depois da hora de sexta (27), o próximo é segunda (30).
    expect(nextReminder(markReminded(picture(), at(17, 30, 27)), at(18, 0, 27))).toEqual(at(17, 30, 30));
    expect(nextReminder(picture({ settings: { ...DEFAULT_SETTINGS, dayLog: { on: true, at: '17:30', weekdays: [] } } }), at(10))).toBeNull();
  });
});

describe('o registro do dia no check-in', () => {
  it('começa por "O que você fez hoje?" e depois as pendências da tarefa atual', () => {
    const snapshot = picture({
      tasks: [task('a'), task('b')],
      pending: [{ id: 'p1', taskId: 'a', text: 'Pedir acesso', source: 'teams', createdAt: at(8).toISOString() }],
      focus: { taskId: 'a', since: at(8).toISOString(), how: 'click' },
    });
    expect(agendaOf(snapshot, at(17, 30), { day: true }).map((question) => question.kind)).toEqual(['day', 'pending']);
  });

  it('responder marca o dia como registrado, e o lembrete não volta hoje', () => {
    const opened = openConversation(picture({ tasks: [task('a')] }), context(at(17, 31)), { day: true });
    expect(opened.conversation?.day).toBe(true);
    expect(currentTurn(opened)?.question.kind).toBe('day');
    const answered = answerCurrent(opened, 'Terminei a validação e abri o PR.', 'voice', context(at(17, 33)));
    expect(answered.snapshot.dayLog?.doneOn).toBe('2026-11-25');
    expect(reminderDue(answered.snapshot, at(17, 40))).toBe(false);
  });

  it('com um check-in já aberto, a pergunta do dia vem logo depois da que está na tela', () => {
    const opened = openConversation(picture({ tasks: [task('a')] }), context(at(17, 0)));
    const day = openConversation(opened, context(at(17, 31)), { day: true });
    expect(day.conversation?.next[0]?.kind).toBe('day');
    expect(currentTurn(day)?.question.kind).toBe(currentTurn(opened)?.question.kind);
    // De novo, nada muda.
    expect(openConversation(day, context(at(17, 32)), { day: true })).toBe(day);
  });

  it('sem a IA, o que foi contado é oferecido como "onde parei" da tarefa atual (nunca como pedido)', () => {
    const question = { id: 'day', kind: 'day' as const, text: '', expects: 'text' as const };
    expect(withoutAi(question, 'Fiz a validação', 'a')).toEqual({ apply: [], offer: { kind: 'stopped', taskId: 'a', text: 'Fiz a validação' } });
    expect(withoutAi(question, 'Fiz a validação')).toEqual({ apply: [] });
  });
});

describe('no arquivo de dados', () => {
  it('guarda o lembrete e o registro do dia, e deixa de fora o que não vale', () => {
    const snapshot = picture({
      settings: { ...DEFAULT_SETTINGS, dayLog: { on: true, at: '18:10', weekdays: [1, 3] } },
      dayLog: { remindedOn: '2026-11-25', doneOn: '2026-11-25' },
    });
    const back = toSnapshot(migrate(JSON.parse(JSON.stringify(toPersisted(snapshot)))));
    expect(back.settings.dayLog).toEqual({ on: true, at: '18:10', weekdays: [1, 3] });
    expect(back.dayLog).toEqual({ remindedOn: '2026-11-25', doneOn: '2026-11-25' });
    const raw = { ...toPersisted(picture()), dayLog: { remindedOn: 'ontem', snoozedUntil: 'nunca' } };
    expect(toSnapshot(migrate(raw)).dayLog).toBeUndefined();
  });
});
