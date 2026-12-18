import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/** A tela "Tarefas" (0.77.0): a lista inteira para manejar, com filtros, busca, páginas e o detalhe da escolhida. */

test.describe('a tela Tarefas', () => {
  test('fica no menu lateral, abre pelo "Ver todas" da Sala e mostra o detalhe da tarefa de agora', async ({ page }) => {
    await page.goto('/#sala');
    await page.getByRole('link', { name: 'Ver todas' }).click();
    await expect(page).toHaveURL(/#tarefas$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Tarefas' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: 'Tarefas' })).toHaveAttribute('aria-current', 'page');

    // Na tela larga, o detalhe abre na tarefa de agora: card, branch e os commits lidos do Git.
    const detail = page.getByTestId('task-detail');
    await expect(detail.getByRole('heading', { level: 2 })).toContainText('Limite do PIX por horário');
    await expect(detail).toContainText('Card no Azure');
    await expect(detail).toContainText('feature/4521-limite-pix-horario');
    await expect(detail.getByRole('list', { name: /^Commits: / }).first()).toBeVisible();
  });

  test('filtra por estado, procura por número e escolhe outra tarefa', async ({ page }) => {
    await page.goto('/#tarefas');
    const list = page.getByRole('list', { name: 'Lista de tarefas' });
    await page.getByRole('group', { name: 'Mostrar por estado' }).getByRole('button', { name: /^A fazer/ }).click();
    await expect(page.getByRole('heading', { level: 2, name: /^A fazer/ })).toBeVisible();
    await expect(list.getByRole('button', { name: /#4521/ })).toHaveCount(0);

    await page.getByRole('group', { name: 'Mostrar por estado' }).getByRole('button', { name: /^Abertas/ }).click();
    await page.getByRole('searchbox', { name: /Procurar/ }).fill('#4498');
    // Na árvore, o card de cima continua como cabeçalho; as outras tarefas somem.
    await expect(list.getByRole('button', { name: /#4521/ })).toHaveCount(0);
    await list.getByRole('button', { name: /#4498/ }).click();
    await expect(page.getByTestId('task-detail').getByRole('heading', { level: 2 })).toContainText('Erro ao gerar segunda via');

    await page.getByRole('button', { name: 'Limpar filtros' }).click();
    await expect(list.getByRole('button', { name: /#4521/ })).toBeVisible();
  });

  test('em lista, as que precisam de atenção; concluídas à parte', async ({ page }) => {
    await page.goto('/#tarefas');
    await page.getByRole('radio', { name: 'Lista' }).check({ force: true });
    // "Precisam de atenção" mora no "Filtros", ao lado da busca (18/12).
    await page.locator('[data-tasks-filters]').click();
    await page.getByRole('button', { name: 'Precisam de atenção' }).click();
    await page.keyboard.press('Escape');
    const list = page.getByRole('list', { name: 'Lista de tarefas' });
    const rows = list.getByRole('listitem');
    await expect(rows.first()).toBeVisible();
    for (const row of await rows.all()) await expect(row).toContainText(/Atrasada|Prazo até amanhã|Parada|Só no Maestro|Esperando|travada/);

    await page.getByRole('group', { name: 'Mostrar por estado' }).getByRole('button', { name: /^Concluídas/ }).click();
    await expect(page.getByRole('radio', { name: 'Lista' })).toHaveCount(0);
  });

  test('a tela de uma tarefa acende Tarefas no menu', async ({ page }) => {
    await page.goto('/#tarefas');
    await page.getByRole('list', { name: 'Lista de tarefas' }).getByRole('link', { name: /Abrir a tarefa: Limite do PIX/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Limite do PIX por horário' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: 'Tarefas' })).toHaveAttribute('aria-current', 'page');
  });

  test('no celular, o detalhe abre num modal', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/#tarefas');
    await expect(page.getByTestId('task-detail')).toHaveCount(0);
    await page.getByRole('list', { name: 'Lista de tarefas' }).getByRole('button', { name: /#4521/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Detalhes da tarefa' });
    await expect(dialog.getByTestId('task-detail')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });

  test('sem problemas de acessibilidade', async ({ page }) => {
    await page.goto('/#tarefas');
    await expect(page.getByTestId('task-detail')).toBeVisible();
    const results = await new AxeBuilder({ page }).include('main').analyze();
    expect(results.violations.map((each) => `${each.id}: ${each.nodes.map((node) => node.target.join(' ')).join(', ')}`)).toEqual([]);
  });
});

/** 18/12, João: "quando eu abro aqui só aparece uma iniciativa... tem várias criadas... tem que trazer tudo". */
test('a árvore traz todas as Iniciativas e Épicos do board, de todas as colunas', async ({ page }) => {
  await page.goto('/#tarefas');
  const list = page.getByRole('list', { name: 'Lista de tarefas' });
  // A Iniciativa sem tarefa da pessoa aparece, com a coluna do board.
  const openFinance = list.locator('[data-board-card="3003"]');
  await expect(openFinance).toBeVisible();
  await expect(openFinance.locator('[data-board-column]')).toHaveText('Backlog');
  // O Épico dela fica dentro e recolhe junto.
  await expect(list.locator('[data-board-card="3430"]')).toBeVisible();
  await openFinance.getByRole('button', { name: 'Recolher Open Finance' }).click();
  await expect(list.locator('[data-board-card="3430"]')).toHaveCount(0);
  // A que tem tarefa da pessoa também mostra a coluna.
  await expect(list.locator('[data-board-card="3001"] [data-board-column]')).toHaveText('0.4');
  // As prontas (Have done, Done) vêm no fim, na página seguinte.
  await page.getByRole('searchbox', { name: /Procurar/ }).fill('LGPD');
  await expect(list.locator('[data-board-card="3007"] [data-board-column]')).toHaveText('Done');
});
