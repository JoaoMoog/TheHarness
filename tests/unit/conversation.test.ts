import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { ConversationChange, Finding, InboxItem, Meeting, PendingItem, Prevalidation, Question, Task } from '@shared/domain/model';
import { DEFAULT_SETTINGS } from '@shared/application/persisted';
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
} from '@shared/domain/checkin/conversation';
import { dayMoment } from '@shared/domain/control/moment';

/**
 * As regras da Conversa, sem a IA: as perguntas do dia, "sim" e "não", o que
 * vai para a IA e o que uma mudança proposta por ela pode fazer.
 */

/** Quarta-feira, 25 de novembro de 2026; o horário vai das 09:00 às 18:00. */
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

describe('as perguntas do dia', () => {
  it('divide o dia de trabalho com o mesmo relógio da Sala: manhã, meio do dia e fim do dia', () => {
    const settings = { workday: { start: '09:00', end: '18:00' } };
    expect(dayPartOf(settings, at(7))).toBe('morning');
    expect(dayPartOf(settings, at(10, 59))).toBe('morning');
    expect(dayPartOf(settings, at(11))).toBe('midday');
    // O lembrete de registrar o dia é às 17:30 (o padrão); o fim do dia começa meia hora antes.
    expect(dayPartOf(settings, at(16, 59))).toBe('midday');
    expect(dayPartOf(settings, at(17))).toBe('evening');
    expect(dayPartOf(settings, at(22))).toBe('evening');
    for (const [hour, minute] of [[7, 0], [10, 59], [11, 0], [16, 59], [17, 0], [22, 0]] as const) {
      const moment = dayMoment(settings, at(hour, minute));
      expect(dayPartOf(settings, at(hour, minute))).toBe(moment === 'day' ? 'midday' : moment);
    }
  });

  it('o fim do dia do check-in segue o lembrete que a pessoa marcou', () => {
    const settings = { workday: { start: '09:00', end: '18:00' }, dayLog: { on: true, at: '16:00', weekdays: [1, 2, 3, 4, 5] } };
    expect(dayPartOf(settings, at(15, 29))).toBe('midday');
    expect(dayPartOf(settings, at(15, 30))).toBe('evening');
  });

  it('de manhã: sempre "O que tem de novo?" primeiro, depois os cards que chegaram, o que vence hoje e as dúvidas não enviadas', () => {
    const tasks = [
      task('card', { cardId: 4521, title: 'Limite do PIX', card: { url: 'u', state: 'New', category: 'proposed', type: 'User Story', rev: 1, arrivedAt: at(8, 50).toISOString() } }),
      task('hoje', { dueOn: '2026-11-25' }),
      task('duvidas', { requestedBy: 'Marina', prevalidation: questions('O filtro vale para estornos?', 'Qual o limite?') }),
    ];
    const agenda = agendaOf(picture(tasks), MORNING);
    expect(kinds(agenda)).toEqual(['news', 'new-card:card', 'due:hoje', 'questions:duvidas']);
    expect(agenda[1]?.text).toBe('Chegou o card 4521, "Limite do PIX". Vai começar por ele agora? Se sim, o card vai para "em andamento".');
    expect(agenda[1]?.expects).toBe('yes-no');
    expect(agenda[3]).toMatchObject({ text: 'A pré-validação de "Tarefa duvidas" deixou 2 dúvidas para Marina. Você já mandou?', findingIds: ['f1', 'f2'] });
    expect(agenda[0]?.text).toBe('O que tem de novo? Me conta as tarefas que chegaram ou que você começou.');
  });

  it('de manhã, sem card novo: por onde começar, com o motivo', () => {
    const agenda = agendaOf(picture([task('a'), task('urgente', { priority: 1 })]), MORNING);
    expect(kinds(agenda)).toEqual(['news', 'start:urgente']);
    expect(agenda[1]?.text).toBe('Que tal começar por "Tarefa urgente"? É urgente. Vai começar por ela?');
  });

  it('no meio do dia: onde a pessoa parou na tarefa atual, e as pendências dela', () => {
    const tasks = [task('agora', { stage: 'doing' }), task('hoje', { dueOn: '2026-11-25' })];
    const agenda = agendaOf(picture(tasks, { focus: focusOn('agora'), pending: [pending('p1', 'agora', 'Pedir acesso ao banco de homologação')] }), MIDDAY);
    expect(kinds(agenda)).toEqual(['news', 'stopped:agora', 'pending:agora', 'due:hoje']);
    expect(agenda[2]).toMatchObject({ expects: 'yes-no', pendingIds: ['p1'], text: 'Em "Tarefa agora", a pendência "Pedir acesso ao banco de homologação" foi resolvida?' });
  });

  it('no fim do dia: onde a pessoa parou em cada tarefa mexida hoje, a atual primeiro', () => {
    const tasks = [
      task('ontem', { stage: 'doing', lastActivityAt: at(8).toISOString().replace('25T', '24T') }),
      task('mexida', { stage: 'doing', lastActivityAt: at(15).toISOString() }),
      task('agora', { stage: 'doing', lastActivityAt: at(16).toISOString() }),
    ];
    const agenda = agendaOf(
      picture(tasks, { focus: focusOn('agora'), pending: [pending('p1', 'agora', 'Um'), pending('p2', 'agora', 'Dois')] }),
      EVENING,
    );
    expect(kinds(agenda)).toEqual(['news', 'stopped:agora', 'stopped:mexida', 'pending:agora']);
    expect(agenda[3]).toMatchObject({ expects: 'text', text: '"Tarefa agora" tem 2 pendências: "Um" e "Dois". Alguma foi resolvida?' });
  });

  it('nunca mais de cinco perguntas', () => {
    const tasks = Array.from({ length: 8 }, (_, index) =>
      task(`t${index}`, { stage: 'doing', lastActivityAt: at(15).toISOString(), cardId: 100 + index, card: { url: 'u', state: 'New', category: 'proposed', type: 'Bug', rev: 1, arrivedAt: at(8).toISOString() } }),
    );
    expect(agendaOf(picture(tasks), MORNING)).toHaveLength(3);
    expect(agendaOf(picture(tasks, { focus: focusOn('t0') }), EVENING).length).toBeLessThanOrEqual(MOST_QUESTIONS);
  });

  it('uma pergunta cujo assunto mudou durante a Conversa é pulada', () => {
    const tasks = [task('a', { prevalidation: questions('Uma dúvida?') })];
    const [, question] = agendaOf(picture(tasks), MORNING);
    expect(question?.kind).toBe('questions');
    if (!question) return;
    expect(stillAskable(question, picture(tasks))).toBe(true);
    const answered = [task('a', { prevalidation: { ...questions('Uma dúvida?'), findings: [{ id: 'f1', section: 'questions', text: 'Uma dúvida?', verdict: { kind: 'asked' } }] } })];
    expect(stillAskable(question, picture(answered))).toBe(false);
    expect(stillAskable(question, picture([task('a', { stage: 'done', prevalidation: questions('Uma dúvida?') })]))).toBe(false);
    expect(stillAskable({ id: 'news', kind: 'news', text: '', expects: 'text' }, picture([]))).toBe(true);
  });
});

describe('"sim" e "não"', () => {
  it('em palavras do dia a dia, e se mais alguma coisa foi dita', () => {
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

  it('"sim" para um card novo começa a tarefa e marca o card como visto; "não" só marca como visto; sozinhos, sem IA', () => {
    const question: Question = { id: 'q', kind: 'new-card', text: '', expects: 'yes-no', taskId: 'card' };
    expect(rulesRead(question, 'sim')).toEqual({ updates: [{ kind: 'focus', taskId: 'card' }, { kind: 'seen-card', taskId: 'card' }], ai: false });
    expect(rulesRead(question, 'agora não')).toEqual({ updates: [{ kind: 'seen-card', taskId: 'card' }], ai: false });
    expect(rulesRead(question, 'sim, e a Marina pediu um filtro novo')).toMatchObject({ ai: true });
  });

  it('"sim" para as dúvidas as marca como enviadas; "sim" para uma pendência única a resolve; para várias, a IA diz qual', () => {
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

  it('"nada" em "Mais alguma coisa?" encerra, sem IA; qualquer outra coisa vai para a IA', () => {
    const news: Question = { id: 'news', kind: 'news', text: '', expects: 'text' };
    expect(rulesRead(news, 'Nada, obrigado.')).toEqual({ updates: [], ai: false });
    expect(rulesRead(news, 'A Marina pediu para mudar o filtro do relatório até sexta')).toEqual({ updates: [], ai: true });
    expect(rulesRead({ id: 's', kind: 'stopped', text: '', expects: 'text', taskId: 'a' }, 'Parei na validação do valor')).toEqual({ updates: [], ai: true });
  });

  it('sem a IA: onde a pessoa parou fica guardado; qualquer outra coisa é oferecida, com um clique', () => {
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

describe('o que vai para a IA', () => {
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

  it('nunca os nomes das reuniões de hoje, com qualquer acento ou maiúscula, nem nada que pareça segredo', () => {
    const meetings = [
      meeting('Revisão do orçamento Acme', at(10)),
      meeting('Daily', at(9, 15), { cancelled: true }),
      // É da sexta, não de hoje.
      meeting('Planejamento trimestral', new Date(2026, 10, 27, 10)),
    ];
    const said = 'Depois da revisao do ORÇAMENTO acme e da daily, voltei. Token ghp_abcdefghijklmnopqrstuvwxyz0123456789 no planejamento trimestral.';
    const sent = withoutMeetingNames(said, meetings, MIDDAY);
    expect(sent).toContain(`Depois da ${MEETING_MARK} e da ${MEETING_MARK}, voltei.`);
    expect(sent).not.toMatch(/orçamento|orcamento|daily|ghp_/i);
    // Só as de hoje: a reunião de outro dia não é assunto de hoje.
    expect(sent).toContain('planejamento trimestral');
    // Uma palavra que só contém o nome de uma reunião fica.
    expect(withoutMeetingNames('A dailymotion caiu', meetings, MIDDAY)).toBe('A dailymotion caiu');
  });
});

describe('o que uma mudança vinda da IA pode fazer', () => {
  const withCard = task('card', { cardId: 4521, card: { url: 'u', state: 'Active', category: 'in-progress', type: 'User Story', rev: 3 } });
  const snapshot = (extra: Partial<Picture> = {}) =>
    picture([task('a', { dueOn: '2026-11-27' }), withCard, task('feita', { stage: 'done' })], {
      pending: [pending('p1', 'a', 'Pedir acesso'), pending('p2', 'a', 'Já foi', { doneAt: at(9).toISOString() })],
      ...extra,
    });

  it('faz o que as regras permitem, pede um clique para concluir e nunca mexe no que é do card', () => {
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

  it('uma tarefa nova não repete uma que já existe; o que falta só se completa em tarefa sem card', () => {
    const fresh = { kind: 'task' as const, title: 'Criar filtro', summary: '', acceptance: [] };
    expect(planUpdate(fresh, snapshot())).toEqual({ state: 'apply' });
    expect(planUpdate({ ...fresh, title: 'tarefa A' }, snapshot())).toEqual({ state: 'refuse', refused: 'already-there' });
    expect(planUpdate({ ...fresh, title: 'Tarefa feita' }, snapshot())).toEqual({ state: 'apply' });
    const earlier: ConversationChange[] = [{ id: 'c1', turnId: 't1', update: fresh, by: 'ai', state: 'applied', at: at(9).toISOString() }];
    expect(planUpdate({ ...fresh, title: 'criar FILTRO.' }, snapshot(), earlier)).toEqual({ state: 'refuse', refused: 'already-there' });

    expect(planUpdate({ kind: 'details', taskId: 'a', acceptance: ['Sai no PDF'] }, snapshot())).toEqual({ state: 'apply' });
    expect(planUpdate({ kind: 'details', taskId: 'a', acceptance: [] }, snapshot())).toEqual({ state: 'refuse', refused: 'nothing-to-do' });
    expect(planUpdate({ kind: 'details', taskId: 'card', acceptance: ['x'] }, snapshot())).toEqual({ state: 'refuse', refused: 'card-owns-it' });
    expect(planUpdate({ kind: 'details', taskId: 'feita', acceptance: ['x'] }, snapshot())).toEqual({ state: 'refuse', refused: 'task-gone' });
  });

  it('recusa o que não existe mais, o que já está assim e o mesmo pedido duas vezes', () => {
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

describe('a resposta da IA, lida com tolerância', () => {
  const known = { taskIds: new Set(['a', 'b']), pendingIds: new Set(['p1']), systemIds: new Set(['portal']) };

  it('mantém só mudanças da lista fechada, sobre o que existe', () => {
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

  it('uma tarefa nova e o que falta numa tarefa, como um Product Owner escreveria; nada inventado', () => {
    const read = readConversationAnswer(
      {
        heard: 'Você começou o filtro.',
        updates: [
          { kind: 'task', title: '  Criar filtro por data ', text: 'O relatório filtra por data.', acceptance: ['Filtra por início e fim', '', 7], from: 'Marina', systemId: 'portal', dueOn: '2026-11-27', priority: 1, start: true },
          { kind: 'task', title: 'Outra', text: null, acceptance: null, from: null, systemId: 'inventado', dueOn: 'sexta', priority: 9, start: 'sim' },
          { kind: 'task', title: '', text: 'Sem título' },
          { kind: 'details', taskId: 'a', text: null, acceptance: ['Sai no PDF'], from: 'Pedro', systemId: null },
          { kind: 'details', taskId: 'a', text: null, acceptance: null, from: null, systemId: null },
          { kind: 'details', taskId: 'inventada', text: 'x' },
        ],
        ask: 'Para quando é?',
      },
      known,
    );
    expect(read.updates).toEqual([
      { kind: 'task', title: 'Criar filtro por data', summary: 'O relatório filtra por data.', acceptance: ['Filtra por início e fim'], from: 'Marina', systemId: 'portal', dueOn: '2026-11-27', priority: 1, start: true },
      { kind: 'task', title: 'Outra', summary: '', acceptance: [] },
      { kind: 'details', taskId: 'a', acceptance: ['Sai no PDF'], requestedBy: 'Pedro' },
    ]);
    expect(read.ask).toBe('Para quando é?');
  });

  it('no máximo seis mudanças; nada de uma resposta que não é resposta', () => {
    const many = Array.from({ length: 10 }, (_, index) => ({ kind: 'pending-add', taskId: 'a', text: `Pendência ${index}` }));
    expect(readConversationAnswer({ heard: 'x', updates: many, ask: null }, known).updates).toHaveLength(MOST_UPDATES);
    expect(readConversationAnswer('nada disso', known)).toEqual({ heard: '', updates: [], ask: null });
    expect(readConversationAnswer({ heard: 'x', updates: [], ask: 'Em qual tarefa?' }, known).ask).toBe('Em qual tarefa?');
    // A própria tela põe "Entendi:" na frente.
    expect(readConversationAnswer({ heard: 'Entendi, nada a mudar.', updates: [], ask: null }, known).heard).toBe('Nada a mudar.');
    expect(readConversationAnswer({ heard: 'Entendi: você parou na validação.', updates: [], ask: null }, known).heard).toBe('Você parou na validação.');
    expect(readConversationAnswer({ heard: 'Entendimento parcial.', updates: [], ask: null }, known).heard).toBe('Entendimento parcial.');
  });
});

describe('o que uma resposta envia para a IA', () => {
  it('a resposta sem os nomes das reuniões de hoje, as tarefas por id e título (a atual primeiro), e nada mais', () => {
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
