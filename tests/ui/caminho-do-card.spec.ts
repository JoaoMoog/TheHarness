import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/**
 * "Caminho do card" (0.87.0): o card ligado de ponta a ponta, num modal de
 * ícones (card, código, PR, pipeline, homologação, Subida, produção, horas,
 * fechado). O que sai para o Azure espera em "Para aprovar". Trabalho feito
 * fora do Maestro sem card aparece em "Isso é de qual card?", e a execução de
 * pipeline rodada direto no Azure mostra o card dela.
 */

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-17T13:00:00Z') });
});

test.describe('caminho do card', () => {
  test('o modal mostra as etapas e manda as ligações para aprovar', async ({ page }) => {
    await page.goto('/#tarefa-4521');
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await page.getByTestId('trail-open').first().click();
    const dialog = page.getByRole('dialog').filter({ has: page.getByTestId('trail') });
    await expect(dialog.getByTestId('trail-steps').locator('[data-step]')).toHaveCount(9);
    await expect(dialog.locator('[data-step="card"]')).toHaveAttribute('data-state', 'done');

    await dialog.locator('[data-step="pipeline"]').click();
    await expect(dialog.locator('[data-step="pipeline"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog.getByTestId('trail-detail')).toBeVisible();

    await dialog.getByTestId('trail-azure').click();
    await expect(page.getByText(/em Para aprovar\./).first()).toBeVisible();
  });

  test('fechar o card vira um lote em Para aprovar', async ({ page }) => {
    await page.goto('/#tarefa-4521');
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await page.getByTestId('trail-open').first().click();
    await page.getByTestId('trail-close').click();
    const close = page.getByRole('dialog').filter({ has: page.getByTestId('close-card') });
    await expect(close).toBeVisible();
    await close.getByTestId('close-card-send').click();
    await expect(page.getByText(/em Para aprovar\./).first()).toBeVisible();

    await page.locator('[data-alerts-button]').click();
    const inbox = page.getByRole('dialog').filter({ hasText: 'Para aprovar' });
    await expect(inbox.locator('[data-approval-batch]').first()).toContainText('Fechar #4521');
  });

  test('o trabalho sem card pergunta "de qual card?" e some ao responder', async ({ page }) => {
    await page.goto('/#tarefas');
    // Na tela Tarefas, o trabalho sem card é um dos lugares do alto (0.109.0): o indicador abre a lista em modal.
    const tile = page.locator('[data-kpi="loose-links"]');
    await expect(tile).toContainText('1');
    await tile.click();
    const dialog = page.getByRole('dialog').filter({ has: page.getByTestId('loose-links') });
    const row = dialog.getByTestId('loose-link').filter({ hasText: 'fix/filtro-do-extrato' });
    await expect(row).toBeVisible();
    await row.getByTestId('loose-link-ignore').click();
    await expect(row).toHaveCount(0);
  });

  test('a execução rodada no Azure mostra o card e Rodar sugere o card', async ({ page }) => {
    await page.goto('/#pipeline-portal-api');
    const dialog = page.getByRole('dialog').first();
    await expect(dialog.getByTestId('run-card-chip').first()).toContainText('#4521');
    await dialog.getByRole('button', { name: 'Rodar' }).first().click();
    await expect(page.getByTestId('run-card')).toBeVisible();
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`o modal passa no axe (${theme})`, async ({ page }) => {
      await page.addInitScript((value) => localStorage.setItem('harness-theme', value), theme);
      await page.goto('/#tarefa-4521');
      await page.getByRole('heading', { level: 1 }).first().waitFor();
      await page.getByTestId('trail-open').first().click();
      await page.getByTestId('trail').waitFor();
      const result = await new AxeBuilder({ page }).include('[data-testid="trail"]').analyze();
      expect(result.violations.map((each) => `${each.id}: ${each.nodes.length}`)).toEqual([]);
    });
  }
});
