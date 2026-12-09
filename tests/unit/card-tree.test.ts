import { describe, expect, it } from 'vitest';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { containerCardIds, frontsOf, isUnder, levelOf, workTasks } from '@shared/domain/tasks/card-tree';
import { pathsOf } from '@shared/domain/tasks/cards';
import type { AzureCard } from '@shared/domain/tasks/cards';
import { applyCards } from '@shared/domain/tasks/cards-state';
import type { CardAncestor, Task } from '@shared/domain/model';

/** A árvore do Azure acima dos cards: Iniciativa → Épico → Feature → o card da pessoa. */

const NOW = new Date(2026, 10, 25, 9, 30);
const context = { now: NOW.toISOString(), newId: (prefix: string) => `${prefix}-new` };

const node = (id: number, type: string, title: string): CardAncestor => ({ id, type, title, url: `https://dev.azure.com/x/p/_workitems/edit/${id}` });
const INITIATIVE = node(1, 'Initiative', 'Receitas 2027');
const EPIC = node(10, 'Epic', 'Cobrança');
const FEATURE = node(20, 'Feature', 'Juros e multas');

const card = (id: number, extra: Partial<AzureCard> = {}): AzureCard => ({
  id,
  rev: 1,
  project: 'Gestão de Demandas',
  area: 'Gestão de Demandas\\Pagamentos',
  type: 'User Story',
  title: `Card ${id}`,
  description: '',
  acceptance: '',
  state: 'Active',
  category: 'in-progress',
  url: `https://dev.azure.com/x/p/_workitems/edit/${id}`,
  changedAt: NOW.toISOString(),
  ...extra,
});

describe('subindo a árvore de um card', () => {
  it('vai do pai até a raiz, e para num pai que não pôde ser lido ou num ciclo', () => {
    const known = new Map<number, CardAncestor & { parentId?: number }>([
      [20, { ...FEATURE, parentId: 10 }],
      [10, { ...EPIC, parentId: 1 }],
      [1, INITIATIVE],
      [50, { ...node(50, 'Feature', 'Sem acesso ao pai'), parentId: 99 }],
      [60, { ...node(60, 'Feature', 'Ciclo'), parentId: 61 }],
      [61, { ...node(61, 'Epic', 'Ciclo'), parentId: 60 }],
    ]);
    const paths = pathsOf([{ id: 101, parentId: 20 }, { id: 102 }, { id: 103, parentId: 50 }, { id: 104, parentId: 60 }], known);
    expect(paths.get(101)?.map((each) => each.title)).toEqual(['Receitas 2027', 'Cobrança', 'Juros e multas']);
    expect(paths.get(102)).toEqual([]);
    expect(paths.get(103)?.map((each) => each.id)).toEqual([50]);
    expect(paths.get(104)?.map((each) => each.id)).toEqual([61, 60]);
  });

  it('dá nome ao nível pelo tipo, em inglês ou português', () => {
    expect(['Initiative', 'Iniciativa', 'Epic', 'Épico', 'Feature', 'User Story', 'Product Backlog Item', 'Task', 'Bug', 'Risco'].map(levelOf)).toEqual([
      'initiative',
      'initiative',
      'epic',
      'epic',
      'feature',
      'story',
      'story',
      'task',
      'bug',
      'other',
    ]);
  });
});

describe('o quadro com a árvore', () => {
  const sample = buildSampleSnapshot(NOW);
  const withPath = (task: Task, path: CardAncestor[]): Task => ({ ...task, card: { ...task.card!, path } });

  it('agrupa as tarefas abertas nas frentes (o pai direto), na ordem da árvore, sem contar as concluídas', () => {
    const fronts = frontsOf(sample.tasks);
    expect(fronts.map((front) => [front.path.map((each) => each.title).join(' › '), front.count])).toEqual([
      ['Aprovações › Fluxo de aprovação', 1],
      ['Pagamentos instantâneos 2027 › Cobrança registrada › Boletos', 2],
      ['Pagamentos instantâneos 2027 › PIX empresarial › Limites e segurança do PIX', 2],
      ['Portal do cliente › Autoatendimento › Acesso seguro', 1],
      ['Portal do cliente › Autoatendimento › Extratos e relatórios', 2],
    ]);
    // Filtrar por uma Iniciativa pega tudo o que está abaixo dela, em qualquer nível.
    expect(sample.tasks.filter((task) => task.stage !== 'done' && isUnder(task, 3001)).map((task) => task.cardId).sort()).toEqual([4498, 4521, 4533, 4540]);
  });

  it('não faz cartão de uma Feature da pessoa que tem histórias dela lá dentro', () => {
    const story = withPath(sample.tasks.find((task) => task.cardId === 4521)!, [INITIATIVE, EPIC, FEATURE]);
    const feature: Task = { ...story, id: 't-20', cardId: 20, title: FEATURE.title, card: { ...story.card!, type: 'Feature', path: [INITIATIVE, EPIC] } };
    const alone: Task = { ...story, id: 't-30', cardId: 30, title: 'Feature sem histórias', card: { ...story.card!, type: 'Feature', path: [INITIATIVE, EPIC] } };
    const tasks = [story, feature, alone];
    expect([...containerCardIds(tasks)]).toEqual([20]);
    expect(workTasks(tasks).map((task) => task.id)).toEqual([story.id, 't-30']);
    // Com a história concluída, a Feature volta a ser um cartão.
    expect(workTasks([{ ...story, stage: 'done' }, feature]).map((task) => task.id)).toEqual([story.id, 't-20']);
  });

  it('guarda a árvore do card e a atualiza quando um pai muda, mesmo sem o card mudar', () => {
    const first = applyCards(sample, [card(9001, { parentId: 20, path: [INITIATIVE, EPIC, FEATURE] })], context, { quiet: true }).snapshot;
    const task = first.tasks.find((each) => each.cardId === 9001)!;
    expect(task.card?.path?.map((each) => each.id)).toEqual([1, 10, 20]);

    const renamed = applyCards(first, [card(9001, { parentId: 20, path: [INITIATIVE, EPIC, { ...FEATURE, title: 'Juros, multas e descontos' }] })], context, { quiet: true }).snapshot;
    expect(renamed.tasks.find((each) => each.cardId === 9001)?.card?.path?.at(-1)?.title).toBe('Juros, multas e descontos');

    // Uma leitura de um card só, sem a árvore (ao ligar uma tarefa a um card), não apaga a que já se sabe.
    const single = applyCards(renamed, [card(9001, { rev: 2, title: 'Novo título' })], context, { quiet: true }).snapshot;
    const after = single.tasks.find((each) => each.cardId === 9001)!;
    expect(after.title).toBe('Novo título');
    expect(after.card?.path).toHaveLength(3);
  });
});
