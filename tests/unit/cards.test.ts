import { describe, expect, it } from 'vitest';
import { acceptanceOf, priorityOfCard, stageOfCard, systemOfCard, textOfHtml } from '@shared/rules/cards';
import { buildSampleSnapshot } from '@shared/sample/snapshot';
import { createEngine } from '@shared/engine/engine';
import { createMemoryStore } from '@shared/engine/memory';
import { toPersisted } from '@shared/engine/persisted';
import type { PersistedState } from '@shared/engine/persisted';
import { CardRefusedError, ConnectError } from '@shared/engine/services';
import type { AzureCard, AzureService } from '@shared/engine/services';
import { createFakeServices } from '@shared/sample/fake-services';

/** Azure keeps a card's text as HTML; the app shows it as plain text. */

describe('what a card says, in plain text', () => {
  it('keeps paragraphs and line breaks, and drops tags, styles and entities', () => {
    expect(textOfHtml('<div>O juro do boleto vencido está <b>errado</b>.</div><div><br></div><div>Ver&nbsp;a planilha &amp; o contrato.</div>')).toBe(
      'O juro do boleto vencido está errado.\n\nVer a planilha & o contrato.',
    );
    expect(textOfHtml('<p style="color:red">Um</p><style>p{}</style><p>Dois &#8212; tr&ecirc;s &#x2713;</p>')).toBe('Um\nDois — tr&ecirc;s ✓');
    expect(textOfHtml('')).toBe('');
  });

  it('reads the criteria as one per line, from a list or from lines', () => {
    expect(acceptanceOf('<ul><li>O juro bate com a planilha.</li><li>O total desconta os estornos.</li></ul>')).toEqual([
      'O juro bate com a planilha.',
      'O total desconta os estornos.',
    ]);
    expect(acceptanceOf('<div>- Primeiro</div><div>• Segundo</div>')).toEqual(['Primeiro', 'Segundo']);
    expect(acceptanceOf('')).toEqual([]);
  });
});

describe('where a card goes', () => {
  const sample = buildSampleSnapshot(new Date(2026, 10, 25, 9, 30));

  it('goes to the system whose cards are in its project, and by the board its area is named after when several are', () => {
    expect(systemOfCard(sample.systems, { project: 'Gestão de Demandas', area: 'Gestão de Demandas\\Approver' })?.id).toBe('approver');
    expect(systemOfCard(sample.systems, { project: 'Gestão de Demandas', area: 'Gestão de Demandas\\Pagamentos' })?.id).toBe('portal');
    expect(systemOfCard(sample.systems, { project: 'Outro', area: 'Outro' })).toBeUndefined();
  });

  it('puts the task where the card is, and Azure’s four priorities in the app’s three', () => {
    expect([stageOfCard('proposed'), stageOfCard('in-progress'), stageOfCard('resolved'), stageOfCard('completed'), stageOfCard('removed')]).toEqual([
      'todo',
      'doing',
      // The person's part is done: it waits for someone else.
      'done',
      'done',
      'done',
    ]);
    expect([priorityOfCard(1), priorityOfCard(2), priorityOfCard(3), priorityOfCard(4), priorityOfCard(undefined)]).toEqual([1, 2, 3, 3, 2]);
  });
});

/* ------------------------------------------------------- reading them in */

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

/** The app on the sample data, with Azure answering `cards` (changed by the test between readings). */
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

describe('the person’s cards, read from Azure', () => {
  it('come in quietly the first time; after that, a new one is said to have arrived', async () => {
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

  it('follow their card by its revision: what Azure says changes, what is the person’s stays', async () => {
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

    // The same revision again changes nothing.
    const before = engine.getSnapshot();
    await engine.refreshCards();
    expect(engine.getSnapshot().tasks).toEqual(before.tasks);

    // Closed in Azure: done here too. Gone from the list: nothing is deleted.
    cards.list = [card(7001, { rev: 3, state: 'Closed', category: 'completed' })];
    await engine.refreshCards();
    expect(engine.getSnapshot().tasks.find((candidate) => candidate.id === task.id)?.stage).toBe('done');
    cards.list = [];
    await engine.refreshCards();
    expect(engine.getSnapshot().tasks.some((candidate) => candidate.id === task.id)).toBe(true);
  });

  it('a card already closed is not brought in', async () => {
    const engine = await withCards({ list: [card(7003, { state: 'Closed', category: 'completed' })] });
    await engine.refreshCards();
    expect(engine.getSnapshot().tasks.some((task) => task.cardId === 7003)).toBe(false);
  });

  it('with Automático on, a card that arrives has its code read', async () => {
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

  it('a problem with the Azure connection shows on it, and nothing changes', async () => {
    const engine = await withCards({ list: [], fail: new ConnectError('token-invalid', '401') });
    const tasks = engine.getSnapshot().tasks;
    await expect(engine.refreshCards()).rejects.toMatchObject({ kind: 'token-invalid' });
    expect(engine.getSnapshot().connections.find((connection) => connection.id === 'azure')).toMatchObject({ status: 'attention', problem: { kind: 'token-invalid' } });
    expect(engine.getSnapshot().tasks).toBe(tasks);
  });
});

/* --------------------------------------------------------------- "Criar card" */

describe('"Criar card"', () => {
  /** The sample app with one task of its own (no card yet), and Azure as the test says. */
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

  it('asks Azure first whether it would take it, writes the creation down before, and puts the card on the task', async () => {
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
    // On the disk before Azure was asked: a creation cut short can be found.
    expect(keptBefore).toMatchObject({ project: 'Gestão de Demandas', title: task.title });
    expect(taskNow()).toMatchObject({ cardId: 7100, card: { state: 'New', category: 'proposed', type: 'User Story' } });
    expect(taskNow().cardCreation).toBeUndefined();
    expect(taskNow().history[0]?.text).toBe('Card 7100 criado no Azure.');

    // A second click creates nothing more.
    await engine.createCard(task.id);
    expect(asked).toHaveLength(2);
  });

  it('a creation cut short is looked for, and the card Azure made is linked: it is never made twice', async () => {
    let created = 0;
    const { engine, task, taskNow } = await withAzure({
      createCard: async (_org, _project, _type, _fields, options = {}) => {
        if (options.validateOnly) return { id: 0, rev: 0, url: '', state: 'New', category: 'proposed' };
        created += 1;
        // Azure made it, and then the connection fell before it could say so.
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

  it('what Azure refuses is said in its own words, and nothing is left waiting', async () => {
    const { engine, task, taskNow } = await withAzure({
      createCard: async () => {
        throw new CardRefusedError('TF401320: Rule Error for field Area Path.');
      },
    });
    await expect(engine.createCard(task.id)).rejects.toMatchObject({ reason: 'TF401320: Rule Error for field Area Path.' });
    expect(taskNow().cardId).toBeUndefined();
    expect(taskNow().cardCreation).toBeUndefined();
  });

  it('"Ligar a um card": the task follows that card from now on; a card already on another task is not taken', async () => {
    const { engine, task, taskNow } = await withAzure({
      card: async (_org, id) => card(id, { title: 'O card de verdade', state: 'Active', category: 'in-progress', rev: 4 }),
    });
    await engine.linkCard(task.id, 7300);
    expect(taskNow()).toMatchObject({ cardId: 7300, title: 'O card de verdade', stage: 'doing', card: { rev: 4 } });
    // t-4521 is the sample's card 4521.
    await expect(engine.linkCard(task.id, 4521)).rejects.toMatchObject({ title: 'Limite do PIX por horário' });
  });
});
