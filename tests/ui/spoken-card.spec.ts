import { expect, test } from '@playwright/test';

/**
 * "Criar card falando" (0.52.0): o microfone da Sala (ou a tecla M) abre um
 * modal; o que foi dito (aqui, escrito: no navegador não há microfone de
 * verdade) vira o rascunho dos cards, a pessoa confere e só o "Criar" manda
 * para o Azure. O app de exemplo usa uma IA e um Azure de mentira.
 */

test.describe('criar card falando', () => {
  test('o microfone mora no "Novo pedido ou card": o que foi dito entra no texto e "Criar card no Azure" monta o rascunho', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    // Na Sala não há botão solto: o microfone fica dentro do "Novo pedido ou card".
    await expect(page.getByRole('button', { name: 'Criar card falando' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Novo pedido ou card' }).first().click();
    const capture = page.getByRole('dialog', { name: 'Novo pedido ou card' });
    await capture.getByRole('button', { name: 'Falar' }).click();
    // O microfone de mentira do navegador "ouve" uma frase; ela entra no texto.
    await expect(capture.getByRole('textbox')).toHaveValue(/Parei na validação do valor/, { timeout: 15_000 });
    await capture.getByRole('button', { name: 'Criar card no Azure' }).click();
    const review = page.getByRole('dialog', { name: 'Confira antes de criar' });
    await expect(review).toContainText('Você disse: “Parei na validação do valor');
    await expect(review.locator('[data-spoken-card]')).toHaveCount(1);
    // Falar de novo volta a ouvir.
    await review.getByRole('button', { name: 'Falar de novo' }).click();
    await expect(page.getByRole('dialog', { name: 'Criar card falando' })).toBeVisible();
  });

  test('a tecla M abre o "Novo pedido ou card" já ouvindo; pela busca, dois cards, o segundo dentro do primeiro', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await page.keyboard.press('m');
    const capture = page.getByRole('dialog', { name: 'Novo pedido ou card' });
    await expect(capture.getByText('Ouvindo…')).toBeVisible();
    await expect(capture.getByRole('textbox')).toHaveValue(/Parei na validação/, { timeout: 15_000 });
    await page.keyboard.press('Escape');
    await expect(capture).toHaveCount(0);

    await page.keyboard.press('Control+k');
    await page.getByRole('combobox').first().fill('registra uma atividade para mim de criação de aprovação e outra de aviso por e-mail');
    await page.getByRole('option', { name: /Montar o card para conferir/ }).click();

    const review = page.getByRole('dialog', { name: 'Confira antes de criar' });
    await expect(review).toContainText('Montado pelo Copilot');
    const cards = review.locator('[data-spoken-card]');
    await expect(cards).toHaveCount(2);
    await expect(cards.first().getByRole('textbox', { name: 'Título' })).toHaveValue('Criação de aprovação');
    await expect(cards.nth(1).getByRole('combobox', { name: 'Tipo' })).toHaveValue('User Story');
    await cards.nth(1).getByRole('button', { name: 'Card 1: Criação de aprovação' }).click();
    await expect(cards.nth(1).getByTestId('spoken-parent')).toHaveAttribute('data-parent', 'd:c1');
    await review.getByRole('button', { name: 'Criar 2 cards no Azure' }).click();

    // Cada card leva as tarefas de dentro (Task): criar leva mais um pouco.
    const done = page.getByRole('dialog', { name: '2 cards criados' });
    await expect(done).toBeVisible({ timeout: 20_000 });
    await expect(done.getByRole('link', { name: /^#\d+ Criação de aprovação/ })).toHaveAttribute('href', /_workitems\/edit\/\d+/);
    await expect(done.getByRole('link', { name: /Aviso por e-mail/ })).toBeVisible();
    await done.getByText('Fechar', { exact: true }).click();
    await expect(done).toHaveCount(0);
  });

  test('um bug: o tipo vem certo; tirar um card e mudar o título antes de criar', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox').first().fill('cria um bug: o boleto não gera juros e outro de tela de login');
    await page.getByRole('option', { name: /Montar o card para conferir/ }).click();
    const review = page.getByRole('dialog', { name: 'Confira antes de criar' });
    const cards = review.locator('[data-spoken-card]');
    await expect(cards).toHaveCount(2);
    await expect(cards.first().getByRole('combobox', { name: 'Tipo' })).toHaveValue('Bug');
    await cards
      .nth(1)
      .getByRole('button', { name: /Tirar este card/ })
      .click();
    await expect(cards).toHaveCount(1);
    await cards.first().getByRole('textbox', { name: 'Título' }).fill('Boleto sem juros');
    await review.getByRole('button', { name: 'Criar o card no Azure' }).click();
    await expect(page.getByRole('dialog', { name: 'Card criado' })).toContainText('Boleto sem juros');
  });

  test('no celular, o modal cabe sem rolar para o lado', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox').first().fill('registra uma atividade para mim de criação de aprovação');
    await page.getByRole('option', { name: /Montar o card para conferir/ }).click();
    await expect(page.getByRole('dialog', { name: 'Confira antes de criar' })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('pela busca (Ctrl K): "registra uma atividade..." abre o rascunho já montado', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox').first().fill('registra uma atividade para mim de criação de aprovação');
    await page.getByRole('option', { name: /Montar o card para conferir/ }).click();
    const review = page.getByRole('dialog', { name: 'Confira antes de criar' });
    await expect(review).toBeVisible();
    await expect(review.locator('[data-spoken-card]').first().getByRole('textbox', { name: 'Título' })).toHaveValue('Criação de aprovação');
  });
});
