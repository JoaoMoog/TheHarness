import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/api';
import type { ConversationChange, Finding, InboxItem, Meeting, PendingItem, Prevalidation, Question, Task } from '@shared/domain';
import { DEFAULT_SETTINGS } from '@shared/engine/persisted';
import {
  MEETING_MARK,
  MOST_QUESTIONS,
  MOST_UPDATES,
  agendaOf,
  conversationInputOf,
  dayPartOf,
  planUpdate,
  readConversationAnswer,
  rulesRead,
  stillAskable,
  withoutAi,
  withoutMeetingNames,
  yesOrNo,
} from '@shared/rules/conversation';

/**
 * The Conversa's rules, without the AI: the questions of the day, "sim" and
 * "não", what goes to the AI, and what a change it proposes may do.
 */

/** Wednesday, 25 November 2026; the working day goes from 09:00 to 18:00. */
const at = (hour: number, minute = 0): Date => new Date(2026, 10, 25, hour, minute);
const MORNING = at(9, 30);
const MIDDAY = at(14);
const EVENING = at(17, 15);
const NOT_STARTED = { status: 'not-started' } as const;

function task(id: string, extra: Partial<Task> = {}): Task {
  return {
    id,
    title: `Tarefa ${id}`,
    summary: '',
    acceptance: [],
    priority: 2,
    stage: 'todo',
    lastActivityAt: at(8).toISOString(),
    repositories: [],
    review: { status: 'none' },
    promotions: { dev: NOT_STARTED, hml: NOT_STARTED, prod: NOT_STARTED },
    clientValidation: 'not-sent',
    documents: [],
    history: [],
    ...extra,
  };
}

function questions(...texts: string[]): Prevalidation {
  const findings: Finding[] = texts.map((text, index) => ({ id: `f${index + 1}`, section: 'questions', text }));
  return { runId: 'r', status: 'done', startedAt: at(8).toISOString(), findings, usedNoteIds: [], codeRead: [] };
}

function pending(id: string, taskId: string, text: string, extra: Partial<PendingItem> = {}): PendingItem {
  return { id, taskId, text, source: 'teams', createdAt: at(8).toISOString(), ...extra };
}

type Picture = Pick<Snapshot, 'tasks' | 'pending' | 'settings' | 'focus' | 'inbox'>;

function picture(tasks: Task[], extra: Partial<Picture> = {}): Picture {
  return { tasks, pending: [], inbox: [], settings: { ...DEFAULT_SETTINGS }, ...extra };
}

const kinds = (agenda: readonly Question[]) => agenda.map((question) => `${question.kind}${question.taskId ? `:${question.taskId}` : ''}`);
const focusOn = (taskId: string) => ({ taskId, since: at(8).toISOString(), how: 'click' as const });

describe('the questions of the day', () => {
  it('splits the working day into the morning, the middle and the end', () => {
    const workday = { start: '09:00', end: '18:00' };
    expect(dayPartOf(workday, at(7))).toBe('morning');
    expect(dayPartOf(workday, at(10, 59))).toBe('morning');
    expect(dayPartOf(workday, at(11))).toBe('midday');
    expect(dayPartOf(workday, at(16, 29))).toBe('midday');
    expect(dayPartOf(workday, at(16, 30))).toBe('evening');
    expect(dayPartOf(workday, at(22))).toBe('evening');
  });

  it('in the morning: the cards that arrived, what is due today, the questions not sent, and always "Mais alguma coisa?" last', () => {
    const tasks = [
      task('card', { cardId: 4521, title: 'Limite do PIX', card: { url: 'u', state: 'New', category: 'proposed', type: 'User Story', rev: 1, arrivedAt: at(8, 50).toISOString() } }),
      task('hoje', { dueOn: '2026-11-25' }),
      task('duvidas', { requestedBy: 'Marina', prevalidation: questions('O filtro vale para estornos?', 'Qual o limite?') }),
    ];
    const agenda = agendaOf(picture(tasks), MORNING);
    expect(kinds(agenda)).toEqual(['new-card:card', 'due:hoje', 'questions:duvidas', 'news']);
    expect(agenda[0]?.text).toBe('Chegou o card 4521, "Limite do PIX". Vai começar por ele agora? Se sim, o card vai para "em andamento".');
    expect(agenda[0]?.expects).toBe('yes-no');
    expect(agenda[2]).toMatchObject({ text: 'A pré-validação de "Tarefa duvidas" deixou 2 dúvidas para Marina. Você já mandou?', findingIds: ['f1', 'f2'] });
    expect(agenda.at(-1)?.text).toBe('Mais alguma coisa? Algum pedido novo?');
  });

  it('in the morning, with no new card: where to start, with the reason', () => {
    const agenda = agendaOf(picture([task('a'), task('urgente', { priority: 1 })]), MORNING);
    expect(kinds(agenda)).toEqual(['start:urgente', 'news']);
    expect(agenda[0]?.text).toBe('Que tal começar por "Tarefa urgente"? É urgente. Vai começar por ela?');
  });

  it('in the middle of the day: where the person stopped on the task they are on, and its follow-ups', () => {
    const tasks = [task('agora', { stage: 'doing' }), task('hoje', { dueOn: '2026-11-25' })];
    const agenda = agendaOf(picture(tasks, { focus: focusOn('agora'), pending: [pending('p1', 'agora', 'Pedir acesso ao banco de homologação')] }), MIDDAY);
    expect(kinds(agenda)).toEqual(['stopped:agora', 'pending:agora', 'due:hoje', 'news']);
    expect(agenda[1]).toMatchObject({ expects: 'yes-no', pendingIds: ['p1'], text: 'Em "Tarefa agora", a pendência "Pedir acesso ao banco de homologação" foi resolvida?' });
  });

  it('at the end of the day: where the person stopped on each task touched today, the current one first', () => {
    const tasks = [
      task('ontem', { stage: 'doing', lastActivityAt: at(8).toISOString().replace('25T', '24T') }),
      task('mexida', { stage: 'doing', lastActivityAt: at(15).toISOString() }),
      task('agora', { stage: 'doing', lastActivityAt: at(16).toISOString() }),
    ];
    const agenda = agendaOf(
      picture(tasks, { focus: focusOn('agora'), pending: [pending('p1', 'agora', 'Um'), pending('p2', 'agora', 'Dois')] }),
      EVENING,
    );
    expect(kinds(agenda)).toEqual(['stopped:agora', 'stopped:mexida', 'pending:agora', 'news']);
    expect(agenda[2]).toMatchObject({ expects: 'text', text: '"Tarefa agora" tem 2 pendências: "Um" e "Dois". Alguma foi resolvida?' });
  });

  it('never more than five questions', () => {
    const tasks = Array.from({ length: 8 }, (_, index) =>
      task(`t${index}`, { stage: 'doing', lastActivityAt: at(15).toISOString(), cardId: 100 + index, card: { url: 'u', state: 'New', category: 'proposed', type: 'Bug', rev: 1, arrivedAt: at(8).toISOString() } }),
    );
    expect(agendaOf(picture(tasks), MORNING)).toHaveLength(3);
    expect(agendaOf(picture(tasks, { focus: focusOn('t0') }), EVENING).length).toBeLessThanOrEqual(MOST_QUESTIONS);
  });

  it('a question whose subject changed during the Conversa is skipped', () => {
    const tasks = [task('a', { prevalidation: questions('Uma dúvida?') })];
    const [question] = agendaOf(picture(tasks), MORNING);
    expect(question?.kind).toBe('questions');
    if (!question) return;
    expect(stillAskable(question, picture(tasks))).toBe(true);
    const answered = [task('a', { prevalidation: { ...questions('Uma dúvida?'), findings: [{ id: 'f1', section: 'questions', text: 'Uma dúvida?', verdict: { kind: 'asked' } }] } })];
    expect(stillAskable(question, picture(answered))).toBe(false);
    expect(stillAskable(question, picture([task('a', { stage: 'done', prevalidation: questions('Uma dúvida?') })]))).toBe(false);
    expect(stillAskable({ id: 'news', kind: 'news', text: '', expects: 'text' }, picture([]))).toBe(true);
  });
});

describe('"sim" and "não"', () => {
  it('in everyday words, and whether anything else was said', () => {
    expect(yesOrNo('Sim')).toEqual({ answer: 'yes', alone: true });
    expect(yesOrNo('Pode, vou começar por esse agora.')).toEqual({ answer: 'yes', alone: true });
    expect(yesOrNo('Já mandei sim')).toEqual({ answer: 'yes', alone: true });
    expect(yesOrNo('Aham')).toEqual({ answer: 'yes', alone: true });
    expect(yesOrNo('Não.')).toEqual({ answer: 'no', alone: true });
    expect(yesOrNo('Ainda não')).toEqual({ answer: 'no', alone: true });
    expect(yesOrNo('Nada, obrigado')).toEqual({ answer: 'no', alone: true });
    expect(yesOrNo('Sim, mas falta o teste da noite')).toEqual({ answer: 'yes', alone: false });
    expect(yesOrNo('Não, a Marina pediu para esperar')).toEqual({ answer: 'no', alone: false });
    expect(yesOrNo('Não sei')).toBeNull();
    expect(yesOrNo('Talvez amanhã')).toBeNull();
    expect(yesOrNo('Parei na validação do valor')).toBeNull();
    expect(yesOrNo('')).toBeNull();
  });

  it('"sim" to a new card starts it and marks it seen; "não" only marks it seen; on their own, no AI', () => {
    const question: Question = { id: 'q', kind: 'new-card', text: '', expects: 'yes-no', taskId: 'card' };
    expect(rulesRead(question, 'sim')).toEqual({ updates: [{ kind: 'focus', taskId: 'card' }, { kind: 'seen-card', taskId: 'card' }], ai: false });
    expect(rulesRead(question, 'agora não')).toEqual({ updates: [{ kind: 'seen-card', taskId: 'card' }], ai: false });
    expect(rulesRead(question, 'sim, e a Marina pediu um filtro novo')).toMatchObject({ ai: true });
  });

  it('"sim" to the questions marks them sent; "sim" to a single follow-up solves it; to several, the AI says which', () => {
    expect(rulesRead({ id: 'q', kind: 'questions', text: '', expects: 'yes-no', taskId: 'a', findingIds: ['f1', 'f2'] }, 'já mandei')).toEqual({
      updates: [{ kind: 'questions-sent', taskId: 'a', findingIds: ['f1', 'f2'] }],
      ai: false,
    });
    expect(rulesRead({ id: 'q', kind: 'pending', text: '', expects: 'yes-no', taskId: 'a', pendingIds: ['p1'] }, 'sim')).toEqual({
      updates: [{ kind: 'pending-done', pendingId: 'p1' }],
      ai: false,
    });
    expect(rulesRead({ id: 'q', kind: 'pending', text: '', expects: 'text', taskId: 'a', pendingIds: ['p1', 'p2'] }, 'sim')).toEqual({ updates: [], ai: true });
  });

  it('"nada" to "Mais alguma coisa?" ends it, with no AI; anything else goes to the AI', () => {
    const news: Question = { id: 'news', kind: 'news', text: '', expects: 'text' };
    expect(rulesRead(news, 'Nada, obrigado.')).toEqual({ updates: [], ai: false });
    expect(rulesRead(news, 'A Marina pediu para mudar o filtro do relatório até sexta')).toEqual({ updates: [], ai: true });
    expect(rulesRead({ id: 's', kind: 'stopped', text: '', expects: 'text', taskId: 'a' }, 'Parei na validação do valor')).toEqual({ updates: [], ai: true });
  });

  it('without the AI: where the person stopped is kept; anything else is offered, with a click', () => {
    expect(withoutAi({ id: 's', kind: 'stopped', text: '', expects: 'text', taskId: 'a' }, ' Parei na validação ')).toEqual({
      apply: [{ kind: 'stopped', taskId: 'a', text: 'Parei na validação' }],
    });
    expect(withoutAi({ id: 'd', kind: 'due', text: '', expects: 'text', taskId: 'a' }, 'Falta o teste')).toEqual({
      apply: [],
      offer: { kind: 'stopped', taskId: 'a', text: 'Falta o teste' },
    });
    expect(withoutAi({ id: 'news', kind: 'news', text: '', expects: 'text' }, 'Mudar o filtro do relatório')).toEqual({
      apply: [],
      offer: { kind: 'request', text: 'Mudar o filtro do relatório' },
    });
  });
});

describe('what goes to the AI', () => {
  const meeting = (subject: string, start: Date, extra: Partial<Meeting> = {}): Meeting => ({
    id: subject,
    subject,
    start: start.toISOString(),
    end: new Date(start.getTime() + 30 * 60_000).toISOString(),
    showAs: 'busy',
    allDay: false,
    cancelled: false,
    declined: false,
    ...extra,
  });

  it("never today's meeting names, whatever the accents and capitals, nor anything that looks like a secret", () => {
    const meetings = [
      meeting('Revisão do orçamento Acme', at(10)),
      meeting('Daily', at(9, 15), { cancelled: true }),
      // Friday's, not today's.
      meeting('Planejamento trimestral', new Date(2026, 10, 27, 10)),
    ];
    const said = 'Depois da revisao do ORÇAMENTO acme e da daily, voltei. Token ghp_abcdefghijklmnopqrstuvwxyz0123456789 no planejamento trimestral.';
    const sent = withoutMeetingNames(said, meetings, MIDDAY);
    expect(sent).toContain(`Depois da ${MEETING_MARK} e da ${MEETING_MARK}, voltei.`);
    expect(sent).not.toMatch(/orçamento|orcamento|daily|ghp_/i);
    // Only today's: another day's meeting is not today's business.
    expect(sent).toContain('planejamento trimestral');
    // A word that only contains a meeting's name stays.
    expect(withoutMeetingNames('A dailymotion caiu', meetings, MIDDAY)).toBe('A dailymotion caiu');
  });
});

describe('what a change from the AI may do', () => {
  const withCard = task('card', { cardId: 4521, card: { url: 'u', state: 'Active', category: 'in-progress', type: 'User Story', rev: 3 } });
  const snapshot = (extra: Partial<Picture> = {}) =>
    picture([task('a', { dueOn: '2026-11-27' }), withCard, task('feita', { stage: 'done' })], {
      pending: [pending('p1', 'a', 'Pedir acesso'), pending('p2', 'a', 'Já foi', { doneAt: at(9).toISOString() })],
      ...extra,
    });

  it('makes what the rules allow, asks a click to conclude, and never touches what is the card\'s', () => {
    expect(planUpdate({ kind: 'stopped', taskId: 'a', text: 'Parei no teste' }, snapshot())).toEqual({ state: 'apply' });
    expect(planUpdate({ kind: 'focus', taskId: 'a' }, snapshot())).toEqual({ state: 'apply' });
    expect(planUpdate({ kind: 'conclude', taskId: 'a' }, snapshot())).toEqual({ state: 'propose' });
    expect(planUpdate({ kind: 'pending-add', taskId: 'card', text: 'Falar com a Marina' }, snapshot())).toEqual({ state: 'apply' });
    expect(planUpdate({ kind: 'pending-done', pendingId: 'p1' }, snapshot())).toEqual({ state: 'apply' });
    expect(planUpdate({ kind: 'due', taskId: 'a', dueOn: '2026-11-30' }, snapshot())).toEqual({ state: 'apply' });
    expect(planUpdate({ kind: 'priority', taskId: 'a', priority: 1 }, snapshot())).toEqual({ state: 'apply' });
    expect(planUpdate({ kind: 'request', text: 'Mudar o filtro' }, snapshot())).toEqual({ state: 'apply' });
    expect(planUpdate({ kind: 'remember', text: 'A homologação cai às 22h', noteKind: 'how-it-works' }, snapshot())).toEqual({ state: 'apply' });

    expect(planUpdate({ kind: 'due', taskId: 'card', dueOn: '2026-11-30' }, snapshot())).toEqual({ state: 'refuse', refused: 'card-owns-it' });
    expect(planUpdate({ kind: 'priority', taskId: 'card', priority: 1 }, snapshot())).toEqual({ state: 'refuse', refused: 'card-owns-it' });
  });

  it('refuses what no longer exists, what is already so, and the same request twice', () => {
    expect(planUpdate({ kind: 'stopped', taskId: 'feita', text: 'x' }, snapshot())).toEqual({ state: 'refuse', refused: 'task-gone' });
    expect(planUpdate({ kind: 'focus', taskId: 'sumiu' }, snapshot())).toEqual({ state: 'refuse', refused: 'task-gone' });
    expect(planUpdate({ kind: 'focus', taskId: 'a' }, snapshot({ focus: focusOn('a') }))).toEqual({ state: 'refuse', refused: 'nothing-to-do' });
    expect(planUpdate({ kind: 'pending-done', pendingId: 'p2' }, snapshot())).toEqual({ state: 'refuse', refused: 'nothing-to-do' });
    expect(planUpdate({ kind: 'pending-done', pendingId: 'p9' }, snapshot())).toEqual({ state: 'refuse', refused: 'unknown-pending' });
    expect(planUpdate({ kind: 'due', taskId: 'a', dueOn: '2026-11-27' }, snapshot())).toEqual({ state: 'refuse', refused: 'nothing-to-do' });

    const inbox: InboxItem[] = [{ id: 'i1', text: 'Mudar o filtro!', source: 'teams', receivedAt: at(8).toISOString() } as InboxItem];
    expect(planUpdate({ kind: 'request', text: 'mudar o FILTRO' }, snapshot({ inbox }))).toEqual({ state: 'refuse', refused: 'already-there' });
    const earlier: ConversationChange[] = [
      { id: 'c1', turnId: 't1', update: { kind: 'request', text: 'Criar o relatório' }, by: 'ai', state: 'applied', at: at(9).toISOString() },
    ];
    expect(planUpdate({ kind: 'request', text: 'Criar o relatório.' }, snapshot(), earlier)).toEqual({ state: 'refuse', refused: 'already-there' });
  });
});

describe("the AI's answer, read the tolerant way", () => {
  const known = { taskIds: new Set(['a', 'b']), pendingIds: new Set(['p1']), systemIds: new Set(['portal']) };

  it('keeps only changes from the closed list, about what exists', () => {
    const read = readConversationAnswer(
      {
        heard: 'Você parou na validação e pediu um filtro novo.',
        updates: [
          { kind: 'stopped', taskId: 'a', text: 'Parei na validação do valor.' },
          { kind: 'stopped', taskId: 'inventada', text: 'x' },
          { kind: 'pending-done', pendingId: 'p1' },
          { kind: 'pending-done', pendingId: 'p9' },
          { kind: 'request', text: 'Filtro por data no relatório', from: 'Marina', systemId: 'portal' },
          { kind: 'request', text: 'Outro', systemId: 'inventado' },
          { kind: 'due', taskId: 'b', dueOn: '2026-11-30' },
          { kind: 'due', taskId: 'b', dueOn: 'sexta' },
          { kind: 'delete-everything', taskId: 'a' },
          { kind: 'remember', text: 'A homologação cai às 22h', noteKind: 'nonsense' },
        ],
        ask: '',
      },
      known,
    );
    expect(read.heard).toBe('Você parou na validação e pediu um filtro novo.');
    expect(read.ask).toBeNull();
    expect(read.updates).toEqual([
      { kind: 'stopped', taskId: 'a', text: 'Parei na validação do valor.' },
      { kind: 'pending-done', pendingId: 'p1' },
      { kind: 'request', text: 'Filtro por data no relatório', from: 'Marina', systemId: 'portal' },
      { kind: 'request', text: 'Outro' },
      { kind: 'due', taskId: 'b', dueOn: '2026-11-30' },
      { kind: 'remember', text: 'A homologação cai às 22h', noteKind: 'how-it-works' },
    ]);
  });

  it('at most six changes; nothing at all from an answer that is not one', () => {
    const many = Array.from({ length: 10 }, (_, index) => ({ kind: 'pending-add', taskId: 'a', text: `Pendência ${index}` }));
    expect(readConversationAnswer({ heard: 'x', updates: many, ask: null }, known).updates).toHaveLength(MOST_UPDATES);
    expect(readConversationAnswer('nada disso', known)).toEqual({ heard: '', updates: [], ask: null });
    expect(readConversationAnswer({ heard: 'x', updates: [], ask: 'Em qual tarefa?' }, known).ask).toBe('Em qual tarefa?');
    // The screen puts "Entendi:" in front itself.
    expect(readConversationAnswer({ heard: 'Entendi, nada a mudar.', updates: [], ask: null }, known).heard).toBe('Nada a mudar.');
    expect(readConversationAnswer({ heard: 'Entendi: você parou na validação.', updates: [], ask: null }, known).heard).toBe('Você parou na validação.');
    expect(readConversationAnswer({ heard: 'Entendimento parcial.', updates: [], ask: null }, known).heard).toBe('Entendimento parcial.');
  });
});

describe('what one answer sends to the AI', () => {
  it("the answer without today's meeting names, the tasks by id and title (the current one first), and nothing else", () => {
    const tasks = [task('a', { stage: 'doing', lastActivityAt: at(9).toISOString() }), task('agora', { stage: 'doing', cardId: 4521 }), task('feita', { stage: 'done' })];
    const meetings: Meeting[] = [
      { id: 'm1', subject: 'Comitê de Crédito Sigiloso', start: at(10).toISOString(), end: at(11).toISOString(), showAs: 'busy', allDay: false, cancelled: false, declined: false },
    ];
    const turn = {
      id: 'tn-1',
      question: { id: 'stopped:agora', kind: 'stopped' as const, text: 'Onde você parou em "Tarefa agora"?', expects: 'text' as const, taskId: 'agora' },
      askedAt: at(14).toISOString(),
      answer: { text: 'Depois do comitê de crédito sigiloso, parei na validação.', by: 'voice' as const, at: at(14).toISOString() },
    };
    const input = conversationInputOf(
      { ...picture(tasks, { focus: focusOn('agora'), pending: [pending('p1', 'agora', 'Pedir acesso'), pending('p2', 'feita', 'De outra')] }), systems: [], meetings: { readAt: at(8).toISOString(), items: meetings }, variables: [] },
      turn,
      MIDDAY,
      ['{"kind":"focus","taskId":"agora"}'],
    );
    expect(input.answer).toBe('Depois do [reunião], parei na validação.');
    expect(JSON.stringify(input)).not.toMatch(/sigiloso/i);
    expect(input.openTasks.map((each) => [each.id, each.current, each.cardId])).toEqual([
      ['agora', true, 4521],
      ['a', false, null],
    ]);
    expect(input.pending).toEqual([{ id: 'p1', taskId: 'agora', text: 'Pedir acesso' }]);
    expect(input.done).toEqual(['{"kind":"focus","taskId":"agora"}']);
    expect(input.today).toEqual({ date: '2026-11-25', weekday: 'quarta-feira' });
    expect(input.model).toBe('auto');
  });
});
