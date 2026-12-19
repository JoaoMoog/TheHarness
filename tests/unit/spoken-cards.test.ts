import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { Services } from '@shared/application/ports';
import { spokenCardsActions } from '@shared/application/tasks/spoken-cards';
import { cleanSpokenCards, parentOptions, plainSpokenCards, readSpokenAnswer, snapHours, teamTasksFor, titleFromSpeech } from '@shared/domain/tasks/spoken-cards';
import type { SpokenCard } from '@shared/domain/tasks/spoken-cards';
import { parseCommand } from '@shared/domain/control/command';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';

const NOW = new Date(2026, 11, 15, 9, 30);

function host(services: Services, change: (snapshot: Snapshot) => Snapshot = (snapshot) => snapshot) {
  let snapshot = change(buildSampleSnapshot(NOW));
  const created: Array<{ type: string; title: string; links: unknown; fields: Array<{ path: string; value: unknown }> }> = [];
  const requests: Array<{ text: string; systemId?: string }> = [];
  let refreshed = 0;
  const wrapped: Services = {
    ...services,
    ...(services.azure
      ? {
          azure: {
            ...services.azure,
            async createCard(org, project, type, fields, options) {
              const made = await services.azure!.createCard(org, project, type, fields, options);
              if (!options?.validateOnly)
                created.push({ type, title: String(fields.find((field) => field.path === '/fields/System.Title')?.value), links: options?.links, fields });
              return made;
            },
          },
        }
      : {}),
  };
  let sequence = 0;
  const linked: Array<{ taskId: string; cardId: number }> = [];
  const actions = spokenCardsActions({
    read: () => snapshot,
    write: (next) => {
      snapshot = next;
    },
    context: () => ({ now: NOW.toISOString(), newId: (prefix: string) => `${prefix}-${++sequence}` }),
    services: wrapped,
    async addRequest(text, systemId) {
      requests.push({ text, ...(systemId ? { systemId } : {}) });
      return { id: `in-${requests.length}` };
    },
    async refreshCards() {
      refreshed += 1;
    },
    async linkCard(taskId, cardId) {
      linked.push({ taskId, cardId });
      snapshot = { ...snapshot, tasks: snapshot.tasks.map((task) => (task.id === taskId ? { ...task, cardId } : task)) };
    },
  });
  return { actions, get: () => snapshot, created, requests, refreshed: () => refreshed, linked };
}

const fakes = (extra: Partial<Parameters<typeof createFakeServices>[0]> = {}): Services =>
  createFakeServices({ delayMs: 0, projects: () => buildSampleSnapshot(NOW).azureProjects, ...extra });

const card = (id: string, extra: Partial<SpokenCard> = {}): SpokenCard => ({ id, title: `Card ${id}`, summary: '', acceptance: [], type: '', ...extra });

describe('a fala vira o título do card', () => {
  it('tira o "registra uma atividade para mim de" e fica com o que é o card', () => {
    expect(titleFromSpeech('Pô, registra uma atividade aí para mim, para criação de aprovação')).toBe('Criação de aprovação');
    expect(titleFromSpeech('registra uma atividade para mim de criação de aprovação')).toBe('Criação de aprovação');
    expect(titleFromSpeech('Maestro, cria um bug: o boleto não gera juros. Acontece desde ontem.')).toBe('O boleto não gera juros');
    expect(titleFromSpeech('você pode criar uma nova história para tela de login')).toBe('Tela de login');
    // Sem o começo de quem pede, fica como foi dito.
    expect(titleFromSpeech('Criação da tela de login')).toBe('Criação da tela de login');
  });

  it('sem a IA, um card só, com o tipo que a fala disser quando o projeto tem', () => {
    const types = ['Epic', 'Feature', 'User Story', 'Bug'];
    expect(plainSpokenCards('cria um bug de juros errados no boleto', types)[0]).toMatchObject({ title: 'Juros errados no boleto', type: 'Bug' });
    expect(plainSpokenCards('cria uma feature de aprovação', types)[0]?.type).toBe('Feature');
    expect(plainSpokenCards('registra uma atividade de criação de aprovação', types)[0]?.type).toBe('');
    expect(plainSpokenCards('   ', types)).toEqual([]);
  });
});

describe('a resposta da IA', () => {
  const types = ['Feature', 'User Story', 'Bug'];
  const parents = [{ id: 4500, type: 'Feature', title: 'Aprovações' }];

  it('só fica com tipos do projeto, pais que existem e filhos de um card de antes', () => {
    const read = readSpokenAnswer(
      {
        cards: [
          { title: 'Aprovação de pedidos', summary: 'feature', acceptance: ['a', ''], type: 'feature', parent: null, parentCard: 4500 },
          { title: 'Tela de aprovação', summary: 'tela', acceptance: [], type: 'User Story', parent: 1, parentCard: null },
          { title: 'Aviso por e-mail', summary: '', acceptance: [], type: 'Tarefa inventada', parent: 3, parentCard: 999 },
          { title: '', summary: 'sem título' },
        ],
      },
      types,
      parents,
    );
    expect(read?.cards.map((each) => [each.id, each.type, each.parent])).toEqual([
      ['c1', 'Feature', { kind: 'card', id: 4500 }],
      ['c2', 'User Story', { kind: 'draft', id: 'c1' }],
      ['c3', '', undefined],
    ]);
    expect(read?.cards[0]?.acceptance).toEqual(['a']);
    expect(readSpokenAnswer({ cards: [] }, types, parents)).toBeNull();
    expect(readSpokenAnswer('nada', types, parents)).toBeNull();
  });

  it('o rascunho conferido: sem título sai, e o filho de um card que saiu fica solto', () => {
    const clean = cleanSpokenCards([card('c1', { title: '  ' }), card('c2', { parent: { kind: 'draft', id: 'c1' } }), card('c3', { parent: { kind: 'draft', id: 'c2' } })]);
    expect(clean.map((each) => [each.id, each.parent])).toEqual([
      ['c1', undefined],
      ['c2', { kind: 'draft', id: 'c1' }],
    ]);
  });
});

describe('os pais possíveis', () => {
  it('a trilha acima das tarefas abertas e as Features da pessoa, sem repetir', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const options = parentOptions(snapshot.tasks);
    const ids = options.map((each) => each.id);
    expect(new Set(ids).size).toBe(ids.length);
    const fromPaths = snapshot.tasks.filter((task) => task.stage !== 'done').flatMap((task) => task.card?.path ?? []);
    for (const ancestor of fromPaths) expect(ids).toContain(ancestor.id);
  });
});

describe('pedir um card pelo Dashboard ou pela conversa', () => {
  const snapshot = buildSampleSnapshot(NOW);
  it('"registra uma atividade..." e "cria um card de..." pedem o rascunho; com número de card, não', () => {
    expect(parseCommand('registra uma atividade para mim de criação de aprovação', snapshot, NOW)).toEqual({
      kind: 'card',
      text: 'registra uma atividade para mim de criação de aprovação',
    });
    expect(parseCommand('Pô, cria aí um card de tela de login', snapshot, NOW)?.kind).toBe('card');
    expect(parseCommand('abre a tarefa 4521', snapshot, NOW)?.kind).not.toBe('card');
    expect(parseCommand('anota pedido do Carlos', snapshot, NOW)?.kind).toBe('capture');
  });
});

describe('criar os cards', () => {
  it('a IA monta; criar põe cada card no Azure, o filho debaixo do pai, e lê os cards de novo', async () => {
    const services = fakes();
    const { actions, created, refreshed } = host(services);
    const draft = await actions.understandSpokenCards({ text: 'registra uma atividade para mim de criação de aprovação e outra de aviso por e-mail' });
    expect(draft.by).toBe('ai');
    expect(draft.goes).toBe('azure');
    expect(draft.cards.map((each) => each.title)).toEqual(['Criação de aprovação', 'Aviso por e-mail']);
    expect(draft.types).toContain('User Story');

    // A pessoa põe o segundo debaixo do primeiro antes de criar.
    const second = draft.cards[1]!;
    const result = await actions.createSpokenCards({ ...draft, cards: [draft.cards[0]!, { ...second, parent: { kind: 'draft', id: 'c1' } }] });
    expect(result.problem).toBeUndefined();
    // Cada card leva as tarefas de dentro (Task, filhas dele), criadas logo depois dele.
    expect(result.created.filter((each) => !each.child)).toHaveLength(2);
    const top = created.filter((each) => each.type !== 'Task');
    expect(top.map((each) => [each.title, each.type])).toEqual([
      ['Criação de aprovação', 'User Story'],
      ['Aviso por e-mail', 'User Story'],
    ]);
    expect(top[1]!.links).toEqual([{ kind: 'parent', id: result.created[0]!.cardId }]);
    expect(created.filter((each) => each.type === 'Task').every((task) => (task.links as Array<{ kind: string }>).some((link) => link.kind === 'parent'))).toBe(true);
    expect(created[0]!.fields.some((field) => field.path === '/fields/System.AreaPath')).toBe(true);
    expect(refreshed()).toBe(1);
  });

  it('o pedido que vira card sai dos pedidos; a tarefa só do Maestro fica com o card criado', async () => {
    const services = fakes();
    const withRequest = host(services, (snapshot) => ({ ...snapshot, inbox: [{ id: 'in-x', text: 'Precisa de filtro por data', source: 'other', receivedAt: NOW.toISOString() }, ...snapshot.inbox] }));
    const draft = await withRequest.actions.understandSpokenCards({ text: 'Precisa de filtro por data' });
    await withRequest.actions.createSpokenCards({ ...draft, inboxId: 'in-x' });
    expect(withRequest.get().inbox.some((item) => item.id === 'in-x')).toBe(false);

    const withTask = host(fakes(), (snapshot) => {
      const { cardId: _c, card: _card, ...rest } = snapshot.tasks.find((task) => task.cardId !== undefined)!;
      return { ...snapshot, tasks: [...snapshot.tasks, { ...rest, id: 't-local' }] };
    });
    const forTask = await withTask.actions.understandSpokenCards({ text: 'Trocar o texto do botão' });
    const result = await withTask.actions.createSpokenCards({ ...forTask, taskId: 't-local' });
    expect(withTask.linked).toEqual([{ taskId: 't-local', cardId: result.created[0]!.cardId }]);
  });

  it('um card já escrito (de uma tarefa) vira material da IA; sem a IA, vai como está', async () => {
    const ready = { title: ' Trocar o botão ', summary: 'Diz Enviar.', acceptance: ['Diz Pagar.', ''], type: 'Bug' };
    const withAi = await host(fakes()).actions.understandSpokenCards({ text: 'qualquer', ready });
    expect(withAi).toMatchObject({ by: 'ai', known: true });
    // Nenhuma Feature do board fala de botão: a IA propõe uma Feature nova antes, e o card fica dentro dela.
    expect(withAi.cards).toHaveLength(2);
    expect(withAi.cards[0]).toMatchObject({ proposed: true, type: 'Feature', parent: { kind: 'card', id: 7110 } });
    expect(withAi.cards[1]).toMatchObject({ parent: { kind: 'draft', id: 'c1' } });
    expect(withAi.cards[1]?.story?.asked).toBeTruthy();

    const noAi = await host(fakes(), (snapshot) => ({ ...snapshot, features: { ...snapshot.features, ai: false } })).actions.understandSpokenCards({ text: 'qualquer', ready });
    expect(noAi.by).toBe('kept');
    expect(noAi.cards).toEqual([{ id: 'c1', title: 'Trocar o botão', summary: 'Diz Enviar.', acceptance: ['Diz Pagar.'], type: 'Bug', hours: 8, priority: 2 }]);
  });

  it('o card sai completo, no padrão do board: descrição em partes, tags, sprint, datas, esforço e campos de sempre', async () => {
    const { actions, created } = host(fakes());
    const draft = await actions.understandSpokenCards({ text: 'registra uma atividade de segunda via do boleto' });
    expect(draft.board?.read).toBeGreaterThan(0);
    expect(draft.board?.tags).toContain('Pagamentos');
    const card = draft.cards[0]!;
    expect(card.tags).toEqual(['Pagamentos']);
    expect(card.iteration).toMatch(/Sprint 42$/);
    expect(card.start).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(card.effort).toBe(3);
    expect(card.story).toMatchObject({ progress: 0 });

    await actions.createSpokenCards(draft);
    const fields = new Map(created[0]!.fields.map((field) => [field.path, field.value]));
    expect(fields.get('/fields/System.Tags')).toBe('Pagamentos');
    expect(fields.get('/fields/System.IterationPath')).toMatch(/Sprint 42$/);
    expect(fields.get('/fields/Microsoft.VSTS.Scheduling.StoryPoints')).toBe(3);
    expect(fields.get('/fields/Microsoft.VSTS.Scheduling.StartDate')).toMatch(/T00:00:00Z$/);
    expect(fields.get('/fields/Microsoft.VSTS.Common.ValueArea')).toBe('Business');
    expect(fields.get('/fields/Custom.Sistema')).toBe('Pagamentos');
    const description = String(fields.get('/fields/System.Description'));
    expect(description).toContain('<h3>O que foi pedido</h3>');
    expect(description).toContain('<h3>Como está</h3>');
    expect(description).toContain('Andamento: 0%');
  });

  it('o card de uma sessão fica na Feature do board que combina, com andamento e horas pelo que já foi feito', async () => {
    const { actions, created } = host(fakes());
    const ready = {
      title: 'Estornos no relatório mensal',
      summary: 'Inclui os estornos no relatório.',
      acceptance: [],
      facts: ['Commits feitos durante a sessão: 3', 'Testes mexidos: não'],
    };
    const draft = await actions.understandSpokenCards({ text: 'x', ready });
    expect(draft.parents.slice(0, 3).map((parent) => parent.id)).toEqual([7100, 7110, 7111]);
    expect(draft.cards).toHaveLength(1);
    expect(draft.cards[0]).toMatchObject({ parent: { kind: 'card', id: 7120 }, hours: 18, story: { progress: 60 } });

    await actions.createSpokenCards(draft);
    const fields = new Map(created[0]!.fields.map((field) => [field.path, field.value]));
    expect(fields.get('/fields/Microsoft.VSTS.Scheduling.OriginalEstimate')).toBe(18);
    expect(fields.get('/fields/Microsoft.VSTS.Scheduling.RemainingWork')).toBe(7.2);
    expect(created[0]!.links).toEqual([{ kind: 'parent', id: 7120 }]);
  });

  it('as horas vêm sempre em número par, subindo para o par de cima', () => {
    expect([0.4, 1, 3, 8, 9, 10.5, 24, 1000].map(snapHours)).toEqual([2, 2, 4, 8, 10, 12, 24, 400]);
    const answer = readSpokenAnswer({ cards: [{ title: 'A', hours: 11 }, { title: 'B' }, { title: 'C', proposed: true }] }, [], []);
    expect(answer?.cards.map((card) => card.hours)).toEqual([12, 8, undefined]);
  });

  it('a Feature nova proposta é criada antes, e o card fica dentro dela', async () => {
    const { actions, created } = host(fakes());
    const draft = await actions.understandSpokenCards({ text: 'x', ready: { title: 'Trocar o cliente HTTP do aprovador', summary: '', acceptance: [] } });
    await actions.createSpokenCards(draft);
    expect(created.filter((card) => card.type !== 'Task').map((card) => [card.type, card.links])).toEqual([
      ['Feature', [{ kind: 'parent', id: 7110 }]],
      ['User Story', [{ kind: 'parent', id: expect.any(Number) }]],
    ]);
  });

  it('nada vai para o Azure só por entender a fala', async () => {
    const { actions, created } = host(fakes());
    await actions.understandSpokenCards({ text: 'cria um bug de juros errados' });
    expect(created).toHaveLength(0);
  });

  it('sem a IA, sai pelas regras e diz por quê', async () => {
    const { actions } = host(fakes(), (snapshot) => ({ ...snapshot, features: { ...snapshot.features, ai: false } }));
    const draft = await actions.understandSpokenCards({ text: 'registra uma atividade de criação de aprovação' });
    expect(draft).toMatchObject({ by: 'rules', noAi: 'no-ai' });
    expect(draft.cards[0]?.title).toBe('Criação de aprovação');
  });

  it('a IA que falha também cai nas regras', async () => {
    const { actions } = host(fakes({ fail: { ai: 'offline' } }));
    const draft = await actions.understandSpokenCards({ text: 'registra uma atividade de criação de aprovação' });
    expect(draft).toMatchObject({ by: 'rules', noAi: 'failed' });
  });

  it('sem o Azure, os cards viram pedidos em "Minhas tarefas", com o pai no texto', async () => {
    const { actions, requests, created } = host(fakes(), (snapshot) => ({ ...snapshot, features: { ...snapshot.features, cardsCreate: false } }));
    const draft = await actions.understandSpokenCards({ text: 'registra uma atividade de criação de aprovação' });
    expect(draft.goes).toBe('inbox');
    const result = await actions.createSpokenCards({ ...draft, cards: [draft.cards[0]!, card('c2', { title: 'Aviso', parent: { kind: 'draft', id: 'c1' } })] });
    expect(created).toHaveLength(0);
    expect(result.created.map((each) => each.inboxId)).toEqual(['in-1', 'in-2']);
    expect(requests[1]!.text).toContain('(dentro de: Criação de aprovação)');
  });

  it('um card recusado pelo Azure para os seguintes e diz o que o Azure disse', async () => {
    const services = fakes();
    let calls = 0;
    const refusing: Services = {
      ...services,
      azure: {
        ...services.azure!,
        async createCard(...args) {
          calls += 1;
          if (calls === 2) {
            const { CardRefusedError } = await import('@shared/application/ports');
            throw new CardRefusedError('TF401320: o campo Área é obrigatório');
          }
          return services.azure!.createCard(...args);
        },
      },
    };
    const { actions } = host(refusing);
    const draft = await actions.understandSpokenCards({ text: 'registra uma atividade de A' });
    const result = await actions.createSpokenCards({ ...draft, cards: [card('c1'), card('c2'), card('c3')] });
    expect(result.created).toHaveLength(1);
    expect(result.problem).toContain('TF401320');
  });
});

describe('o nível do card pelo tamanho (17/12)', () => {
  const types = ['Initiative', 'Epic', 'Feature', 'User Story', 'Bug', 'Task'];
  it('sem a IA, "projeto grande demais" vira Iniciativa e "projeto grande" vira Épico', () => {
    expect(plainSpokenCards('registra um projeto grande demais de open finance com vários times', types)[0]!.type).toBe('Initiative');
    expect(plainSpokenCards('cria um projeto grande de conciliação bancária', types)[0]!.type).toBe('Epic');
    expect(plainSpokenCards('registra uma atividade de criação de aprovação', types)[0]!.type).toBe('');
  });
  it('num card de cima as tarefas técnicas ficam nas histórias de dentro', () => {
    expect(teamTasksFor({ title: 'Migrar tabela de boletos', summary: 'alter table e script', type: 'Epic' }, 'mexe no banco de dados')).toEqual([]);
    expect(teamTasksFor({ title: 'Migrar tabela de boletos', summary: 'alter table e script', type: 'User Story' }, 'mexe no banco de dados').map((task) => task.kind)).toEqual(['db-h', 'db-n']);
  });
});
