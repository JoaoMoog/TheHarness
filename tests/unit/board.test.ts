import { describe, expect, it } from 'vitest';
import type { Task } from '@shared/domain/model';
import { createEngine } from '@shared/application/engine';
import { createMemoryStore } from '@shared/application/memory-store';
import { emptyState } from '@shared/application/persisted';
import type { PersistedState } from '@shared/application/persisted';
import { CardChangedError, CardRefusedError, ConnectError } from '@shared/application/ports';
import type { AzureService, CardComment, CardFieldChange, CardNow, CardState } from '@shared/application/ports';
import { isNoteOf } from '@shared/domain/tasks/cards';

const ORG = 'https://dev.azure.com/empresa';
const URL_OF = (id: number): string => `${ORG}/Pagamentos/_workitems/edit/${id}`;
const STATES: Record<string, CardState[]> = {
  Bug: [
    { name: 'New', category: 'proposed' },
    { name: 'Active', category: 'in-progress' },
    { name: 'Closed', category: 'completed' },
  ],
  'User Story': [
    { name: 'New', category: 'proposed' },
    { name: 'Active', category: 'in-progress' },
    { name: 'Em QA', category: 'in-progress' },
    { name: 'Resolved', category: 'resolved' },
    { name: 'Closed', category: 'completed' },
  ],
};

function task(id: string, cardId: number, type: string, state: string, category: Task['card'] extends infer C ? (C extends { category: infer K } ? K : never) : never, stage: Task['stage']): Task {
  return {
    id,
    cardId,
    title: `Card ${cardId}`,
    summary: '',
    acceptance: [],
    priority: 2,
    stage,
    lastActivityAt: '2026-11-25T08:00:00.000Z',
    repositories: [],
    review: { status: 'none' },
    promotions: { dev: { status: 'not-started' }, hml: { status: 'not-started' }, prod: { status: 'not-started' } },
    clientValidation: 'not-sent',
    documents: [],
    history: [],
    card: { url: URL_OF(cardId), state, category, type, rev: 1 },
  };
}

/** O Azure como o teste o encena: dois cards, um log das chamadas e o que dá errado de propósito. */
function scriptedAzure() {
  const cards = new Map<number, CardNow & { type: string }>([
    [102, { rev: 1, state: 'New', category: 'proposed', type: 'Bug' }],
    [101, { rev: 1, state: 'Active', category: 'in-progress', type: 'User Story' }],
  ]);
  const comments = new Map<number, CardComment[]>();
  const log: string[] = [];
  const fail: { change?: Error[]; comment?: Error[] } = {};
  let commentId = 700;
  const azure: Partial<AzureService> = {
    async statesOf(_org, _project, type) {
      return STATES[type] ?? [];
    },
    async cardNow(_org, id) {
      log.push(`read ${id}`);
      const { type: _type, ...now } = cards.get(id)!;
      return now;
    },
    async changeCard(_org, id, changes: CardFieldChange[], rev) {
      log.push(`change ${id}@${rev} ${changes.map((change) => `${change.path.split('.').at(-1)}=${change.value}`).join(' ')}`);
      const planned = fail.change?.shift();
      if (planned) throw planned;
      const card = cards.get(id)!;
      if (card.rev !== rev) throw new CardChangedError();
      for (const change of changes) {
        if (change.path === '/fields/System.State') {
          card.state = String(change.value);
          card.category = STATES[card.type]!.find((state) => state.name === change.value)!.category;
        }
      }
      card.rev += 1;
      const { type: _type, ...now } = card;
      return now;
    },
    async comments(_org, _project, id) {
      return [...(comments.get(id) ?? [])].reverse();
    },
    async saveComment(_org, _project, id, text, existing) {
      log.push(`comment ${id}${existing ? ` #${existing}` : ' new'}`);
      const planned = fail.comment?.shift();
      if (planned) throw planned;
      const list = comments.get(id) ?? [];
      const number = existing ?? ++commentId;
      comments.set(id, [...list.filter((comment) => comment.id !== number), { id: number, text }]);
      return number;
    },
  };
  return { azure, cards, comments, log, fail };
}

/** O app com o Azure conectado, um bug ainda novo (102) e uma história em andamento (101). */
async function open(azure: Partial<AzureService>, extra: { settings?: Partial<PersistedState['settings']>; tasks?: Task[] } = {}) {
  let clock = new Date(2026, 10, 25, 9, 0);
  const state: PersistedState = {
    ...emptyState(),
    tasks: extra.tasks ?? [task('t-102', 102, 'Bug', 'New', 'proposed', 'todo'), task('t-101', 101, 'User Story', 'Active', 'in-progress', 'doing')],
    variables: { AZURE_DEVOPS_ORG: { value: ORG, source: 'connect' } },
    connections: [{ id: 'azure', connected: true, account: 'voce@empresa.com.br', method: 'pat', checkedAt: '2026-11-25T08:00:00.000Z' }],
  };
  // O card anda sozinho só com os cards liberados (0.44.0): estes testes são do envio, então começam liberados.
  state.settings = { ...state.settings, alone: ['cards'], ...extra.settings };
  const store = createMemoryStore(state);
  const engine = await createEngine({
    store,
    now: () => clock,
    newId: (prefix) => `${prefix}-1`,
    services: { azure: azure as AzureService },
  });
  const taskOf = (id: string): Task => engine.getSnapshot().tasks.find((each) => each.id === id)!;
  /** Deixa terminar o envio que uma chamada começou. */
  const settle = async (): Promise<void> => {
    for (let round = 0; round < 20; round++) await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return { engine, store, taskOf, settle, at: (hour: number, minute = 0) => (clock = new Date(2026, 10, 25, hour, minute)) };
}

describe('o card anda sozinho com a subida', () => {
  it('juntado em dev, vai para a coluna de homologação do tipo dele; um tipo sem essa coluna fica onde está', async () => {
    const azure = scriptedAzure();
    const marked = (each: Task): Task => ({ ...each, board: { move: { why: 'homologation', from: each.card!.state, at: '2026-11-25T08:30:00.000Z' } } });
    const { taskOf, settle } = await open(azure.azure, {
      tasks: [marked(task('t-101', 101, 'User Story', 'Active', 'in-progress', 'doing')), marked(task('t-102', 102, 'Bug', 'New', 'proposed', 'doing'))],
    });
    await settle();
    await settle();
    expect(azure.log).toContain('change 101@1 State=Em QA');
    expect(taskOf('t-101').card?.state).toBe('Em QA');
    expect(taskOf('t-101').history[0]?.text).toBe('O card 101 foi para Em QA.');
    expect(azure.log.filter((line) => line.startsWith('change 102'))).toEqual([]);
    expect(taskOf('t-102').board?.move).toBeUndefined();
  });
});

describe('o card acompanha a pessoa: começar', () => {
  it('leva um card novo ao primeiro estado "in progress", só se ele ainda estiver como foi lido, e "Desfazer" o traz de volta', async () => {
    const azure = scriptedAzure();
    const { engine, taskOf, settle } = await open(azure.azure);
    await engine.focusTask('t-102', 'branch');
    await settle();
    expect(azure.log).toContain('change 102@1 State=Active');
    expect(taskOf('t-102').card).toMatchObject({ state: 'Active', category: 'in-progress', rev: 2 });
    expect(taskOf('t-102').board?.move).toBeUndefined();
    expect(taskOf('t-102').board?.moved).toMatchObject({ from: 'New', to: 'Active' });
    expect(taskOf('t-102').history[0]?.text).toBe('O card 102 foi para Active.');

    await engine.undoCardMove('t-102');
    await settle();
    expect(azure.log).toContain('change 102@2 State=New');
    expect(taskOf('t-102').card?.state).toBe('New');
    expect(taskOf('t-102').board?.moved).toBeUndefined();
    // "Esta não": a tarefa deixa de ser a tarefa atual.
    expect(engine.getSnapshot().focus).toBeUndefined();
  });

  it('não mexe num card que já está em andamento', async () => {
    const azure = scriptedAzure();
    const { engine, settle } = await open(azure.azure);
    await engine.focusTask('t-101');
    await settle();
    expect(azure.log.filter((line) => line.startsWith('change'))).toEqual([]);
  });

  it('lê o card de novo quando ele mudou nesse meio-tempo, e não envia nada quando alguém já o moveu', async () => {
    const azure = scriptedAzure();
    azure.cards.get(102)!.rev = 5;
    const { engine, taskOf, settle } = await open(azure.azure);
    await engine.focusTask('t-102');
    await settle();
    expect(azure.log.filter((line) => line.startsWith('change'))).toEqual(['change 102@1 State=Active', 'change 102@5 State=Active']);
    expect(taskOf('t-102').card?.rev).toBe(6);

    const moved = scriptedAzure();
    Object.assign(moved.cards.get(102)!, { rev: 3, state: 'Active', category: 'in-progress' });
    const second = await open(moved.azure);
    await second.engine.focusTask('t-102');
    await second.settle();
    expect(moved.log.filter((line) => line.startsWith('change'))).toEqual(['change 102@1 State=Active']);
    expect(second.taskOf('t-102').board?.move).toBeUndefined();
    expect(second.taskOf('t-102').card).toMatchObject({ state: 'Active', rev: 3 });
  });

  it('guarda na tarefa o "não" do Azure, com as palavras dele, e não pede de novo tão cedo', async () => {
    const azure = scriptedAzure();
    azure.fail.change = [new CardRefusedError('TF401320: Rule Error for field Remaining Work. Error code: Required.')];
    const { engine, taskOf, settle } = await open(azure.azure);
    await engine.focusTask('t-102');
    await settle();
    expect(taskOf('t-102').board?.problem).toMatchObject({ what: 'move', said: 'TF401320: Rule Error for field Remaining Work. Error code: Required.' });
    expect(taskOf('t-102').board?.move).toBeUndefined();
  });

  it('guarda o que não pôde sair (sem rede) e envia na próxima leitura', async () => {
    const azure = scriptedAzure();
    azure.fail.change = [new ConnectError('offline')];
    const { engine, taskOf, settle } = await open(azure.azure, { tasks: [task('t-102', 102, 'Bug', 'New', 'proposed', 'todo')] });
    await engine.focusTask('t-102');
    await settle();
    expect(taskOf('t-102').board?.move).toMatchObject({ why: 'start', from: 'New' });
    await engine.refreshCards().catch(() => undefined);
    await settle();
    expect(taskOf('t-102').card?.state).toBe('Active');
  });
});

describe('o card acompanha a pessoa: sem horas', () => {
  it('nunca escreve as horas do card: o app não cronometra nada', async () => {
    const azure = scriptedAzure();
    const { engine, settle, at } = await open(azure.azure);
    await engine.focusTask('t-102');
    await settle();
    at(11, 0);
    await engine.saveStoppedNote('t-102', 'Parei no teste.');
    await engine.focusTask('t-101');
    await settle();
    expect(azure.log.some((line) => /CompletedWork|RemainingWork/.test(line))).toBe(false);
  });
});

describe('o card acompanha a pessoa: "onde parei"', () => {
  it('é um comentário por dia: criado uma vez, depois alterado', async () => {
    const azure = scriptedAzure();
    const { engine, taskOf, settle, at } = await open(azure.azure);
    await engine.saveStoppedNote('t-101', 'Falta o teste da noite.');
    await settle();
    at(15, 10);
    await engine.saveStoppedNote('t-101', 'Teste feito; falta subir.');
    await settle();
    expect(azure.log.filter((line) => line.startsWith('comment'))).toEqual(['comment 101 new', 'comment 101 #701']);
    const [comment] = azure.comments.get(101)!;
    expect(isNoteOf('2026-11-25', comment!.text)).toBe(true);
    // Os comentários do mesmo dia assinados com os nomes antigos também são do app.
    expect(isNoteOf('2026-11-25', '<p><b>Onde parei, 25/11</b> <i>(anotado no mharness)</i></p>')).toBe(true);
    expect(isNoteOf('2026-11-25', '<p><b>Onde parei, 25/11</b> <i>(anotado no Harness)</i></p>')).toBe(true);
    expect(isNoteOf('2026-11-25', '<p><b>Onde parei, 25/11</b> <i>(anotado por alguém)</i></p>')).toBe(false);
    expect(comment!.text).toContain('Falta o teste da noite.');
    expect(comment!.text).toContain('Teste feito; falta subir.');
    expect(taskOf('t-101').board?.notes).toEqual([expect.objectContaining({ id: 701, sent: 2 })]);
  });

  it('encontra o próprio comentário depois de uma interrupção, em vez de escrever outro', async () => {
    const azure = scriptedAzure();
    azure.comments.set(101, [{ id: 650, text: '<p><b>Onde parei, 25/11</b> <i>(anotado no Harness)</i></p><ul><li>10:00 — Começo.</li></ul>' }]);
    const cut = task('t-101', 101, 'User Story', 'Active', 'in-progress', 'doing');
    cut.board = { notes: [{ day: '2026-11-25', lines: [{ at: new Date(2026, 10, 25, 10).toISOString(), note: 'Começo.' }, { at: new Date(2026, 10, 25, 11).toISOString(), note: 'Meio.' }], sent: 0 }] };
    const { taskOf, settle } = await open(azure.azure, { tasks: [cut] });
    await settle();
    expect(azure.log.filter((line) => line.startsWith('comment'))).toEqual(['comment 101 #650']);
    expect(taskOf('t-101').board?.notes?.[0]).toMatchObject({ id: 650, sent: 2 });
  });
});

describe('"Concluir"', () => {
  it('mostra para onde o card vai, e a tarefa fica concluída assim que o Azure aceita', async () => {
    const azure = scriptedAzure();
    const { engine, taskOf, settle } = await open(azure.azure);
    await engine.focusTask('t-101');
    expect(await engine.previewConclude('t-101')).toEqual({ from: 'Active', to: 'Resolved' });
    // Um tipo sem estado "resolved" é fechado.
    expect(await engine.previewConclude('t-102')).toEqual({ from: 'New', to: 'Closed' });
    await engine.concludeTask('t-101');
    await settle();
    expect(azure.log).toContain('change 101@1 State=Resolved');
    expect(taskOf('t-101')).toMatchObject({ stage: 'done', card: { state: 'Resolved', category: 'resolved' } });
    expect(engine.getSnapshot().focus).toBeUndefined();
  });

  it('conclui aqui mesmo uma tarefa sem card, e avisa quando não dá para chegar ao Azure', async () => {
    const azure = scriptedAzure();
    const local = { ...task('t-1', 0, 'Bug', '', 'proposed', 'doing') };
    delete local.card;
    delete local.cardId;
    const { engine, taskOf } = await open(azure.azure, { tasks: [local, task('t-101', 101, 'User Story', 'Active', 'in-progress', 'doing')] });
    await engine.concludeTask('t-1');
    expect(taskOf('t-1').stage).toBe('done');

    azure.azure.statesOf = async () => {
      throw new ConnectError('offline');
    };
    await expect(engine.concludeTask('t-101')).rejects.toMatchObject({ kind: 'offline' });
    expect(taskOf('t-101').stage).toBe('doing');
  });
});

describe('a pessoa escolhe o estado do card', () => {
  /** O card 101 fica dentro da Feature 900, que também é uma tarefa da pessoa. */
  function withStatus(azure: ReturnType<typeof scriptedAzure>) {
    azure.azure.cardStatus = async (_org, id) => {
      const card = azure.cards.get(id) ?? { rev: 1, state: 'Active', category: 'in-progress' as const, type: 'Feature' };
      const children = id === 900 ? [101].map((child) => ({ id: child, type: 'User Story', title: `Card ${child}`, state: azure.cards.get(child)!.state, category: azure.cards.get(child)!.category, url: URL_OF(child) })) : [];
      return {
        id,
        rev: card.rev,
        project: 'Pagamentos',
        type: card.type,
        title: `Card ${id}`,
        url: URL_OF(id),
        state: card.state,
        category: card.category,
        ...(id === 101 ? { parentId: 900 } : {}),
        moves: (STATES[card.type] ?? []).filter((state) => state.name !== card.state),
        children,
      };
    };
    return azure;
  }

  it('fecha o card só na revisão vista, conclui a tarefa e reconta o pai', async () => {
    const azure = withStatus(scriptedAzure());
    const feature = { ...task('t-900', 900, 'Feature', 'Active', 'in-progress', 'doing'), card: { url: URL_OF(900), state: 'Active', category: 'in-progress' as const, type: 'Feature', rev: 1, openChildren: 1 } };
    const { engine, taskOf } = await open(azure.azure, { tasks: [task('t-101', 101, 'User Story', 'Active', 'in-progress', 'doing'), feature] });
    expect((await engine.cardStatus(101))?.moves.map((move) => move.name)).toEqual(['New', 'Em QA', 'Resolved', 'Closed']);

    const result = await engine.setCardState(101, 'Closed', 1);
    expect(result).toMatchObject({ ok: true, status: { state: 'Closed', rev: 2 } });
    expect(azure.log).toContain('change 101@1 State=Closed');
    expect(taskOf('t-101')).toMatchObject({ stage: 'done', card: { state: 'Closed', category: 'completed', rev: 2 } });
    expect(taskOf('t-101').history.some((entry) => entry.text === 'O card 101 foi para Closed.')).toBe(true);
    expect(taskOf('t-900').card?.openChildren).toBe(0);

    // Reaberto: a tarefa volta junto, e o pai conta de novo um filho aberto.
    expect(await engine.setCardState(101, 'Active', 2)).toMatchObject({ ok: true });
    expect(taskOf('t-101').stage).toBe('doing');
    expect(taskOf('t-900').card?.openChildren).toBe(1);
  });

  it('não sobrescreve quem mudou o card antes, e mostra o "não" do Azure com as palavras dele', async () => {
    const azure = withStatus(scriptedAzure());
    const { engine, taskOf } = await open(azure.azure);
    expect(await engine.setCardState(101, 'Closed', 7)).toEqual({ ok: false, why: 'changed' });
    expect(taskOf('t-101').card?.state).toBe('Active');

    azure.fail.change = [new CardRefusedError('TF401320: Rule Error for field Reason.')];
    expect(await engine.setCardState(101, 'Closed', 1)).toEqual({ ok: false, why: 'refused', said: 'TF401320: Rule Error for field Reason.' });
    expect(taskOf('t-101').stage).toBe('doing');
  });

  it('sem o Azure conectado, não tenta', async () => {
    const azure = withStatus(scriptedAzure());
    const engine = await createEngine({
      store: createMemoryStore({ ...emptyState(), tasks: [task('t-101', 101, 'User Story', 'Active', 'in-progress', 'doing')] }),
      services: { azure: azure.azure as AzureService },
    });
    expect(await engine.cardStatus(101)).toBeNull();
    expect(await engine.setCardState(101, 'Closed', 1)).toEqual({ ok: false, why: 'offline' });
    expect(azure.log).toEqual([]);
  });
});

describe('nada chega ao Azure', () => {
  it('sem o Azure conectado: a tarefa começa, e o card fica como está', async () => {
    const azure = scriptedAzure();
    const engine = await createEngine({
      store: createMemoryStore({ ...emptyState(), tasks: [task('t-102', 102, 'Bug', 'New', 'proposed', 'todo')] }),
      services: { azure: azure.azure as AzureService },
    });
    await engine.focusTask('t-102');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(engine.getSnapshot().tasks[0]).toMatchObject({ stage: 'doing', card: { state: 'New' } });
    expect(engine.getSnapshot().tasks[0]?.board).toBeUndefined();
    expect(azure.log).toEqual([]);
  });
});
