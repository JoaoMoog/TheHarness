import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/**
 * "Sessões do VS Code" (0.76.0): o Maestro lê as sessões do Copilot (chat,
 * modo agente, Copilot CLI) e liga cada uma a repositório, branch, commits,
 * card e pedido do Teams. Uma sessão grande sem card aparece numa faixa em
 * Minhas tarefas; criar o card abre o rascunho de sempre, e registrar no card
 * pede aprovação. O exemplo tem cinco sessões de mentira.
 */

test.describe('sessões do VS Code', () => {
  test('a faixa abre nas grandes sem card; "não precisa" tira da lista; criar card abre o rascunho', async ({ page }) => {
    await page.goto('/#sala');
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    const notice = page.getByTestId('sessions-notice').first();
    await expect(notice).toContainText('2 sessões grandes do VS Code sem card');
    await notice.getByRole('button', { name: 'Ver sessões' }).click();

    const dialog = page.getByRole('dialog', { name: 'Sessões do VS Code' });
    await expect(dialog.locator('[data-session]')).toHaveCount(2);
    const estornos = dialog.locator('[data-session="sessao-estornos"]');
    await expect(estornos).toContainText('Trabalho grande');
    await expect(estornos).toContainText('portal-conciliacao');
    await expect(estornos).toContainText('3 commits');
    await expect(estornos).toContainText('Parece o pedido de Marina Duarte');

    // "Não precisa de card": a do aprovador sai das grandes.
    await dialog.locator('[data-session="sessao-cliente-http"]').getByRole('button', { name: 'Não precisa de card' }).click();
    await expect(dialog.locator('[data-session]')).toHaveCount(1);

    // Os detalhes: o que foi pedido e os commits.
    await estornos.getByText('Ver o que foi pedido').click();
    await expect(estornos).toContainText('Inclui os estornos no relatório');
    // Só o texto do pedido, com as linhas de verdade: sem "\\n" escrito nem o anexo que o VS Code guarda junto.
    const prompt = estornos.locator('[data-prompt]').nth(1);
    await expect(prompt).toContainText('Inclui os estornos no relatório de RelatorioMensal.cs:');
    await expect(prompt).not.toContainText('\\n');
    await expect(prompt).not.toContainText('attachment');
    expect(await prompt.evaluate((element) => element.textContent)).toContain('\n- cada um numa linha\n- desconta do total');
    await expect(estornos).toContainText('a41c9e0');

    // Criar card: o rascunho de sempre, com o título da sessão.
    await estornos.getByRole('button', { name: 'Criar card' }).click();
    const draft = page.getByRole('dialog', { name: 'Confira antes de criar' });
    await expect(draft).toBeVisible();
    await expect(draft.getByLabel('Título')).toHaveValue(/Estornos no relatório mensal/);
    // A IA escreve o card completo, no padrão do board (0.78.0): descrição em partes, andamento, tags, sprint, datas e esforço.
    await expect(draft.getByLabel('O que foi pedido')).not.toHaveValue('');
    await expect(draft.getByLabel('O que foi feito')).toHaveValue(/commits/);
    await expect(draft.getByLabel(/^Andamento/)).toHaveValue('80');
    await expect(draft.getByLabel('Tags')).toHaveValue('Pagamentos');
    await expect(draft.getByLabel('Sprint')).toHaveValue(/Sprint 42$/);
    await expect(draft.getByLabel('Story Points')).toHaveValue('3');
    await expect(draft.getByLabel('Início')).not.toHaveValue('');
    await expect(draft.getByTestId('spoken-pattern')).toContainText('Value Area: Business');
    await expect(draft.getByTestId('spoken-pattern')).toContainText('Sistema: Pagamentos');
    // O lugar certo (0.80.0): o sistema do repositório da sessão, a Feature do board que combina, andamento e horas pelo que foi feito.
    await expect(draft.getByLabel('Sistema')).toHaveValue('portal');
    await expect(draft.getByLabel('Fica dentro de')).toHaveValue('c:7120');
    await expect(draft.getByLabel('Fica dentro de').locator('optgroup').first()).toHaveAttribute('label', /Que servem para/);
    await expect(draft.getByLabel('Tempo estimado (horas)')).toHaveValue('14');
    await expect(draft.getByText(/Faltam cerca de/)).toBeVisible();
  });

  test('o sistema sai do repositório; trocar refaz o card; o "Fica dentro de" filtra por Épico e por busca', async ({ page }) => {
    await page.goto('/#sala');
    await page.getByTestId('sessions-notice').first().getByRole('button', { name: 'Ver sessões' }).click();
    await page.getByRole('dialog', { name: 'Sessões do VS Code' }).locator('[data-session="sessao-cliente-http"]').getByRole('button', { name: 'Criar card' }).click();
    const draft = page.getByRole('dialog', { name: 'Confira antes de criar' });
    // A sessão mexeu no approver-api: o card vai para o Approver, e a tela diz por quê.
    await expect(draft.getByLabel('Sistema')).toHaveValue('approver');
    await expect(draft.getByTestId('spoken-goes')).toContainText('Gestão de Demandas');
    await expect(draft.getByTestId('spoken-goes')).toContainText('Approver');
    await expect(draft.getByTestId('spoken-system-why')).toContainText('Pelo repositório approver-api');

    // Trocar o sistema refaz o rascunho para o board dele.
    await draft.getByLabel('Sistema').selectOption('portal');
    await expect(draft.getByTestId('spoken-system-why')).toContainText('Refeito para este sistema');
    await expect(draft.getByTestId('spoken-goes')).toContainText('Pagamentos');

    // O filtro do "Fica dentro de": por Épico e por busca.
    const card = draft.locator('[data-spoken-card]').last();
    const filters = card.getByTestId('spoken-parent-filters');
    await expect(filters).toBeVisible();
    await filters.getByLabel('Buscar por número ou nome').fill('7120');
    await expect(card.getByText(/1 card com esse filtro/)).toBeVisible();
    await filters.getByLabel('Buscar por número ou nome').fill('');
    const scope = filters.getByLabel('Filtrar por Iniciativa ou Épico');
    const firstScope = await scope.locator('option').nth(1).getAttribute('value');
    await scope.selectOption(firstScope!);
    await expect(card.getByText(/cards? com esse filtro|Nenhum card com esse filtro/)).toBeVisible();
    await scope.selectOption('');

    // A busca vai também ao Azure: um Épico de fora da área do time aparece pelo nome, com a Feature dele.
    await filters.getByLabel('Buscar por número ou nome').fill('open finance');
    await expect(card.getByLabel('Fica dentro de').locator('option[value="c:6911"]')).toHaveCount(1);
    await card.getByLabel('Fica dentro de').selectOption('c:6911');
    await expect(card.getByLabel('Fica dentro de')).toHaveValue('c:6911');
  });

  test('sem uma Feature que sirva, a IA propõe uma nova, e o card fica dentro dela', async ({ page }) => {
    await page.goto('/#sala');
    await page.getByTestId('sessions-notice').first().getByRole('button', { name: 'Ver sessões' }).click();
    await page.getByRole('dialog', { name: 'Sessões do VS Code' }).locator('[data-session="sessao-cliente-http"]').getByRole('button', { name: 'Criar card' }).click();
    const draft = page.getByRole('dialog', { name: 'Confira antes de criar' });
    await expect(draft.getByTestId('spoken-proposed')).toBeVisible();
    const cards = draft.locator('[data-spoken-card]');
    await expect(cards).toHaveCount(2);
    await expect(cards.nth(0).getByLabel('Tipo')).toHaveValue('Feature');
    await expect(cards.nth(1).getByLabel('Fica dentro de')).toHaveValue('d:c1');
  });

  test('todas as sessões: ligadas pelo card e pela branch, e registrar no card com aprovação', async ({ page }) => {
    await page.goto('/#sala');
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await page.getByTestId('sessions-notice').first().getByRole('button', { name: 'Ver sessões' }).click();
    const dialog = page.getByRole('dialog', { name: 'Sessões do VS Code' });
    await dialog.locator('label', { has: page.getByRole('radio', { name: 'Com card' }) }).click();
    const limite = dialog.locator('[data-session="sessao-limite-noite"]');
    await expect(limite).toContainText('#4521');
    await expect(limite).toContainText('citou o número do card');
    await expect(dialog.locator('[data-session="sessao-segunda-via"]')).toContainText('pela branch');

    await limite.getByRole('button', { name: 'Registrar no card' }).click();
    await expect(limite).toContainText('Sessão do GitHub Copilot no VS Code');
    await limite.getByRole('button', { name: 'Deixar para aprovar' }).click();
    await expect(page.getByText('O comentário espera a sua aprovação')).toBeVisible();
  });

  test('na tarefa: as sessões ligadas a ela', async ({ page }) => {
    await page.goto('/#tarefa-4521');
    await page.getByRole('tab', { name: /Detalhes/ }).click();
    const panel = page.getByTestId('task-sessions');
    await expect(panel).toContainText('Limite da noite no PIX');
    await expect(panel).toContainText('2 commits');
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`acessível no tema ${theme === 'light' ? 'claro' : 'escuro'}: o card completo para conferir`, async ({ page }) => {
      await page.addInitScript((choice) => localStorage.setItem('harness-theme', choice), theme);
      await page.goto('/#sala');
      await page.getByTestId('sessions-notice').first().getByRole('button', { name: 'Ver sessões' }).click();
      await page.getByRole('dialog', { name: 'Sessões do VS Code' }).locator('[data-session="sessao-estornos"]').getByRole('button', { name: 'Criar card' }).click();
      const draft = page.getByRole('dialog', { name: 'Confira antes de criar' });
      await expect(draft.getByTestId('spoken-planning')).toBeVisible();
      await page.waitForTimeout(400);
      const result = await new AxeBuilder({ page }).include('[role="dialog"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(result.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).slice(0, 3).join(', ')}`)).toEqual([]);
    });

    test(`acessível no tema ${theme === 'light' ? 'claro' : 'escuro'}: o modal aberto, com os detalhes`, async ({ page }) => {
      await page.addInitScript((choice) => localStorage.setItem('harness-theme', choice), theme);
      await page.goto('/#sala');
      await page.getByTestId('sessions-notice').first().getByRole('button', { name: 'Ver sessões' }).click();
      const dialog = page.getByRole('dialog', { name: 'Sessões do VS Code' });
      await dialog.locator('[data-session="sessao-estornos"]').getByText('Ver o que foi pedido').click();
      await page.waitForTimeout(400);
      const result = await new AxeBuilder({ page }).include('[role="dialog"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(result.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).slice(0, 3).join(', ')}`)).toEqual([]);
    });
  }
});
