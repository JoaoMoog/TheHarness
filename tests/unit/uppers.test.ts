import { describe, expect, it } from 'vitest';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { pathOf } from '@shared/domain/tasks/card-tree';
import { EMPTY_FILTER, fitsBoard } from '@shared/domain/tasks/task-board';
import { groupBy, keepUnder, underUppers, upperChoices, upperOf } from '@shared/domain/tasks/uppers';

const NOW = new Date(2026, 11, 18, 10, 0);
const PIX = { id: 3001, type: 'Initiative', title: 'Pagamentos instantâneos 2027' };
const EPIC = { id: 3100, type: 'Epic', title: 'PIX empresarial' };
const FEATURE = { id: 3210, type: 'Feature', title: 'Limites' };

describe('Iniciativa e Épico: filtrar e agrupar', () => {
  it('acha a Iniciativa e o Épico no caminho', () => {
    expect(upperOf([PIX, EPIC, FEATURE], 'initiative')?.id).toBe(3001);
    expect(upperOf([PIX, EPIC, FEATURE], 'epic')?.id).toBe(3100);
    expect(upperOf([FEATURE], 'epic')).toBeUndefined();
  });

  it('as escolhas juntam o board e os caminhos, sem repetir, as prontas no fim', () => {
    const choices = upperChoices(
      [
        { id: 3007, type: 'Initiative', title: 'A LGPD', closed: true },
        { id: 3001, type: 'Initiative', title: 'Pagamentos instantâneos 2027' },
      ],
      [[PIX, EPIC, FEATURE], [{ id: 3002, type: 'Initiative', title: 'Portal' }]],
    );
    expect(choices.initiatives.map((each) => each.id)).toEqual([3001, 3002, 3007]);
    expect(choices.epics).toEqual([{ ...EPIC, parentId: 3001 }]);
  });

  it('escolher uma Iniciativa leva o que está em qualquer nível dentro dela', () => {
    expect(underUppers([PIX, EPIC, FEATURE], [3001])).toBe(true);
    expect(underUppers([PIX, EPIC, FEATURE], [3150])).toBe(false);
    expect(underUppers([FEATURE], [])).toBe(true);
  });

  it('na árvore, fica o escolhido, o que está dentro e o que está acima', () => {
    const cards = [
      { id: 1, parentId: undefined },
      { id: 2, parentId: 1 },
      { id: 3, parentId: 2 },
      { id: 4, parentId: 1 },
      { id: 9 },
    ];
    expect(keepUnder(cards, [2]).map((card) => card.id)).toEqual([1, 2, 3]);
    expect(keepUnder(cards, []).length).toBe(5);
  });

  it('agrupa na ordem em que aparece; o sem Iniciativa fica por último', () => {
    const items = [
      { id: 'a', path: [FEATURE] },
      { id: 'b', path: [PIX, EPIC] },
      { id: 'c', path: [PIX] },
    ];
    const groups = groupBy(items, (item) => item.path, 'initiative');
    expect(groups.map((group) => [group.upper?.id ?? null, group.items.map((item) => item.id)])).toEqual([
      [3001, ['b', 'c']],
      [null, ['a']],
    ]);
    expect(groupBy(items, (item) => item.path, 'none')).toHaveLength(1);
  });

  it('o filtro das tarefas respeita a Iniciativa escolhida', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const open = snapshot.tasks.filter((task) => task.stage !== 'done');
    const inPix = open.filter((task) => fitsBoard(task, { ...EMPTY_FILTER, uppers: [3001] }, NOW));
    expect(inPix.length).toBeGreaterThan(0);
    expect(inPix.every((task) => pathOf(task).some((each) => each.id === 3001) || task.cardId === 3001)).toBe(true);
    expect(open.filter((task) => fitsBoard(task, { ...EMPTY_FILTER, uppers: [3002] }, NOW)).some((task) => inPix.includes(task))).toBe(false);
  });
});
