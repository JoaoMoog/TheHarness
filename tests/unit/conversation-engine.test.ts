import { describe, expect, it } from 'vitest';
import type { Task } from '@shared/domain/model';
import { createEngine } from '@shared/application/engine';
import { createMemoryStore } from '@shared/application/memory-store';
import { emptyState } from '@shared/application/persisted';
import type { PersistedState } from '@shared/application/persisted';
import { ConnectError } from '@shared/application/ports';
import type { AiService, AzureService, CardComment, CardFieldChange, CardNow, CardState, ConversationInput } from '@shared/application/ports';

/**
 * A Conversa no motor, com um Azure de mentira e sem IA: só as regras
 * entendem "sim", "não" e "nada", o ponto onde a pessoa parou fica guardado,
 * e o comentário dele chega ao card uma única vez, quando a Conversa termina.
 */

const ORG = 'https://dev.azure.com/empresa';
const STATES: CardState[] = [
  { name: 'New', category: 'proposed' },
  { name: 'Active', category: 'in-progress' },
  { name: 'Resolved', category: 'resolved' },
  { name: 'Closed', category: 'completed' },
];

function task(id: string, cardId: number, state: string, category: 'proposed' | 'in-progress', stage: Task['stage'], extra: Partial<Task> = {}): Task {
  return {
    id,
    cardId,
    title: `Card ${cardId}`,
    summary: '',
    acceptance: [],
    priority: 2,
    stage,
    lastActivityAt: '2026-11-25T11:00:00.000Z',
    repositories: [],
    review: { status: 'none' },
    promotions: { dev: { status: 'not-started' }, hml: { status: 'not-started' }, prod: { status: 'not-started' } },
    clientValidation: 'not-sent',
    documents: [],
    history: [],
    card: { url: `${ORG}/Pagamentos/_workitems/edit/${cardId}`, state, category, type: 'User Story', rev: 1 },
    ...extra,
  };
}

/** O Azure como o teste o encena: dois cards e um log das chamadas. */
function scriptedAzure() {
  const cards = new Map<number, CardNow>([
    [102, { rev: 1, state: 'New', category: 'proposed' }],
    [101, { rev: 1, state: 'Active', category: 'in-progress' }],
  ]);
  const comments = new Map<number, CardComment[]>();
  const log: string[] = [];
  let commentId = 700;
  const azure: Partial<AzureService> = {
    async statesOf() {
      return STATES;
    },
    async cardNow(_org, id) {
      return { ...cards.get(id)! };
    },
    async changeCard(_org, id, changes: CardFieldChange[], rev) {
      log.push(`change ${id}@${rev} ${changes.map((change) => `${change.path.split('.').at(-1)}=${change.value}`).join(' ')}`);
      const card = cards.get(id)!;
      for (const change of changes) {
        if (change.path === '/fields/System.State') {
          card.state = String(change.value);
          card.category = STATES.find((state) => state.name === change.value)!.category;
        }
      }
      card.rev += 1;
      return { ...card };
    },
    async comments(_org, _project, id) {
      return [...(comments.get(id) ?? [])].reverse();
    },
    async saveComment(_org, _project, id, text, existing) {
      log.push(`comment ${id}${existing ? ` #${existing}` : ' new'}: ${text}`);
      const number = existing ?? ++commentId;
      comments.set(id, [...(comments.get(id) ?? []).filter((comment) => comment.id !== number), { id: number, text }]);
      return number;
    },
  };
  return { azure, log };
}

/** O app com o Azure conectado: um card que acabou de chegar (102) e a história em que a pessoa está (101). */
async function open(start: Date) {
  let clock = start;
  let id = 0;
  const azure = scriptedAzure();
  const state: PersistedState = {
    ...emptyState(),
    // O card anda sozinho só com os cards liberados (0.44.0).
    settings: { ...emptyState().settings, alone: ['cards'] },
    tasks: [
      task('t-102', 102, 'New', 'proposed', 'todo', { card: { url: `${ORG}/Pagamentos/_workitems/edit/102`, state: 'New', category: 'proposed', type: 'User Story', rev: 1, arrivedAt: '2026-11-25T11:50:00.000Z' } }),
      task('t-101', 101, 'Active', 'in-progress', 'doing'),
    ],
    variables: { AZURE_DEVOPS_ORG: { value: ORG, source: 'connect' } },
    connections: [{ id: 'azure', connected: true, account: 'voce@empresa.com.br', method: 'pat', checkedAt: '2026-11-25T08:00:00.000Z' }],
  };
  const engine = await createEngine({ store: createMemoryStore(state), now: () => clock, newId: (prefix) => `${prefix}-${++id}`, services: { azure: azure.azure as AzureService } });
  const settle = async (): Promise<void> => {
    for (let round = 0; round < 20; round++) await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  const current = () => {
    const conversation = engine.getSnapshot().conversation;
    return conversation?.turns.find((turn) => turn.id === conversation.current);
  };
  return { engine, azure, settle, current, at: (hour: number, minute = 0) => (clock = new Date(2026, 10, 25, hour, minute)) };
}

describe('a Conversa, só com as regras', () => {
  it('"sim" para o card novo começa a tarefa e leva o card para "Active"; "Desfazer" traz o card de volta', async () => {
    const { engine, azure, settle, current } = await open(new Date(2026, 10, 25, 9, 30));
    await engine.startConversation();
    // O check-in abre perguntando o que tem de novo.
    expect(current()?.question.kind).toBe('news');
    await engine.skipQuestion();
    expect(current()?.question).toMatchObject({ kind: 'new-card', taskId: 't-102' });

    await engine.answerConversation('Sim, pode começar', 'voice');
    await settle();
    expect(engine.getSnapshot().focus?.taskId).toBe('t-102');
    expect(azure.log).toEqual(['change 102@1 State=Active']);
    expect(current()).toBeUndefined();

    const start = engine.getSnapshot().conversation?.changes.find((change) => change.update.kind === 'focus');
    await engine.undoConversationChange(start!.id);
    await settle();
    expect(azure.log).toEqual(['change 102@1 State=Active', 'change 102@2 State=New']);
    expect(engine.getSnapshot().focus).toBeUndefined();
    expect(engine.getSnapshot().conversation?.changes.find((change) => change.id === start!.id)?.state).toBe('undone');
  });

  it('onde a pessoa parou fica guardado na hora, e chega ao card uma única vez, quando a Conversa termina', async () => {
    const { engine, azure, settle, current, at } = await open(new Date(2026, 10, 25, 14, 0));
    await engine.focusTask('t-101');
    await engine.startConversation();
    // Sem a IA, o que há de novo, que as regras não sabem escrever como tarefa, é oferecido como pedido, com um clique.
    expect(current()?.question.kind).toBe('news');
    await engine.answerConversation('A Marina pediu para mudar o filtro do relatório até sexta.', 'typed');
    const offered = engine.getSnapshot().conversation?.changes.at(-1);
    expect(offered).toMatchObject({ state: 'proposed', update: { kind: 'request', text: 'A Marina pediu para mudar o filtro do relatório até sexta.' } });
    await engine.acceptConversationChange(offered!.id);
    expect(engine.getSnapshot().inbox[0]).toMatchObject({ source: 'conversation' });

    expect(current()?.question).toMatchObject({ kind: 'stopped', taskId: 't-101' });
    // Sem IA: a resposta sobre onde a pessoa parou fica guardada como foi dita.
    await engine.answerConversation('Parei na validação do valor, falta subir para homologação.', 'voice');
    await settle();
    const story = engine.getSnapshot().tasks.find((each) => each.id === 't-101')!;
    expect(story.stoppedAt).toMatchObject({ note: 'Parei na validação do valor, falta subir para homologação.', cardHeld: true });
    expect(azure.log.filter((line) => line.startsWith('comment'))).toEqual([]);
    expect(engine.getSnapshot().conversation?.turns[1]?.reading).toBe('no-ai');

    // O card que chegou também aparece; "Pular" o deixa para lá.
    expect(current()?.question).toMatchObject({ kind: 'new-card', taskId: 't-102' });
    await engine.skipQuestion();
    expect(current()).toBeUndefined();

    at(14, 10);
    await engine.endConversation();
    await settle();
    const sent = azure.log.filter((line) => line.startsWith('comment'));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatch(/^comment 101 new: .*Parei na validação do valor, falta subir para homologação\./);
    expect(engine.getSnapshot().conversation?.endedAt).toBeDefined();
  });

  it('"nada" no que tem de novo segue para as outras perguntas, sem mudar nada e sem a IA', async () => {
    const { engine, current } = await open(new Date(2026, 10, 25, 17, 30));
    await engine.startConversation();
    expect(current()?.question.kind).toBe('news');
    await engine.answerConversation('Nada, obrigado.', 'voice');
    expect(current()?.question.kind).not.toBe('news');
    expect(engine.getSnapshot().conversation?.changes).toEqual([]);
    expect(engine.getSnapshot().conversation?.turns[0]?.reading).toBe('rules');
    while (current()) await engine.skipQuestion();
    await engine.endConversation();
    // Uma Conversa nova pode começar.
    await engine.startConversation();
    expect(engine.getSnapshot().conversation?.endedAt).toBeUndefined();
  });
});

describe('a Conversa, com a IA lendo as respostas abertas', () => {
  /** O app com o GitHub Copilot conectado e uma IA de mentira; uma reunião hoje chamada "Revisão Acme". */
  async function withAi(answer: (input: ConversationInput) => unknown, extra: { fail?: boolean } = {}) {
    let id = 0;
    const sent: ConversationInput[] = [];
    const state: PersistedState = {
      ...emptyState(),
      tasks: [task('t-101', 101, 'Active', 'in-progress', 'doing'), { ...task('t-7', 7, 'Active', 'in-progress', 'doing'), cardId: undefined, card: undefined, title: 'Relatório interno' }],
      pending: [{ id: 'p1', taskId: 't-101', text: 'Pedir acesso ao banco', source: 'teams', createdAt: '2026-11-25T11:00:00.000Z' }],
      connections: [{ id: 'copilot', connected: true, account: 'ana', method: 'github', detail: 'Plano Business', checkedAt: '2026-11-25T08:00:00.000Z' }],
    };
    const ai = {
      async interpretAnswer(input: ConversationInput) {
        sent.push(input);
        if (extra.fail) throw new ConnectError('offline', 'no network');
        return { answer: JSON.stringify(answer(input)), credits: 0.4, model: 'gpt-5.5-mini' };
      },
    };
    const engine = await createEngine({
      store: createMemoryStore(state),
      now: () => new Date(2026, 10, 25, 14, 0),
      newId: (prefix) => `${prefix}-${++id}`,
      services: { ai: ai as unknown as AiService },
    });
    await engine.focusTask('t-101');
    const settle = async (): Promise<void> => {
      for (let round = 0; round < 30; round++) await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    };
    const current = () => {
      const conversation = engine.getSnapshot().conversation;
      return conversation?.turns.find((turn) => turn.id === conversation.current);
    };
    return { engine, sent, settle, current };
  }

  const item = (fields: Record<string, unknown>) => ({ taskId: null, title: null, acceptance: null, start: null, pendingId: null, text: null, from: null, systemId: null, dueOn: null, priority: null, noteKind: null, ...fields });

  it('aplica o que a IA entendeu, diz isso e conta os créditos dela no mês e na Conversa', async () => {
    const { engine, sent, settle, current } = await withAi(() => ({
      heard: 'Você parou na validação e a Marina pediu um filtro novo.',
      updates: [
        item({ kind: 'stopped', taskId: 't-101', text: 'Parei na validação do valor.' }),
        item({ kind: 'request', text: 'Filtro por data no relatório.', from: 'Marina' }),
        item({ kind: 'due', taskId: 't-101', dueOn: '2026-11-30' }),
        item({ kind: 'invented', taskId: 't-101' }),
      ],
      ask: null,
    }));
    await engine.startConversation();
    await engine.skipQuestion();
    expect(current()?.question).toMatchObject({ kind: 'stopped', taskId: 't-101' });
    await engine.answerConversation('Parei na validação do valor, e a Marina pediu um filtro por data no relatório.', 'voice');
    await settle();

    const conversation = engine.getSnapshot().conversation!;
    expect(conversation.turns[1]).toMatchObject({ reading: 'done', heard: 'Você parou na validação e a Marina pediu um filtro novo.' });
    expect(conversation.changes.map((change) => [change.update.kind, change.state, change.by, change.refused])).toEqual([
      ['stopped', 'applied', 'ai', undefined],
      ['request', 'applied', 'ai', undefined],
      ['due', 'refused', 'ai', 'card-owns-it'],
    ]);
    expect(engine.getSnapshot().inbox[0]).toMatchObject({ text: 'Filtro por data no relatório.', from: 'Marina', source: 'conversation' });
    expect(conversation.credits).toBeCloseTo(0.4);
    expect(engine.getSnapshot().aiUsage.used).toBe(1);
    expect(engine.getSnapshot().aiUsage.automatic).toBeUndefined();
    // O que foi: a pergunta, a resposta, as tarefas abertas por id e título, a tarefa atual primeiro.
    expect(sent[0]).toMatchObject({ question: { kind: 'stopped', taskId: 't-101' }, openTasks: [{ id: 't-101', current: true }, { id: 't-7', current: false }] });
  });

  it('como um Product Owner: cria a tarefa contada no check-in, pergunta o que falta sobre ela e completa; Desfazer tira a tarefa', async () => {
    const { engine, sent, settle, current } = await withAi((input) =>
      input.question.kind === 'news'
        ? {
            heard: 'Você começou o filtro por data que a Marina pediu.',
            updates: [item({ kind: 'task', title: 'Criar filtro por data no relatório', text: 'O relatório interno precisa filtrar por data.', acceptance: [], from: 'Marina', dueOn: '2026-11-27', priority: 1, start: true })],
            ask: 'O que precisa funcionar para o filtro estar pronto?',
          }
        : {
            heard: 'Você disse o que precisa ficar pronto.',
            updates: [item({ kind: 'details', taskId: input.question.taskId, acceptance: ['Filtra por data de início e fim', 'Funciona no PDF'] })],
            ask: null,
          },
    );
    await engine.startConversation();
    await engine.answerConversation('Comecei hoje um filtro por data no relatório, a Marina pediu para sexta, é urgente.', 'voice');
    await settle();

    const created = engine.getSnapshot().tasks.find((each) => each.title === 'Criar filtro por data no relatório')!;
    expect(created).toMatchObject({ requestedBy: 'Marina', dueOn: '2026-11-27', priority: 1, stage: 'doing', origin: { draftBy: 'ai', automatic: false, request: { source: 'conversation' } } });
    expect(engine.getSnapshot().focus?.taskId).toBe(created.id);
    // A Caixa de entrada não fica com nada: virou tarefa direto.
    expect(engine.getSnapshot().inbox).toEqual([]);

    // A pergunta de volta é sobre a tarefa nova; ela vem depois da pergunta que já estava na tela.
    while (current()?.question.kind !== 'follow-up') await engine.skipQuestion();
    expect(current()?.question).toMatchObject({ text: 'O que precisa funcionar para o filtro estar pronto?', taskId: created.id });
    await engine.answerConversation('Filtrar por início e fim, e sair no PDF também.', 'voice');
    await settle();
    expect(engine.getSnapshot().tasks.find((each) => each.id === created.id)?.acceptance).toEqual(['Filtra por data de início e fim', 'Funciona no PDF']);
    expect(sent.at(-1)?.openTasks.find((each) => each.id === created.id)).toMatchObject({ acceptance: [] });

    // Desfazer a tarefa: ela some, e a pessoa volta para a tarefa em que estava.
    const made = engine.getSnapshot().conversation!.changes.find((change) => change.update.kind === 'task')!;
    const details = engine.getSnapshot().conversation!.changes.find((change) => change.update.kind === 'details')!;
    await engine.undoConversationChange(details.id);
    expect(engine.getSnapshot().tasks.find((each) => each.id === created.id)?.acceptance).toEqual([]);
    await engine.undoConversationChange(made.id);
    expect(engine.getSnapshot().tasks.some((each) => each.id === created.id)).toBe(false);
    expect(engine.getSnapshot().focus?.taskId).toBe('t-101');
  });

  it('quando a IA não consegue responder, as regras guardam onde a pessoa parou', async () => {
    const { engine, settle } = await withAi(() => ({}), { fail: true });
    await engine.startConversation();
    await engine.skipQuestion();
    await engine.answerConversation('Parei no rodapé do PDF.', 'typed');
    await settle();
    const conversation = engine.getSnapshot().conversation!;
    expect(conversation.turns[1]?.reading).toBe('failed');
    expect(engine.getSnapshot().tasks.find((each) => each.id === 't-101')?.stoppedAt).toMatchObject({ note: 'Parei no rodapé do PDF.', cardHeld: true });
  });

  it('a pergunta de volta da IA é feita em seguida; um "não" sozinho nunca vai para a IA', async () => {
    const { engine, sent, settle, current } = await withAi(() => ({ heard: 'Não ficou claro.', updates: [], ask: 'De qual tarefa você fala?' }));
    await engine.startConversation();
    await engine.skipQuestion();
    await engine.answerConversation('Terminei aquela parte.', 'voice');
    await settle();
    // A próxima pergunta já estava na tela enquanto a IA lia: a pergunta de volta vem logo depois dela.
    expect(current()?.question.kind).toBe('pending');
    await engine.answerConversation('Não.', 'voice');
    await settle();
    expect(current()?.question).toMatchObject({ kind: 'follow-up', text: 'De qual tarefa você fala?' });
    expect(sent).toHaveLength(1);
  });
});
