import { describe, expect, it } from 'vitest';
import type { Task } from '@shared/domain/model';
import type { CardState } from '@shared/domain/tasks/cards';
import {
  goalSaid,
  mergeChanges,
  parentChoices,
  plainAnswer,
  readReorgAnswer,
  readReorgOverview,
  reorgCards,
  reorgCounts,
  reorgQuestions,
  signalsOf,
  forget,
  held,
  noteOf,
  readReorgMemory,
  remember,
  saysNotMine,
  stateTo,
  thin,
} from '@shared/domain/tasks/reorganize';
import type { ReorgCard, ReorgChange, ReorgQuestion } from '@shared/domain/tasks/reorganize';
import { readChatRequests } from '@shared/domain/chat/requests';
import { createSampleApi } from '@shared/adapters/sample/api';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { withSampleMessyBoard } from '@shared/adapters/sample/messy-board';
import { reorgWords } from '@shared/presentation/textos-reorganizar';
import { assistPrompt, assistSchema } from '../../src/main/adapters/ai/prompts';

const NOW = new Date('2026-12-16T13:00:00Z');
const STATES: CardState[] = [
  { name: 'New', category: 'proposed' },
  { name: 'Active', category: 'in-progress' },
  { name: 'Resolved', category: 'resolved' },
  { name: 'Closed', category: 'completed' },
  { name: 'Removed', category: 'removed' },
];
const movesFrom = (from: string): CardState[] => STATES.filter((state) => state.name !== from);

function card(overrides: Partial<ReorgCard> = {}): ReorgCard {
  return {
    taskId: 't-1',
    cardId: 101,
    title: 'Limite por horário',
    type: 'User Story',
    state: 'Active',
    category: 'in-progress',
    systemId: 'portal',
    summary: 'Limitar o valor do PIX à noite, como o Banco Central pede, com aviso claro para quem paga.',
    acceptance: ['Bloqueia acima do limite'],
    path: [{ id: 10, type: 'Feature', title: 'Limites do PIX', url: '' }],
    idleDays: 1,
    live: false,
    started: true,
    overdue: false,
    ...overrides,
  };
}

describe('o que está desatualizado', () => {
  it('em produção e aberto, tudo dentro fechou, começou sem mover, parado, solto e pouca descrição', () => {
    expect(signalsOf(card({ live: true }), false)).toEqual(['live-open']);
    expect(signalsOf(card({ type: 'Feature', openChildren: 0 }), true)).toContain('children-done');
    // Sem filhos de verdade, "tudo dentro fechou" não vale.
    expect(signalsOf(card({ type: 'Feature', openChildren: 0 }), false)).not.toContain('children-done');
    expect(signalsOf(card({ state: 'New', category: 'proposed' }), false)).toEqual(['started-not-moved']);
    expect(signalsOf(card({ idleDays: 20 }), false)).toEqual(['idle']);
    expect(signalsOf(card({ path: [] }), false)).toEqual(['loose']);
    // Um Épico no alto da árvore sem pai é normal.
    expect(signalsOf(card({ type: 'Epic', path: [] }), false)).not.toContain('loose');
    expect(signalsOf(card({ summary: 'Curto.' }), false)).toEqual(['thin']);
  });

  it('pouca descrição: quase nada escrito, ou uma história sem critério; uma Feature sem critério não conta', () => {
    expect(thin({ summary: 'x'.repeat(80), acceptance: [], type: 'User Story' })).toBe(true);
    expect(thin({ summary: 'x'.repeat(80), acceptance: [], type: 'Feature' })).toBe(false);
    expect(thin({ summary: 'x'.repeat(80), acceptance: ['a'], type: 'Bug' })).toBe(false);
  });

  it('os cards são só os da pessoa, abertos, com card; os de cima são contexto', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const cards = reorgCards(snapshot.tasks, NOW);
    const mine = new Set(snapshot.tasks.filter((task) => task.cardId !== undefined).map((task) => task.cardId));
    for (const each of cards) expect(mine.has(each.cardId)).toBe(true);
    // O card já resolvido (5098) e as tarefas concluídas ficam de fora.
    expect(cards.map((each) => each.cardId)).not.toContain(5098);
    expect(cards.map((each) => each.cardId)).not.toContain(4412);
    expect(reorgCards(snapshot.tasks, NOW, 'approver').every((each) => each.systemId === 'approver')).toBe(true);
  });
});

describe('as perguntas do PO', () => {
  it('cada pergunta traz o estado que o processo deixa, e a mais importante vem primeiro', () => {
    const cards = [card({ cardId: 1, idleDays: 30 }), card({ cardId: 2, live: true }), card({ cardId: 3, state: 'New', category: 'proposed' })];
    const moves = new Map(cards.map((each) => [each.cardId, movesFrom(each.state)]));
    const questions = reorgQuestions(cards, moves, reorgWords);
    expect(questions.map((each) => [each.signal, each.cardId])).toEqual([
      ['live-open', 2],
      ['started-not-moved', 3],
      ['idle', 1],
    ]);
    expect(questions[0]!.options[0]!.changes).toEqual([expect.objectContaining({ kind: 'state', cardId: 2, from: 'Active', to: 'Resolved' })]);
    expect(questions[1]!.options[0]!.changes[0]).toMatchObject({ kind: 'state', to: 'Active' });
    expect(questions[2]!.options.map((each) => each.label)).toEqual(['Concluir (vai para “Resolved”)', 'Voltar para a fila (“New”)', 'Ainda estou fazendo', 'Não sou responsável']);
    expect(questions[0]!.ask).toContain('já está em produção');
  });

  it('sem os estados lidos do Azure, não pergunta de estado (nada é inventado)', () => {
    expect(reorgQuestions([card({ live: true })], new Map(), reorgWords)).toEqual([]);
  });

  it('o solto ganha os pais por perto (o sugerido pela IA primeiro); a descrição só vem quando a IA escreveu', () => {
    const loose = card({ cardId: 7, path: [], summary: 'Curto.' });
    const others = [card({ cardId: 8, path: [{ id: 20, type: 'Epic', title: 'Aprovações', url: '' }, { id: 21, type: 'Feature', title: 'Fluxo', url: '' }] })];
    expect(parentChoices(loose, [loose, ...others]).map((each) => each.id)).toEqual([21, 20]);
    const hinted = reorgQuestions([loose, ...others], new Map(), reorgWords, { parents: new Map([[7, 20]]) });
    expect(hinted.find((each) => each.signal === 'loose')!.options[0]!.label).toBe('Dentro de #20 Aprovações');
    expect(hinted.some((each) => each.signal === 'thin')).toBe(false);
    const detailed = reorgQuestions([loose, ...others], new Map(), reorgWords, { details: new Map([[7, { summary: 'Novo texto', acceptance: ['a'] }]]) });
    expect(detailed.find((each) => each.signal === 'thin')!.options[0]!.changes[0]).toMatchObject({ kind: 'detail', cardId: 7, summary: 'Novo texto' });
  });

  it('dois cards de RTB do mesmo assunto: pergunta no mais novo se fecha um e segue no outro', () => {
    const rtb = [{ id: 30, type: 'Epic', title: 'RTB Pagamentos', url: '' }];
    const older = card({ cardId: 40, title: 'Corrigir extrato do boleto', path: rtb });
    const newer = card({ cardId: 41, title: 'Extrato do boleto com valor errado', path: rtb });
    const other = card({ cardId: 42, title: 'Corrigir limite do Pix', path: rtb });
    const moves = new Map([40, 41, 42, 50, 51].map((id) => [id, movesFrom('Active')]));
    const questions = reorgQuestions([older, newer, other], moves, reorgWords).filter((each) => each.signal === 'rtb-twin');
    expect(questions.map((each) => each.cardId)).toEqual([41]);
    const [question] = questions;
    expect(question!.ask).toContain('#40');
    expect(question!.options.map((each) => each.label)).toEqual(['Fechar este e seguir no #40', 'Fechar o #40 e seguir neste', 'São coisas diferentes', 'Não sou responsável']);
    expect(question!.options[0]!.changes).toEqual([
      expect.objectContaining({ kind: 'state', cardId: 41, to: 'Removed' }),
      expect.objectContaining({ kind: 'comment', cardId: 41, text: expect.stringContaining('#40') }),
    ]);
    expect(question!.options[1]!.changes[0]).toMatchObject({ kind: 'state', cardId: 40, to: 'Removed' });
    // Quem não é de RTB não entra.
    const plain = reorgQuestions([card({ cardId: 50, title: 'Extrato do boleto' }), card({ cardId: 51, title: 'Extrato do boleto novo' })], moves, reorgWords);
    expect(plain.some((each) => each.signal === 'rtb-twin')).toBe(false);
  });

  it('os números do panorama', () => {
    expect(reorgCounts([card({ live: true }), card({ idleDays: 30 }), card({ path: [], state: 'New', category: 'proposed' })])).toMatchObject({ cards: 3, doing: 2, todo: 1, idle: 1, live: 1, loose: 1 });
  });
});

describe('as respostas', () => {
  const question: ReorgQuestion = {
    id: 'idle:1',
    signal: 'idle',
    cardId: 1,
    taskId: 't-1',
    title: 'Segunda via',
    type: 'User Story',
    state: 'Active',
    ask: 'Como ele está?',
    why: 'Parado há 20 dias.',
    options: [],
  };

  it('pelas regras: terminei, nem comecei, cancelado, deixa; o resto que ela contou vira comentário', () => {
    expect(goalSaid('Já terminei, tá em produção')).toBe('done');
    expect(goalSaid('ainda não comecei')).toBe('back');
    expect(goalSaid('foi cancelado pelo cliente')).toBe('removed');
    expect(goalSaid('pode deixar assim mesmo')).toBe('keep');
    const changes = plainAnswer(question, 'terminei, só falta avisar o financeiro', movesFrom('Active'), question.why);
    expect(changes.map((each) => each.kind)).toEqual(['state', 'comment']);
    expect(changes[0]).toMatchObject({ to: 'Resolved' });
    expect(plainAnswer(question, 'pode deixar', movesFrom('Active'), question.why)).toEqual([]);
  });

  it('da IA: só o card da pergunta, só estados possíveis', () => {
    const read = readReorgAnswer({ reply: 'Fechado.', state: 'removed', comment: 'Cliente desistiu.', summary: null, acceptance: [] }, question, movesFrom('Active'), question.why);
    expect(read?.changes.map((each) => [each.kind, 'cardId' in each ? each.cardId : 0])).toEqual([
      ['state', 1],
      ['comment', 1],
    ]);
    expect(read?.changes[0]).toMatchObject({ to: 'Removed' });
    // Sem o estado "removido" no processo, não há mudança de estado.
    expect(readReorgAnswer({ reply: 'Ok', state: 'removed', comment: null }, question, STATES.slice(0, 3), question.why)?.changes).toEqual([]);
    expect(readReorgAnswer('lixo', question, [], '')).toBeNull();
  });

  it('o panorama da IA: descrição só em card da pessoa, pai só entre os possíveis', () => {
    const cards = [card({ cardId: 7, path: [] }), card({ cardId: 8 })];
    const read = readReorgOverview(
      {
        summary: 'Panorama.',
        details: [
          { cardId: 7, summary: 'Texto', acceptance: ['a'] },
          { cardId: 999, summary: 'De outra pessoa', acceptance: [] },
        ],
        parents: [
          { cardId: 7, parentId: 10 },
          { cardId: 7, parentId: 12345 },
        ],
      },
      cards,
    );
    expect([...read!.details.keys()]).toEqual([7]);
    expect(read!.parents.get(7)).toBe(10);
  });

  it('a mesma mudança não repete, e para o mesmo card fica o último estado', () => {
    const a: ReorgChange = { id: 'state:1:Resolved', kind: 'state', cardId: 1, title: 'x', from: 'Active', to: 'Resolved', why: '' };
    const b: ReorgChange = { id: 'state:1:New', kind: 'state', cardId: 1, title: 'x', from: 'Active', to: 'New', why: '' };
    expect(mergeChanges([a, a, b])).toEqual([b]);
    expect(stateTo(STATES, 'done')).toBe('Resolved');
    expect(stateTo(STATES.filter((each) => each.category !== 'resolved'), 'done')).toBe('Closed');
  });
});

describe('os pedidos guardados', () => {
  it('estado, pai, descrição e card novo voltam ao ler; um pai igual ao card não', () => {
    const read = readChatRequests([
      { id: '1', at: 'x', kind: 'card-state', cardId: 4540, title: 'Bug', from: 'Active', to: 'Resolved', origin: 'reorganize' },
      { id: '2', at: 'x', kind: 'card-parent', cardId: 5133, title: 'Filtro', parentId: 3410, parentTitle: 'Fluxo' },
      { id: '3', at: 'x', kind: 'card-detail', cardId: 5133, title: 'Filtro', summary: 'Texto', acceptance: ['a', ''] },
      { id: '4', at: 'x', kind: 'card-new', title: 'Relatório', type: 'User Story', summary: '', acceptance: [], parentId: 3260 },
      { id: '5', at: 'x', kind: 'card-parent', cardId: 1, title: 'x', parentId: 1, parentTitle: 'x' },
    ]);
    expect(read.map((each) => each.kind)).toEqual(['card-state', 'card-parent', 'card-detail', 'card-new']);
    expect(read[0]!.origin).toBe('reorganize');
    expect(read[2]).toMatchObject({ acceptance: ['a'] });
  });
});

describe('no exemplo (Azure e IA de mentira)', () => {
  it('o board desatualizado: panorama, perguntas, resposta escrita, e aplicar muda o Azure', async () => {
    const api = createSampleApi({ now: () => NOW, agentDelayMs: 0, stageDelayMs: 0, scenario: 'board' });
    const session = await api.reorganizeStart({});
    expect(session.by).toBe('ai');
    expect(session.counts).toMatchObject({ live: 1, idle: 1, loose: 1 });
    expect(session.questions.map((each) => [each.signal, each.cardId])).toEqual([
      ['live-open', 4540],
      ['started-not-moved', 4533],
      ['idle', 4498],
      ['loose', 5133],
      ['thin', 5133],
    ]);
    const answer = await api.reorganizeAnswer({ question: session.questions[0]!, said: 'já terminei, só falta avisar o financeiro' });
    expect(answer.changes.map((each) => each.kind)).toEqual(['state', 'comment']);

    const changes = [...session.questions.flatMap((each) => each.options[0]!.changes), ...answer.changes];
    const result = await api.reorganizeSubmit({ changes, apply: true });
    expect(result.results.every((each) => each.status === 'done')).toBe(true);
    const after = await api.getSnapshot();
    const task = (id: number): Task => after.tasks.find((each) => each.cardId === id)!;
    expect(task(4540).stage).toBe('done');
    expect(task(4533).card?.state).toBe('Active');
    expect(task(5133).summary).toContain('Filtro por centro de custo.');
    expect(after.chatRequests?.filter((each) => each.origin === 'reorganize').every((each) => each.status === 'done')).toBe(true);
  });

  it('"Deixar para depois": tudo fica esperando, num lote só, e nada muda no Azure', async () => {
    const api = createSampleApi({ now: () => NOW, agentDelayMs: 0, stageDelayMs: 0, scenario: 'board' });
    const session = await api.reorganizeStart({});
    const result = await api.reorganizeSubmit({ changes: session.questions[0]!.options[0]!.changes, apply: false });
    expect(result.results).toEqual([expect.objectContaining({ status: 'waiting' })]);
    const after = await api.getSnapshot();
    const waiting = after.chatRequests?.filter((each) => each.status === 'waiting' && each.origin === 'reorganize') ?? [];
    expect(waiting).toHaveLength(1);
    expect(waiting[0]!.batch?.id).toBe(result.batchId);
    expect(after.tasks.find((each) => each.cardId === 4540)!.stage).not.toBe('done');
  });

  it('o exemplo "board": um bug em produção, um parado, um começado sem mover e um solto', () => {
    const cards = reorgCards(withSampleMessyBoard(buildSampleSnapshot(NOW), NOW).tasks, NOW);
    const of = (id: number): ReorgCard => cards.find((each) => each.cardId === id)!;
    expect(of(4540).live).toBe(true);
    expect(of(4498).idleDays).toBeGreaterThanOrEqual(14);
    expect(of(4533).started).toBe(true);
    expect(of(5133).path).toEqual([]);
  });
});

describe('o que vai para a IA', () => {
  it('o prompt manda só mudar os cards da lista; a trilha de cima é contexto', () => {
    const input = {
      kind: 'reorganize' as const,
      today: '2026-12-16',
      cards: [{ id: 1, type: 'User Story', state: 'Active', title: 'A', summary: 'B', acceptance: [], path: ['Initiative 9 Pagamentos'], idleDays: 3, live: false, thin: true }],
      model: 'm',
    };
    const prompt = assistPrompt(input);
    expect(prompt).toContain('nunca proponha mudar esses cards');
    expect(prompt).toContain('<acima>Initiative 9 Pagamentos</acima>');
    expect(assistSchema(input)).toMatchObject({ required: ['summary', 'details', 'parents'] });
    expect(assistSchema({ kind: 'reorganize-answer', question: 'q', card: { id: 1, type: 'Bug', state: 'Active', title: 't', summary: '' }, moves: [], said: 's', model: 'm' })).toMatchObject({
      required: ['reply', 'state', 'comment', 'summary', 'acceptance', 'notMine', 'memory'],
    });
  });
});

describe('a memória do que a pessoa respondeu', () => {
  const at = '2026-12-16T12:00:00.000Z';

  it('lê só o que entende, e a lembrança nova fica por cima da antiga do mesmo card', () => {
    expect(readReorgMemory([{ cardId: 1, title: 'A', kind: 'not-mine', at }, { cardId: 'x', kind: 'note', at }, { cardId: 2, kind: 'outro', at }, null])).toEqual([
      { cardId: 1, title: 'A', kind: 'not-mine', at },
    ]);
    let memory = remember([], [{ cardId: 1, title: 'A', kind: 'note', text: 'esperando a infra' }], at);
    memory = remember(memory, [{ cardId: 1, title: 'A', kind: 'note', text: 'a infra liberou' }], at);
    expect(memory).toHaveLength(1);
    expect(noteOf(memory, 1)?.text).toBe('a infra liberou');
    memory = remember(memory, [{ cardId: 1, title: 'A', kind: 'not-mine' }], at);
    expect(memory.map((each) => each.kind)).toEqual(['not-mine', 'note']);
    expect(forget(memory, 1, 'not-mine').map((each) => each.kind)).toEqual(['note']);
    expect(forget(memory, 1)).toEqual([]);
  });

  it('reconhece o "não sou responsável" e o "é de outro sistema" pelas regras', () => {
    expect(saysNotMine('Não sou responsável por esse')).toBe(true);
    expect(saysNotMine('esse é de outro sistema, do time de cobrança')).toBe(true);
    expect(saysNotMine('não é meu')).toBe(true);
    expect(saysNotMine('já terminei')).toBe(false);
  });

  it('o card que não é dela some das perguntas; o "deixar como está" segura a pergunta por um tempo, ou até o card mudar', () => {
    const one = card({ cardId: 101, live: true });
    const moves = new Map([[101, movesFrom('Active')]]);
    const base = reorgQuestions([one], moves, reorgWords);
    expect(base.map((each) => each.signal)).toEqual(['live-open']);
    expect(base[0]!.options.map((each) => each.id)).toEqual(['done', 'keep', 'not-mine']);
    expect(base[0]!.options.find((each) => each.id === 'keep')!.remember).toMatchObject({ kind: 'keep', signal: 'live-open', state: 'Active' });

    const notMineNow = remember([], [{ cardId: 101, title: 'A', kind: 'not-mine' }], at);
    expect(reorgQuestions([one], moves, reorgWords, {}, undefined, notMineNow, NOW)).toEqual([]);

    const kept = remember([], [{ cardId: 101, title: 'A', kind: 'keep', signal: 'live-open', state: 'Active' }], at);
    expect(held(kept, one, 'live-open', NOW)).toBe(true);
    expect(reorgQuestions([one], moves, reorgWords, {}, undefined, kept, NOW)).toEqual([]);
    expect(held(kept, { ...one, state: 'Resolved' }, 'live-open', NOW)).toBe(false);
    expect(held(kept, one, 'live-open', new Date('2027-01-10T00:00:00Z'))).toBe(false);

    const noted = remember([], [{ cardId: 101, title: 'A', kind: 'note', text: 'esperando o financeiro' }], at);
    expect(reorgQuestions([one], moves, reorgWords, {}, undefined, noted, NOW)[0]!.before).toBe('esperando o financeiro');
  });

  it('a IA diz que não é dele: nada muda no card e fica lembrado', () => {
    const question = reorgQuestions([card({ live: true })], new Map([[101, movesFrom('Active')]]), reorgWords)[0]!;
    const answer = readReorgAnswer({ reply: 'Entendi.', state: 'done', comment: 'x', summary: null, acceptance: [], notMine: true, memory: 'é do time de cobrança' }, question, movesFrom('Active'), question.why);
    expect(answer).toMatchObject({ changes: [], remembered: { cardId: 101, kind: 'not-mine', text: 'é do time de cobrança' } });
  });

  it('no exemplo: "não sou responsável" fica guardado e o card não volta na próxima conversa; esquecer traz de volta', async () => {
    const api = createSampleApi({ now: () => NOW, agentDelayMs: 0, stageDelayMs: 0, scenario: 'board' });
    const first = await api.reorganizeStart({});
    const idle = first.questions.find((each) => each.cardId === 4498)!;
    const answer = await api.reorganizeAnswer({ question: idle, said: 'Não sou responsável por esse, é de outro sistema' });
    expect(answer.changes).toEqual([]);
    expect(answer.remembered).toMatchObject({ cardId: 4498, kind: 'not-mine' });
    expect((await api.getSnapshot()).settings.reorgMemory).toEqual([expect.objectContaining({ cardId: 4498, kind: 'not-mine' })]);

    const second = await api.reorganizeStart({});
    expect(second.questions.some((each) => each.cardId === 4498)).toBe(false);
    expect(second.skipped).toBe(1);
    expect(second.memory).toHaveLength(1);

    // O botão "Deixar como está" também fica guardado, e esquecer devolve tudo.
    const keep = second.questions[0]!.options.find((each) => each.id === 'keep')!;
    await api.reorganizeRemember({ add: [keep.remember!] });
    const third = await api.reorganizeStart({});
    expect(third.questions.some((each) => each.id === second.questions[0]!.id)).toBe(false);
    expect(await api.reorganizeRemember({ forget: [{ cardId: 4498 }, { cardId: second.questions[0]!.cardId }] })).toEqual([]);
    expect((await api.reorganizeStart({})).questions.map((each) => each.id)).toEqual(first.questions.map((each) => each.id));
  });

  it('o recado de antes vai para a IA, e a resposta pede o "não é meu" e o que lembrar', () => {
    const input = {
      kind: 'reorganize' as const,
      today: '2026-12-16',
      cards: [{ id: 1, type: 'User Story', state: 'Active', title: 'A', summary: 'B', acceptance: [], path: [], idleDays: 3, live: false, thin: false, note: 'esperando a infra' }],
      model: 'm',
    };
    expect(assistPrompt(input)).toContain('<lembrado>esperando a infra</lembrado>');
    const answer = assistPrompt({ kind: 'reorganize-answer', question: 'q', card: { id: 1, type: 'Bug', state: 'Active', title: 't', summary: '' }, note: 'é da cobrança', moves: [], said: 's', model: 'm' });
    expect(answer).toContain('"notMine"');
    expect(answer).toContain('<lembrado>é da cobrança</lembrado>');
  });
});

describe('o board inteiro de uma vez', () => {
  it('pergunta de todos os cards que precisam, e não só dos primeiros', () => {
    const many = Array.from({ length: 40 }, (_, index) => card({ cardId: 1000 + index, taskId: `t-${index}`, live: true }));
    const moves = new Map(many.map((each) => [each.cardId, movesFrom('Active')] as const));
    expect(reorgQuestions(many, moves, reorgWords)).toHaveLength(40);
  });
});
