import { describe, expect, it } from 'vitest';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { containerCardIds, frontsOf, groupKeys, isUnder, leavesOf, levelOf, taskTree, visibleRows, workTasks } from '@shared/domain/tasks/card-tree';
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
    expect(sample.tasks.filter((task) => task.stage !== 'done' && isUnder(task, 3001)).map((task) => task.cardId).sort()).toEqual([3260, 4498, 4521, 4533, 4540]);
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

  it('conta os filhos abertos de um card e atualiza a conta quando um fecha, mesmo sem o card mudar', () => {
    const first = applyCards(sample, [card(9002, { type: 'Initiative', openChildren: 3 })], context, { quiet: true }).snapshot;
    expect(first.tasks.find((each) => each.cardId === 9002)?.card?.openChildren).toBe(3);
    const fewer = applyCards(first, [card(9002, { type: 'Initiative', openChildren: 1 })], context, { quiet: true }).snapshot;
    expect(fewer.tasks.find((each) => each.cardId === 9002)?.card?.openChildren).toBe(1);
    const none = applyCards(fewer, [card(9002, { type: 'Initiative', openChildren: 0 })], context, { quiet: true }).snapshot;
    expect(none.tasks.find((each) => each.cardId === 9002)?.card).not.toHaveProperty('openChildren');
    // Uma leitura sem a conta (um card só) não apaga a que já se sabe.
    const single = applyCards(fewer, [card(9002, { rev: 2, type: 'Initiative' })], context, { quiet: true }).snapshot;
    expect(single.tasks.find((each) => each.cardId === 9002)?.card?.openChildren).toBe(1);
  });
});

describe('Minhas tarefas em árvore', () => {
  const sample = buildSampleSnapshot(NOW);
  const open = sample.tasks.filter((task) => task.stage !== 'done');
  const line = (row: ReturnType<typeof taskTree>[number]): string =>
    `${'  '.repeat(row.depth)}${row.task ? `#${row.task.cardId ?? '-'}` : `[${row.card!.type} ${row.card!.title}]`}${row.inside ? ` (${row.inside})` : ''}${row.skipped.length ? ` ‹${row.skipped.map((each) => each.title).join(' › ')}›` : ''}`;

  it('põe a Iniciativa uma vez só, as tarefas dentro, e esconde o nível do meio que não se divide', () => {
    const rows = taskTree(open);
    const pix = rows.slice(rows.findIndex((row) => row.card?.id === 3001));
    expect(pix.slice(0, 6).map(line)).toEqual([
      '[Initiative Pagamentos instantâneos 2027] (4)',
      '  [Feature Limites e segurança do PIX] (2) ‹PIX empresarial›',
      '    #4521',
      '    #4533',
      // A Feature dos boletos é da pessoa: vira a linha que agrupa as histórias dela, com o Épico escondido.
      '  #3260 (2) ‹Cobrança registrada›',
      '    #4498',
    ]);
    // Cada tarefa da pessoa aparece uma vez só.
    const shown = rows.flatMap((row) => (row.task ? [row.task.id] : []));
    expect(new Set(shown).size).toBe(shown.length);
    expect(shown.sort()).toEqual(open.map((task) => task.id).sort());
  });

  it('começa pelas pontas: o que dá para fazer agora, na ordem da mais urgente', () => {
    const rows = taskTree(open);
    const leaves = leavesOf(rows);
    // A Feature que agrupa não é ponta; uma história com tarefas de colegas dentro é, e avisa pelo card.
    expect(leaves.map((task) => task.cardId)).not.toContain(3260);
    expect(leaves.map((task) => task.cardId)).toContain(5120);
    expect(open.find((task) => task.cardId === 5120)?.card).toMatchObject({ type: 'User Story', openChildren: 2 });
    // O primeiro grupo é o da tarefa mais urgente.
    expect(rows[0]!.depth).toBe(0);
    expect(leaves[0]!.priority).toBe(1);
  });

  it('com o filtro, some o grupo que ficou sem ponta, e o card da pessoa que agrupa só fica com algo dentro', () => {
    const rows = taskTree(open, (task) => task.cardId === 4521);
    expect(rows.map(line)).toEqual(['[Initiative Pagamentos instantâneos 2027] (1)', '  #4521 ‹PIX empresarial › Limites e segurança do PIX›']);
    expect(taskTree(open, () => false)).toEqual([]);
  });

  it('recolher uma linha esconde tudo o que está dentro dela, em qualquer nível, e deixa a linha', () => {
    const rows = taskTree(open);
    const pix = (list: typeof rows): string[] => list.slice(list.findIndex((row) => row.card?.id === 3001)).slice(0, 4).map(line);
    // Recolher o card da pessoa que agrupa (a Feature dos boletos) esconde só as histórias dele.
    const boletos = rows.find((row) => row.task?.cardId === 3260)!;
    const without = visibleRows(rows, new Set([boletos.key]));
    expect(without).toHaveLength(rows.length - boletos.inside);
    expect(pix(without)).toEqual([
      '[Initiative Pagamentos instantâneos 2027] (4)',
      '  [Feature Limites e segurança do PIX] (2) ‹PIX empresarial›',
      '    #4521',
      '    #4533',
    ]);
    expect(without.map(line)).toContain('  #3260 (2) ‹Cobrança registrada›');
    expect(without.map(line)).not.toContain('    #4498');
    // Recolher a Iniciativa esconde os netos também; o grupo seguinte volta a aparecer.
    const initiative = rows.find((row) => row.card?.id === 3001)!;
    const closed = visibleRows(rows, new Set([initiative.key]));
    expect(closed[closed.indexOf(initiative) + 1]?.depth ?? 0).toBe(0);
    // Nada recolhido (ou uma chave que não existe mais): a árvore inteira.
    expect(visibleRows(rows, new Set(['c999999']))).toEqual(rows);
  });

  it('só as linhas com algo dentro dá para recolher', () => {
    const rows = taskTree(open);
    const groups = groupKeys(rows);
    expect(groups.length).toBeGreaterThan(0);
    expect(rows.filter((row) => groups.includes(row.key)).every((row) => row.inside > 0)).toBe(true);
    expect(visibleRows(rows, new Set(groups)).every((row) => row.depth === 0)).toBe(true);
  });
});
