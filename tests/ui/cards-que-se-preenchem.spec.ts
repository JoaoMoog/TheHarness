import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/**
 * Cards que chegam prontos (0.90.0): no "Criar card", o agente procura (board,
 * pedidos, código, banco, logs, histórico) e o rascunho já vem com quem pediu,
 * prazo, prioridade, tarefas de dentro e perguntas. Pedidos, sessões grandes e
 * reuniões viram rascunhos em "Para aprovar". O exemplo usa IA e Azure de mentira.
 */

async function openDraft(page: import('@playwright/test').Page, said: string): Promise<import('@playwright/test').Locator> {
  await page.goto('/');
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').first().fill(said);
  await page.getByRole('option', { name: /Montar o card para conferir/ }).click();
  const review = page.getByRole('dialog', { name: 'Confira antes de criar' });
  await expect(review).toBeVisible();
  return review;
}

test.describe('cards que se preenchem', () => {
  test('o agente procura: já existe, onde mexer e horas das parecidas', async ({ page }) => {
    const review = await openDraft(page, 'registra uma atividade de extrato mensal em PDF');
    const panel = review.getByTestId('agent-research');
    await expect(panel).toBeVisible();
    await expect(panel.locator('[data-source="board"]')).toHaveAttribute('data-state', 'found', { timeout: 15_000 });
    await expect(panel.getByTestId('agent-similar')).toContainText('#5140');
    // "Fica dentro dele": o parecido aberto vira o pai do card.
    await panel.getByRole('button', { name: 'Fica dentro dele: #5140' }).click();
    await expect(review.locator('[data-spoken-card]').first().getByRole('combobox', { name: 'Fica dentro de' })).toHaveValue('c:5140');
  });

  test('o rascunho vem com prioridade, tarefas de dentro e pergunta; criar leva as tarefas como filhas', async ({ page }) => {
    const review = await openDraft(page, 'registra uma atividade de criação de aprovação');
    const card = review.locator('[data-spoken-card]').first();
    await expect(card.getByRole('combobox', { name: 'Prioridade' })).toHaveValue('2');
    await expect(card.getByTestId('spoken-tasks')).toContainText('Tarefas de dentro (2)');
    const questions = card.getByTestId('spoken-questions');
    await expect(questions).toContainText('Precisa estar pronto para quando?');
    await questions.getByRole('button', { name: 'Esta semana' }).click();
    await expect(questions.getByRole('button', { name: 'Esta semana' })).toHaveAttribute('aria-pressed', 'true');
    await review.getByRole('button', { name: 'Criar o card no Azure' }).click();
    const done = page.getByRole('dialog', { name: 'Card criado' });
    await expect(done.locator('[data-child="true"]')).toHaveCount(2);
  });

  test('pedidos e reuniões viram rascunhos em "Para aprovar"; abrir leva ao modal', async ({ page }) => {
    await page.goto('/?cenario=rascunhos');
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await page.locator('[data-alerts-button]').click();
    const inbox = page.getByRole('dialog').filter({ hasText: 'Para aprovar' });
    const batch = inbox.locator('[data-approval-batch^="rascunhos-"]').first();
    await expect(batch).toContainText('Rascunhos de card ·', { timeout: 20_000 });
    await inbox.getByRole('button', { name: /^Abrir para mexer: / }).first().click();
    await expect(page.getByRole('dialog', { name: 'Confira antes de criar' })).toBeVisible();
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`o modal com a busca passa no axe (${theme})`, async ({ page }) => {
      await page.addInitScript((value) => localStorage.setItem('harness-theme', value), theme);
      const review = await openDraft(page, 'registra uma atividade de extrato mensal em PDF');
      await expect(review.getByTestId('agent-research').locator('[data-source="history"]')).not.toHaveAttribute('data-state', 'running', { timeout: 15_000 });
      const result = await new AxeBuilder({ page }).include('[role="dialog"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(result.violations.map((each) => `${each.id}: ${each.nodes.map((node) => node.target.join(' ')).join(', ')}`)).toEqual([]);
    });
  }
});
