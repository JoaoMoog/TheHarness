import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { openModalRow } from './tabs';

/** A tela "Tarefas" (0.77.0): a lista inteira para manejar, com filtros, busca, páginas e o detalhe da escolhida. */

test.describe('a tela Tarefas', () => {
  test('fica no menu lateral, abre pelo indicador "Tarefas paradas" do Dashboard e mostra o detalhe da tarefa de agora', async ({ page }) => {
    await page.goto('/#sala');
    // O "Tarefas agora" saiu do Dashboard na 0.124.0; as paradas levam à tela Tarefas.
    await page.locator('[data-kpi="stalled"]').click();
    await expect(page).toHaveURL(/#tarefas$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Tarefas' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: 'Tarefas' })).toHaveAttribute('aria-current', 'page');

    // Na tela larga, o detalhe abre na tarefa de agora: card, branch e os commits lidos do Git.
    const detail = page.getByTestId('task-detail');
    await expect(detail.getByRole('heading', { level: 2 })).toContainText('Limite do PIX por horário');
    await expect(detail).toContainText('Card no Azure');
    await expect(detail).toContainText('feature/4521-limite-pix-horario');
    // 0.128.0: os commits abrem num modal, pela linha "Commits".
    await openModalRow(page, 'task-commits');
    await expect(page.getByRole('dialog').getByRole('list', { name: /^Commits: / }).first()).toBeVisible();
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
    await page.getByRole('list', { name: 'Lista de tarefas' }).getByRole('link', { name: /Abrir a tarefa: (#\d+ )?Limite do PIX/ }).click();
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
test('a árvore traz o board inteiro (Iniciativas, Épicos, Features e histórias), de todas as colunas', async ({ page }) => {
  await page.goto('/#tarefas');
  const list = page.getByRole('list', { name: 'Lista de tarefas' });
  // A Iniciativa sem tarefa da pessoa aparece, com a coluna do board.
  const openFinance = list.locator('[data-board-card="3003"]');
  await expect(openFinance).toBeVisible();
  await expect(openFinance.locator('[data-board-column]')).toHaveText('Backlog');
  // Sem tarefa sua dentro, começa recolhida; abrindo, vêm o Épico, a Feature e as histórias de qualquer pessoa.
  await expect(list.locator('[data-board-card="3430"]')).toHaveCount(0);
  await openFinance.getByRole('button', { name: 'Expandir Open Finance' }).click();
  await list.locator('[data-board-card="3430"]').getByRole('button', { name: 'Expandir Consentimento de dados' }).click();
  await list.locator('[data-board-card="3431"]').getByRole('button', { name: 'Expandir Tela de consentimento' }).click();
  await expect(list.locator('[data-board-card="5301"]')).toContainText('Marina Costa');
  await expect(list.locator('[data-board-card="5302"]')).toBeVisible();
  await openFinance.getByRole('button', { name: 'Recolher Open Finance' }).click();
  await expect(list.locator('[data-board-card="3430"]')).toHaveCount(0);
  // A que tem tarefa da pessoa também mostra a coluna.
  await expect(list.locator('[data-board-card="3001"] [data-board-column]')).toHaveText('0.4');
  // As prontas (Have done, Done) vêm no fim, na página seguinte.
  await page.getByRole('searchbox', { name: /Procurar/ }).fill('LGPD');
  await expect(list.locator('[data-board-card="3007"] [data-board-column]')).toHaveText('Done');
});

test.describe('Todo o board', () => {
  test('filtra por vários estados, pessoa, sem responsável e ano; põe responsável só depois do Confirmar', async ({ page }) => {
    await page.goto('/#tarefas');
    const tile = page.locator('[data-kpi="all"]');
    await expect(tile).toContainText('sem responsável');
    await tile.click();
    const place = page.locator('[data-tasks-place="all"]');
    const list = place.getByRole('list', { name: 'Cards do board' });
    // De início, só o que não acabou: nada fechado nem removido.
    await expect(list.locator('[data-board-card="4551"]')).toBeVisible();
    await expect(list.locator('[data-board-card="4557"]')).toHaveCount(0);

    // Vários estados ao mesmo tempo, os mesmos do Azure.
    await place.locator('[data-board-filter="states"]').click();
    await page.getByRole('button', { name: 'Concluídos', exact: true }).click();
    await page.locator('[data-pick-value="New"]').click();
    await page.keyboard.press('Escape');
    await expect(list.locator('[data-board-card="4557"]')).toBeVisible();
    await expect(list.locator('[data-board-card="4551"]')).toBeVisible();
    await expect(list.locator('[data-board-card="4544"]')).toHaveCount(0);

    // Por ano.
    await place.locator('[data-board-filter="year"]').selectOption(String(new Date().getFullYear() - 1));
    await expect(list.locator('[data-board-card="4120"]')).toBeVisible();
    await expect(list.locator('[data-board-card="4557"]')).toHaveCount(0);
    await place.getByRole('button', { name: 'Limpar filtros' }).click();

    // Por pessoa.
    await place.locator('[data-board-filter="people"]').click();
    await page.locator('[data-pick-value="carla.mendes@empresa.com.br"]').click();
    await page.keyboard.press('Escape');
    await expect(list.locator('[data-board-card]')).toHaveCount(2);
    await expect(list.locator('[data-board-card="4540"]')).toBeVisible();
    await expect(list.locator('[data-board-card="4556"]')).toBeVisible();

    // Sem responsável: o atalho troca a pessoa.
    await place.locator('[data-board-filter="nobody"]').click();
    await expect(list.locator('[data-board-card="4540"]')).toHaveCount(0);
    const nobody = await list.locator('[data-board-card]').count();
    expect(nobody).toBeGreaterThan(2);
    await expect(list.locator('[data-nobody]')).toHaveCount(nobody);

    // Dois escolhidos, um responsável, e só vai ao Azure com o Confirmar.
    await list.locator('[data-board-card="4551"]').getByRole('checkbox').click();
    await list.locator('[data-board-card="4552"]').getByRole('checkbox').click();
    await expect(place).toContainText('2 cards escolhidos');
    await place.locator('[data-assign="picked"]').click();
    await page.locator('[data-assign-to="ana.ribeiro@empresa.com.br"]').click();
    const dialog = page.getByRole('dialog', { name: 'Confirmar o responsável' });
    await expect(dialog).toContainText('Ana Ribeiro fica com estes 2 cards');
    await dialog.getByRole('button', { name: 'Confirmar' }).click();
    await expect(page.getByText('Ana Ribeiro ficou com 2 cards.')).toBeVisible();
    await expect(list.locator('[data-board-card="4551"]')).toHaveCount(0);
    await expect(list.locator('[data-board-card="4552"]')).toHaveCount(0);

    const results = await new AxeBuilder({ page }).include('[data-tasks-place="all"]').analyze();
    expect(results.violations).toEqual([]);
  });

  test('cada linha da árvore ganha o tom do tipo do card', async ({ page }) => {
    await page.goto('/#tarefas');
    const initiative = page.locator('[data-tasks-place="board"] li[data-level-row="Initiative"]').first();
    const plain = page.locator('[data-tasks-place="board"] li[data-level-row="Task"]').first();
    await expect(initiative).toBeVisible();
    expect(await initiative.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
    if (await plain.count()) expect(await plain.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  });
});

/** 18/12, João: "deve ter como também filtrar por iniciativa, filtrar por épico, conseguir agrupar também". */
test.describe('Iniciativa e Épico', () => {
  test('nas suas tarefas: filtra por Iniciativa e agrupa a lista', async ({ page }) => {
    await page.goto('/#tarefas');
    const list = page.getByRole('list', { name: 'Lista de tarefas' });
    await expect(list.getByRole('button', { name: /#4521/ })).toBeVisible();
    await page.locator('[data-uppers-pick]').click();
    await page.locator('[data-upper="3002"]').click();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-uppers-pick]')).toContainText('Portal do cliente');
    await expect(list.getByRole('button', { name: /#4521/ })).toHaveCount(0);

    await page.getByRole('button', { name: 'Limpar filtros' }).click();
    await page.locator('label', { has: page.getByRole('radio', { name: 'Lista' }) }).click();
    await page.locator('[data-group-by]').first().selectOption('initiative');
    await expect(list.locator('[data-group="3001"]')).toBeVisible();
    await expect(list.locator('[data-group="3002"]')).toBeVisible();
  });

  test('em Todo o board: filtra por Épico e agrupa por Épico', async ({ page }) => {
    await page.goto('/#tarefas');
    await page.locator('[data-kpi="all"]').click();
    const place = page.locator('[data-tasks-place="all"]');
    const list = place.getByRole('list', { name: 'Cards do board' });
    await expect(list.locator('[data-board-card="4529"]')).toBeVisible();
    await place.locator('[data-uppers-pick]').click();
    await page.locator('[data-upper="3150"]').click();
    await page.keyboard.press('Escape');
    await expect(list.locator('[data-board-card="4533"]')).toBeVisible();
    await expect(list.locator('[data-board-card="4529"]')).toHaveCount(0);

    await place.locator('[data-group-by]').selectOption('epic');
    await expect(list.locator('[data-group="3150"]')).toContainText('Cobrança registrada');
    const results = await new AxeBuilder({ page }).include('[data-tasks-place="all"]').analyze();
    expect(results.violations).toEqual([]);
  });
});
