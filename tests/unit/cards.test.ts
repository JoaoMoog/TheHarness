import { describe, expect, it } from 'vitest';
import { acceptanceOf, movesFrom, openChildrenIn, priorityOfCard, sortChildren, stageOfCard, systemOfCard, textOfHtml } from '@shared/domain/tasks/cards';
import type { CardCategory } from '@shared/domain/model';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { createEngine } from '@shared/application/engine';
import { createMemoryStore } from '@shared/application/memory-store';
import { toPersisted } from '@shared/application/persisted';
import type { PersistedState } from '@shared/application/persisted';
import { CardRefusedError, ConnectError } from '@shared/application/ports';
import type { AzureCard, AzureService } from '@shared/application/ports';
import { createFakeServices } from '@shared/adapters/sample/fake-services';

/** O Azure guarda o texto do card em HTML; o app mostra como texto simples. */

describe('o que um card diz, em texto simples', () => {
  it('mantém parágrafos e quebras de linha, e tira tags, estilos e entidades', () => {
    expect(textOfHtml('<div>O juro do boleto vencido está <b>errado</b>.</div><div><br></div><div>Ver&nbsp;a planilha &amp; o contrato.</div>')).toBe(
      'O juro do boleto vencido está errado.\n\nVer a planilha & o contrato.',
    );
    expect(textOfHtml('<p style="color:red">Um</p><style>p{}</style><p>Dois &#8212; tr&ecirc;s &#x2713;</p>')).toBe('Um\nDois — tr&ecirc;s ✓');
    expect(textOfHtml('')).toBe('');
  });

  it('lê os critérios um por linha, vindos de uma lista ou de linhas', () => {
    expect(acceptanceOf('<ul><li>O juro bate com a planilha.</li><li>O total desconta os estornos.</li></ul>')).toEqual([
      'O juro bate com a planilha.',
      'O total desconta os estornos.',
    ]);
    expect(acceptanceOf('<div>- Primeiro</div><div>• Segundo</div>')).toEqual(['Primeiro', 'Segundo']);
    expect(acceptanceOf('')).toEqual([]);
  });
});

describe('para onde vai um card', () => {
  const sample = buildSampleSnapshot(new Date(2026, 10, 25, 9, 30));

  it('vai para o sistema cujos cards ficam naquele projeto e, quando há vários, pelo quadro que dá nome à área', () => {
    expect(systemOfCard(sample.systems, { project: 'Gestão de Demandas', area: 'Gestão de Demandas\\Approver' })?.id).toBe('approver');
    expect(systemOfCard(sample.systems, { project: 'Gestão de Demandas', area: 'Gestão de Demandas\\Pagamentos' })?.id).toBe('portal');
    expect(systemOfCard(sample.systems, { project: 'Outro', area: 'Outro' })).toBeUndefined();
  });

  it('põe a tarefa onde o card está, e encaixa as quatro prioridades do Azure nas três do app', () => {
    expect([stageOfCard('proposed'), stageOfCard('in-progress'), stageOfCard('resolved'), stageOfCard('completed'), stageOfCard('removed')]).toEqual([
      'todo',
      'doing',
      // A parte da pessoa está feita: espera por outra pessoa.
      'done',
      'done',
      'done',
    ]);
    expect([priorityOfCard(1), priorityOfCard(2), priorityOfCard(3), priorityOfCard(4), priorityOfCard(undefined)]).toEqual([1, 2, 3, 3, 2]);
  });
});

/* ----------------------------------------------------- trazendo os cards */

const NOW = new Date(2026, 10, 25, 9, 30);

const card = (id: number, extra: Partial<AzureCard> = {}): AzureCard => ({
  id,
  rev: 1,
  project: 'Gestão de Demandas',
  area: 'Gestão de Demandas\\Pagamentos',
  type: 'User Story',
  title: `Card ${id}`,
  description: '<div>O que o card pede.</div>',
  acceptance: '<ul><li>Funciona.</li></ul>',
  state: 'New',
  category: 'proposed',
  url: `https://dev.azure.com/empresa/x/_workitems/edit/${id}`,
  changedAt: NOW.toISOString(),
  ...extra,
});

/** O app com os dados de exemplo e o Azure respondendo `cards` (o teste muda entre as leituras). */
async function withCards(cards: { list: AzureCard[]; fail?: ConnectError }, { firstTime = false, automatic = false } = {}) {
  const state = toPersisted(buildSampleSnapshot(NOW), NOW);
  state.settings = { ...state.settings, automatic };
  if (firstTime) state.connections = state.connections.map(({ cardsReadAt: _never, ...connection }) => connection) as PersistedState['connections'];
  const fakes = createFakeServices({ delayMs: 0, projects: () => buildSampleSnapshot(NOW).azureProjects });
  let sequence = 0;
  return createEngine({
    store: createMemoryStore(state),
    now: () => NOW,
    newId: (prefix) => `${prefix}-${++sequence}`,
    services: {
      ...fakes,
      azure: {
        ...fakes.azure!,
        myCards: async () => {
          if (cards.fail) throw cards.fail;
          return cards.list;
        },
      },
    },
  });
}

describe('os cards da pessoa, lidos do Azure', () => {
  it('entram sem alarde na primeira vez; depois, um card novo vem marcado como recém-chegado', async () => {
    const cards = { list: [card(7001)] };
    const engine = await withCards(cards, { firstTime: true });
    await engine.refreshCards();
    const first = engine.getSnapshot().tasks.find((task) => task.cardId === 7001)!;
    expect(first).toMatchObject({ title: 'Card 7001', summary: 'O que o card pede.', acceptance: ['Funciona.'], systemId: 'portal', stage: 'todo' });
    expect(first.card).toMatchObject({ state: 'New', category: 'proposed', rev: 1 });
    expect(first.card?.arrivedAt).toBeUndefined();
    expect(engine.getSnapshot().connections.find((connection) => connection.id === 'azure')?.cardsReadAt).toBe(NOW.toISOString());

    cards.list = [card(7001), card(7002, { title: 'Novo', area: 'Gestão de Demandas\\Approver' })];
    await engine.refreshCards();
    const second = engine.getSnapshot().tasks.find((task) => task.cardId === 7002)!;
    expect(second).toMatchObject({ systemId: 'approver', card: { arrivedAt: NOW.toISOString() } });
    expect(engine.getSnapshot().tasks.filter((task) => task.cardId === 7001)).toHaveLength(1);
  });

  it('acompanham o card pela revisão: o que o Azure diz muda, o que é da pessoa fica', async () => {
    const cards = { list: [card(7001)] };
    const engine = await withCards(cards);
    await engine.refreshCards();
    const task = engine.getSnapshot().tasks.find((candidate) => candidate.cardId === 7001)!;
    await engine.saveStoppedNote(task.id, 'Falta o teste.');

    cards.list = [card(7001, { rev: 2, title: 'Card 7001 (mudou)', state: 'Active', category: 'in-progress', priority: 1, dueOn: '2026-11-27' })];
    await engine.refreshCards();
    const changed = engine.getSnapshot().tasks.find((candidate) => candidate.id === task.id)!;
    expect(changed).toMatchObject({ title: 'Card 7001 (mudou)', stage: 'doing', priority: 1, dueOn: '2026-11-27', stoppedAt: { note: 'Falta o teste.' } });
    expect(changed.history[0]?.text).toBe('No Azure, o card foi para “Active”.');

    // A mesma revisão de novo não muda nada.
    const before = engine.getSnapshot();
    await engine.refreshCards();
    expect(engine.getSnapshot().tasks).toEqual(before.tasks);

    // Fechado no Azure: concluído aqui também. Sumiu da lista: nada é apagado.
    cards.list = [card(7001, { rev: 3, state: 'Closed', category: 'completed' })];
    await engine.refreshCards();
    expect(engine.getSnapshot().tasks.find((candidate) => candidate.id === task.id)?.stage).toBe('done');
    cards.list = [];
    await engine.refreshCards();
    expect(engine.getSnapshot().tasks.some((candidate) => candidate.id === task.id)).toBe(true);
  });

  it('um card já fechado não é trazido', async () => {
    const engine = await withCards({ list: [card(7003, { state: 'Closed', category: 'completed' })] });
    await engine.refreshCards();
    expect(engine.getSnapshot().tasks.some((task) => task.cardId === 7003)).toBe(false);
  });

  it('com o Automático ligado, um card que chega tem o código lido', async () => {
    const engine = await withCards({ list: [card(7004, { title: 'Extrato em CSV' })] }, { automatic: true });
    await engine.refreshCards();
    const task = () => engine.getSnapshot().tasks.find((candidate) => candidate.cardId === 7004);
    expect(task()?.card?.arrivedAt).toBe(NOW.toISOString());
    const giveUpAt = Date.now() + 3000;
    while (task()?.prevalidation?.status !== 'done') {
      if (Date.now() > giveUpAt) throw new Error(`still ${task()?.prevalidation?.status}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(task()?.prevalidation?.automatic).toBe(true);
  });

  it('um problema na conexão com o Azure aparece nela, e nada muda', async () => {
    const engine = await withCards({ list: [], fail: new ConnectError('token-invalid', '401') });
    const tasks = engine.getSnapshot().tasks;
    await expect(engine.refreshCards()).rejects.toMatchObject({ kind: 'token-invalid' });
    expect(engine.getSnapshot().connections.find((connection) => connection.id === 'azure')).toMatchObject({ status: 'attention', problem: { kind: 'token-invalid' } });
    expect(engine.getSnapshot().tasks).toBe(tasks);
  });
});

/* --------------------------------------------------------------- "Criar card" */

describe('"Criar card"', () => {
  /** O app de exemplo com uma tarefa própria (ainda sem card), e o Azure como o teste mandar. */
  async function withAzure(script: Partial<AzureService>) {
    const state = toPersisted(buildSampleSnapshot(NOW), NOW);
    const store = createMemoryStore(state);
    const fakes = createFakeServices({ delayMs: 0, projects: () => buildSampleSnapshot(NOW).azureProjects });
    let sequence = 0;
    const engine = await createEngine({
      store,
      now: () => NOW,
      newId: (prefix) => `${prefix}-${++sequence}`,
      services: { ...fakes, azure: { ...fakes.azure!, cardTarget: async () => ({ type: 'User Story', areaPath: 'Gestão de Demandas\\Approver' }), ...script } },
    });
    const task = (await engine.makeTask('in-2', { withoutAi: true }))!;
    return { engine, store, task, taskNow: () => engine.getSnapshot().tasks.find((candidate) => candidate.id === task.id)! };
  }

  it('pergunta primeiro ao Azure se ele aceitaria, anota a criação antes de fazê-la e põe o card na tarefa', async () => {
    const asked: string[] = [];
    let keptBefore: unknown;
    const { engine, store, task, taskNow } = await withAzure({
      createCard: async (_org, project, type, fields, options = {}) => {
        asked.push(`${options.validateOnly ? 'validate' : 'create'} ${project} ${type}`);
        if (!options.validateOnly) keptBefore = store.state.tasks.find((candidate) => candidate.id === task.id)?.cardCreation;
        expect(fields.find((field) => field.path === '/fields/System.Title')?.value).toBe(task.title);
        expect(fields.find((field) => field.path === '/fields/System.AreaPath')?.value).toBe('Gestão de Demandas\\Approver');
        return { id: options.validateOnly ? 0 : 7100, rev: 1, url: 'https://dev.azure.com/empresa/x/_workitems/edit/7100', state: 'New', category: 'proposed' };
      },
    });
    const preview = await engine.previewCard(task.id);
    expect(preview).toMatchObject({ project: 'Gestão de Demandas', board: 'Approver', type: 'User Story' });

    await engine.createCard(task.id);
    expect(asked).toEqual(['validate Gestão de Demandas User Story', 'create Gestão de Demandas User Story']);
    // No disco antes de o Azure ser chamado: uma criação interrompida pode ser encontrada.
    expect(keptBefore).toMatchObject({ project: 'Gestão de Demandas', title: task.title });
    expect(taskNow()).toMatchObject({ cardId: 7100, card: { state: 'New', category: 'proposed', type: 'User Story' } });
    expect(taskNow().cardCreation).toBeUndefined();
    expect(taskNow().history[0]?.text).toBe('Card 7100 criado no Azure.');

    // Um segundo clique não cria mais nada.
    await engine.createCard(task.id);
    expect(asked).toHaveLength(2);
  });

  it('uma criação interrompida é procurada, e o card que o Azure criou é ligado: ele nunca é criado duas vezes', async () => {
    let created = 0;
    const { engine, task, taskNow } = await withAzure({
      createCard: async (_org, _project, _type, _fields, options = {}) => {
        if (options.validateOnly) return { id: 0, rev: 0, url: '', state: 'New', category: 'proposed' };
        created += 1;
        // O Azure criou o card, e então a conexão caiu antes que ele pudesse avisar.
        throw new ConnectError('offline', 'connection reset');
      },
      findCreated: async (_org, _project, title) => (title === task.title && created > 0 ? [7200] : []),
      card: async (_org, id) => card(id, { title: task.title, state: 'New', category: 'proposed' }),
    });
    await engine.createCard(task.id);
    expect(created).toBe(1);
    expect(taskNow()).toMatchObject({ cardId: 7200 });
    expect(taskNow().cardCreation).toBeUndefined();
  });

  it('o que o Azure recusa é dito com as palavras dele, e nada fica esperando', async () => {
    const { engine, task, taskNow } = await withAzure({
      createCard: async () => {
        throw new CardRefusedError('TF401320: Rule Error for field Area Path.');
      },
    });
    await expect(engine.createCard(task.id)).rejects.toMatchObject({ reason: 'TF401320: Rule Error for field Area Path.' });
    expect(taskNow().cardId).toBeUndefined();
    expect(taskNow().cardCreation).toBeUndefined();
  });

  it('"Ligar a um card": a tarefa passa a acompanhar aquele card; um card já ligado a outra tarefa é recusado', async () => {
    const { engine, task, taskNow } = await withAzure({
      card: async (_org, id) => card(id, { title: 'O card de verdade', state: 'Active', category: 'in-progress', rev: 4 }),
    });
    await engine.linkCard(task.id, 7300);
    expect(taskNow()).toMatchObject({ cardId: 7300, title: 'O card de verdade', stage: 'doing', card: { rev: 4 } });
    // t-4521 é o card 4521 do exemplo.
    await expect(engine.linkCard(task.id, 4521)).rejects.toMatchObject({ title: 'Limite do PIX por horário' });
  });
});

describe('para onde um card pode ir', () => {
  const states = [
    { name: 'New', category: 'proposed' as const },
    { name: 'Active', category: 'in-progress' as const },
    { name: 'Resolved', category: 'resolved' as const },
    { name: 'Closed', category: 'completed' as const },
  ];

  it('segue as transições do Azure, na ordem dos estados, sem o atual', () => {
    expect(movesFrom(states, { Active: ['Closed', 'New', 'Active'] }, 'Active').map((each) => each.name)).toEqual(['New', 'Closed']);
  });

  it('sem regras para o estado atual, todos os outros valem', () => {
    expect(movesFrom(states, undefined, 'New').map((each) => each.name)).toEqual(['Active', 'Resolved', 'Closed']);
    expect(movesFrom(states, { Closed: ['Active'] }, 'Em QA').map((each) => each.name)).toEqual(['New', 'Active', 'Resolved', 'Closed']);
  });

  it('os filhos abertos vêm primeiro, e resolvido conta como terminado', () => {
    const child = (id: number, category: CardCategory) => ({ id, type: 'Task', title: `T${id}`, state: category, category, url: '' });
    const sorted = sortChildren([child(3, 'completed'), child(2, 'in-progress'), child(1, 'resolved'), child(4, 'proposed')]);
    expect(sorted.map((each) => each.id)).toEqual([2, 4, 1, 3]);
    expect(openChildrenIn(sorted).map((each) => each.id)).toEqual([2, 4]);
  });
});
