import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * RTB (18/12, pedido do João): correção de bug, ajuste simples, coisa
 * temporária fica sempre do mesmo jeito no board: Iniciativa › Épico de RTB ›
 * uma Feature por assunto › as histórias (desenvolvimento, validação,
 * homologação). O Maestro reaproveita a Feature de RTB do assunto, ou propõe
 * uma nova dentro do Épico de RTB, e mostra no modal como vai ficar.
 */

async function draftFrom(page: Page, said: string) {
  await page.goto('/');
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').first().fill(said);
  await page.getByRole('option', { name: /Montar o card para conferir/ }).click();
  const review = page.getByRole('dialog', { name: 'Confira antes de criar' });
  await expect(review).toContainText('Montado pelo Copilot');
  return review;
}

test.describe('RTB no lugar certo', () => {
  test('correção sem Feature do assunto: Feature "RTB: ..." nova no Épico de RTB, com a homologação dentro, e o desenho de como fica', async ({ page }) => {
    const review = await draftFrom(page, 'registra uma atividade para mim de erro no boleto vencido');
    const cards = review.locator('[data-spoken-card]');
    await expect(cards).toHaveCount(3);
    await expect(cards.first().getByRole('textbox', { name: 'Título' })).toHaveValue('RTB: erro no boleto vencido');
    await expect(cards.first().getByTestId('spoken-proposed')).toBeVisible();
    await expect(cards.first().getByTestId('spoken-parent')).toHaveAttribute('data-parent', 'c:7112');
    await expect(cards.nth(1).getByTestId('spoken-parent')).toHaveAttribute('data-parent', 'd:c1');
    await expect(cards.nth(2).getByRole('textbox', { name: 'Título' })).toHaveValue('Validar e homologar: erro no boleto vencido');
    await expect(cards.nth(2).getByTestId('spoken-parent')).toHaveAttribute('data-parent', 'd:c1');

    // O desenho: Iniciativa › Épico de RTB (já existe) › Feature nova › os dois cards novos.
    const plan = review.getByTestId('spoken-structure');
    await expect(plan).toBeVisible();
    const initiative = plan.locator('[data-plan-node="c:7100"]');
    await expect(initiative).toContainText('Pagamentos instantâneos 2027');
    const epic = initiative.locator('[data-plan-node="c:7112"]');
    await expect(epic).toContainText('RTB Pagamentos');
    const feature = epic.locator('[data-plan-node="d:c1"]');
    await expect(feature).toContainText('Novo');
    await expect(feature.locator('[data-plan-node="d:c2"]')).toContainText('Erro no boleto vencido');
    await expect(feature.locator('[data-plan-node="d:c3"]')).toContainText('Validar e homologar');

    // Tirar a Feature nova solta os de dentro: o desenho acompanha.
    await review.getByRole('button', { name: 'Tirar este card: Card 1' }).click();
    await expect(review.locator('[data-spoken-card]')).toHaveCount(2);
    await expect(plan.locator('[data-plan-node="c:7112"]')).toHaveCount(0);
    // Pedir de novo uma Feature nova: ela nasce no Épico de RTB, com o nome no padrão.
    const loose = review.locator('[data-spoken-card]').first();
    await expect(loose.getByTestId('spoken-parent-rtb')).toBeVisible();
    await loose.getByRole('button', { name: /Feature nova em RTB Pagamentos/ }).click();
    await expect(review.locator('[data-spoken-card]')).toHaveCount(3);
    await expect(review.locator('[data-spoken-card]').first().getByRole('textbox', { name: 'Título' })).toHaveValue('RTB: erro no boleto vencido');
    await expect(review.locator('[data-spoken-card]').first().getByTestId('spoken-parent')).toHaveAttribute('data-parent', 'c:7112');

    const results = await new AxeBuilder({ page }).include('[data-testid="spoken-structure"]').analyze();
    expect(results.violations).toEqual([]);
  });

  test('correção de um assunto que já tem Feature de RTB: reaproveita, com o selo RTB', async ({ page }) => {
    const review = await draftFrom(page, 'registra uma atividade para mim de bug no fluxo de pagamentos');
    const cards = review.locator('[data-spoken-card]');
    await expect(cards).toHaveCount(1);
    const parent = cards.first().getByTestId('spoken-parent');
    await expect(parent).toHaveAttribute('data-parent', 'c:7124');
    await expect(parent.getByTestId('spoken-parent-rtb')).toBeVisible();
    await expect(review.getByTestId('spoken-structure').locator('[data-plan-node="c:7124"]')).toContainText('RTB');
  });
});
