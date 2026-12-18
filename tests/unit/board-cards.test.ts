import { describe, expect, it } from 'vitest';
import { buildSampleSnapshot, sampleBoardCards } from '@shared/adapters/sample/snapshot';
import { boardCardsFor, boardParents } from '@shared/domain/tasks/board-cards';
import type { BoardCard } from '@shared/domain/tasks/board-cards';
import { boardOnlyGroups, groupKeys, taskTree, visibleRows } from '@shared/domain/tasks/card-tree';
import { scopeToMyBoards } from '@shared/domain/connections/my-boards';

/** 18/12, João: "só aparece uma iniciativa para mim, sendo que tem várias criadas... tem que trazer tudo". */

const NOW = new Date(2026, 11, 18, 17, 0);
const sample = buildSampleSnapshot(NOW);

const initiatives = (cards: readonly BoardCard[]): string[] => cards.filter((card) => card.type === 'Initiative').map((card) => card.title);

describe('as Iniciativas e os Épicos do board na árvore de Tarefas', () => {
  it('mostra todas as Iniciativas, de todas as colunas, mesmo sem tarefa da pessoa dentro', () => {
    const before = taskTree(sample.tasks).filter((row) => row.depth === 0 && row.card?.type === 'Initiative');
    const rows = taskTree(sample.tasks, () => true, sampleBoardCards());
    const roots = rows.filter((row) => row.depth === 0).map((row) => row.card?.title ?? row.task?.title);
    for (const title of initiatives(sampleBoardCards())) expect(roots).toContain(title);
    expect(roots.length).toBeGreaterThan(before.length);
  });

  it('os que têm tarefa da pessoa vêm primeiro, e os prontos por último', () => {
    const roots = taskTree(sample.tasks, () => true, sampleBoardCards()).filter((row) => row.depth === 0);
    const empty = (row: (typeof roots)[number]): boolean => !row.task && row.inside === 0;
    const firstEmpty = roots.findIndex(empty);
    expect(firstEmpty).toBeGreaterThan(0);
    expect(roots.slice(firstEmpty).every(empty)).toBe(true);
    expect(roots.at(-1)?.card?.closed).toBe(true);
    expect(roots.at(-2)?.card?.closed).toBe(true);
  });

  it('o Épico fica debaixo da Iniciativa, com a coluna do board, e a Iniciativa recolhe', () => {
    const rows = taskTree([], () => true, sampleBoardCards());
    const openFinance = rows.find((row) => row.card?.title === 'Open Finance')!;
    const epic = rows.find((row) => row.card?.title === 'Consentimento de dados')!;
    expect(openFinance.card?.column).toBe('Backlog');
    expect(epic.depth).toBe(1);
    expect(openFinance.inside).toBe(0);
    expect(groupKeys(rows)).toContain(openFinance.key);
    expect(visibleRows(rows, new Set([openFinance.key])).some((row) => row.key === epic.key)).toBe(false);
  });

  it('embaixo do Épico vêm as Features e as histórias de qualquer pessoa, e os grupos sem tarefa sua começam recolhidos', () => {
    const rows = taskTree(sample.tasks, () => true, sampleBoardCards());
    const at = (id: number) => rows.find((row) => row.card?.id === id)!;
    expect(at(3431).depth).toBe(at(3430).depth + 1);
    expect(at(5301).depth).toBe(at(3431).depth + 1);
    expect(at(5301).card?.assignedTo).toBe('Marina Costa');
    const closed = boardOnlyGroups(rows);
    expect(closed).toEqual(expect.arrayContaining([at(3003).key, at(3430).key, at(3431).key]));
    // O que tem tarefa sua não começa recolhido.
    expect(closed).not.toContain(at(3001).key);
    const shown = visibleRows(rows, new Set(closed));
    expect(shown.some((row) => row.key === at(3003).key)).toBe(true);
    expect(shown.some((row) => row.key === at(3430).key)).toBe(false);
  });

  it('o "Fica dentro de" só recebe os que guardam outros (Iniciativa, Épico, Feature), não as histórias', () => {
    const parents = boardParents(sample.boardCards, sample.systems, undefined).map((each) => each.id);
    expect(parents).toContain(3431);
    expect(parents).not.toContain(5301);
  });

  it('um card de cima que já está pela trilha de uma tarefa ganha a coluna, sem repetir', () => {
    const rows = taskTree(sample.tasks, () => true, sampleBoardCards());
    const pix = rows.filter((row) => row.card?.id === 3001);
    expect(pix).toHaveLength(1);
    expect(pix[0]!.card?.column).toBe('0.4');
    expect(pix[0]!.inside).toBeGreaterThan(0);
  });

  it('o sistema escolhido só vê os do projeto dele, menos os da área de outro board', () => {
    const cards = sampleBoardCards();
    const approver = boardCardsFor(cards, sample.systems, 'approver').map((card) => card.id);
    const payments = sample.systems.find((system) => system.cards.board === 'Pagamentos')!;
    const mine = boardCardsFor(cards, sample.systems, payments.id).map((card) => card.id);
    expect(mine).toContain(3003);
    expect(mine).toContain(3100);
    expect(mine).not.toContain(3300);
    expect(approver).not.toContain(3100);
  });

  it('"Meus boards" tira os da área de outro board, e o "Fica dentro de" recebe os abertos', () => {
    const payments = sample.systems.find((system) => system.cards.board === 'Pagamentos')!;
    const scoped = scopeToMyBoards({ ...sample, settings: { ...sample.settings, myBoards: [{ project: payments.cards.azureProject, board: 'Pagamentos' }] } });
    const ids = scoped.boardCards!.cards.map((card) => card.id);
    expect(ids).toContain(3001);
    expect(ids).not.toContain(3300);
    const parents = boardParents(sample.boardCards, sample.systems, undefined);
    expect(parents.some((each) => each.id === 3006)).toBe(false);
    expect(parents.some((each) => each.id === 3003)).toBe(true);
  });
});
