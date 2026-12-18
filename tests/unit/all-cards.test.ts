import { describe, expect, it } from 'vitest';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { sampleAllCards } from '@shared/adapters/sample/all-cards';
import { allCardsActions, boardsInView } from '@shared/application/tasks/all-cards';
import { NOBODY, cardPeople, allCardsWiql, fitsAllCardsQuery, openStates, orderStates, searchAllCards, unassignedOf, yearsOf } from '@shared/domain/tasks/all-cards';
import type { AllCardsQuery } from '@shared/domain/tasks/all-cards';

const NOW = new Date(2026, 11, 18, 10, 0);
const ALL: AllCardsQuery = { states: [], people: [], year: null, types: [] };

describe('todo o board: a consulta do Azure', () => {
  it('sem filtro, só a área do board, do mais mexido para o menos', () => {
    expect(allCardsWiql('Gestão\\Pagamentos', ALL)).toBe(
      "SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.AreaPath] UNDER 'Gestão\\Pagamentos' ORDER BY [System.ChangedDate] DESC",
    );
  });

  it('vários estados, tipos, pessoas com "sem responsável" e o ano entram na consulta; aspas não quebram', () => {
    const wiql = allCardsWiql("D'Ávila", { states: ['New', 'Active'], types: ['Bug'], people: ['ana@x.com', NOBODY], year: 2025 });
    expect(wiql).toContain("[System.AreaPath] UNDER 'D''Ávila'");
    expect(wiql).toContain("[System.State] IN ('New', 'Active')");
    expect(wiql).toContain("[System.WorkItemType] IN ('Bug')");
    expect(wiql).toContain("([System.AssignedTo] IN ('ana@x.com') OR [System.AssignedTo] = '')");
    expect(wiql).toContain("[System.CreatedDate] >= '2025-01-01' AND [System.CreatedDate] < '2026-01-01'");
  });

  it('só "sem responsável"', () => {
    expect(allCardsWiql('A', { ...ALL, people: [NOBODY] })).toContain("AND [System.AssignedTo] = '' ORDER BY");
  });
});

describe('todo o board: filtros na tela', () => {
  const cards = sampleAllCards(NOW);

  it('estados na ordem do caminho, sem repetir, e os abertos de início', () => {
    const states = orderStates([
      { name: 'Closed', category: 'completed' },
      { name: 'Active', category: 'in-progress' },
      { name: 'New', category: 'proposed' },
      { name: 'active', category: 'in-progress' },
      { name: 'Removed', category: 'removed' },
      { name: 'Resolved', category: 'resolved' },
    ]);
    expect(states.map((state) => state.name)).toEqual(['New', 'Active', 'Resolved', 'Closed', 'Removed']);
    expect(openStates(states)).toEqual(['New', 'Active', 'Resolved']);
  });

  it('os anos: o atual e os cinco anteriores', () => {
    expect(yearsOf(NOW)).toEqual([2026, 2025, 2024, 2023, 2022, 2021]);
  });

  it('pessoa, sem responsável e ano escolhem como o Azure escolheria', () => {
    const nobody = cards.filter((card) => fitsAllCardsQuery(card, { ...ALL, people: [NOBODY] }));
    expect(nobody.length).toBeGreaterThan(0);
    expect(nobody.every((card) => !card.assignedToKey)).toBe(true);
    const ana = cards.filter((card) => fitsAllCardsQuery(card, { ...ALL, people: ['ana.ribeiro@empresa.com.br'] }));
    expect(ana.every((card) => card.assignedTo === 'Ana Ribeiro')).toBe(true);
    const old = cards.filter((card) => fitsAllCardsQuery(card, { ...ALL, year: 2024 }));
    expect(old.map((card) => card.id).sort()).toEqual([3810, 3811, 3812]);
    const two = cards.filter((card) => fitsAllCardsQuery(card, { ...ALL, states: ['New', 'Blocked'] }));
    expect(new Set(two.map((card) => card.state))).toEqual(new Set(['New', 'Blocked']));
  });

  it('sem responsável conta só o que não acabou', () => {
    const open = unassignedOf(cards);
    expect(open.some((card) => card.id === 4551)).toBe(true);
    expect(open.some((card) => card.id === 4123)).toBe(false);
  });

  it('a busca acha pelo número, título, pessoa e card de cima', () => {
    expect(searchAllCards(cards, '#455').map((card) => card.id)).toContain(4551);
    expect(searchAllCards(cards, 'estorno').map((card) => card.id)).toEqual([4551]);
    expect(searchAllCards(cards, 'carla').every((card) => card.assignedTo === 'Carla Mendes')).toBe(true);
    expect(searchAllCards(cards, 'aprovação de pedidos').length).toBeGreaterThan(1);
  });

  it('as pessoas: do time e dos cards, sem repetir, em ordem', () => {
    const people = cardPeople([{ name: 'Zé', key: 'ze@x.com' }, { name: 'Ana Ribeiro', key: 'ANA.RIBEIRO@empresa.com.br' }], cards);
    expect(people.filter((person) => person.key.toLowerCase() === 'ana.ribeiro@empresa.com.br')).toHaveLength(1);
    expect(people.map((person) => person.name)).toEqual([...people.map((person) => person.name)].sort((a, b) => a.localeCompare(b, 'pt-BR')));
  });
});

describe('todo o board: ler e pôr responsável', () => {
  it('os boards à vista: o do sistema escolhido, senão os meus, senão todos', () => {
    const snapshot = buildSampleSnapshot(NOW);
    expect(boardsInView(snapshot).map((board) => board.board)).toEqual(['Pagamentos', 'Approver']);
    const approver = snapshot.systems.find((system) => system.name === 'Approver')!;
    expect(boardsInView(snapshot, approver.id)).toEqual([{ project: 'Gestão de Demandas', board: 'Approver' }]);
    const mine = { ...snapshot, settings: { ...snapshot.settings, myBoards: [{ project: 'Gestão de Demandas', board: 'Pagamentos' }] } };
    expect(boardsInView(mine).map((board) => board.board)).toEqual(['Pagamentos']);
  });

  it('pôr responsável muda o card no Azure e a próxima leitura já mostra', async () => {
    const snapshot = buildSampleSnapshot(NOW);
    const services = createFakeServices({ delayMs: 0, projects: () => snapshot.azureProjects });
    let refreshed = 0;
    const actions = allCardsActions({ read: () => snapshot, services, refreshCards: async () => void (refreshed += 1) });
    const before = await actions.allCards({ ...ALL, people: [NOBODY] });
    expect(before?.cards.some((card) => card.id === 4551)).toBe(true);
    const results = await actions.assignCards([4551, 4552], { name: 'Ana Ribeiro', key: 'ana.ribeiro@empresa.com.br' });
    expect(results).toEqual([
      { id: 4551, ok: true },
      { id: 4552, ok: true },
    ]);
    expect(refreshed).toBe(1);
    const after = await actions.allCards({ ...ALL, people: [NOBODY] });
    expect(after?.cards.some((card) => card.id === 4551 || card.id === 4552)).toBe(false);
    const ana = await actions.allCards({ ...ALL, people: ['ana.ribeiro@empresa.com.br'] });
    expect(ana?.cards.find((card) => card.id === 4551)?.assignedTo).toBe('Ana Ribeiro');
    const facets = await actions.allCardsFacets();
    expect(facets?.states.map((state) => state.name)).toContain('Blocked');
    expect(facets?.people.some((person) => person.name === 'Você')).toBe(true);
  });

  it('sem Azure, nada é lido e nada é escrito', async () => {
    const snapshot = buildSampleSnapshot(NOW);
    const actions = allCardsActions({ read: () => snapshot, services: {} as never, refreshCards: async () => undefined });
    expect(await actions.allCards(ALL)).toBeNull();
    expect(await actions.assignCards([1], { name: 'X', key: 'x' })).toEqual([{ id: 1, ok: false, why: 'offline' }]);
  });
});
