import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { openTab } from './tabs';

/**
 * "Tempo real" (0.83.0): as sessões do VS Code, os commits e as pipelines
 * viram blocos de trabalho por tarefa, só no horário de trabalho. A aba
 * Detalhes mostra a linha do dia; "Lançar as horas de hoje" monta o lote em
 * "Para aprovar" (nada vai ao card sem aprovação). O relógio fica às 17 h de
 * uma quarta, para as sessões de mentira caírem no dia de trabalho.
 */

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-16T20:00:00Z') });
});

test.describe('tempo real', () => {
  test('a tarefa mostra a linha do dia e o lote vai para Para aprovar', async ({ page }) => {
    await page.goto('/#tarefa-4521');
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await openTab(page, 'Detalhes');
    const panel = page.getByTestId('task-real-time');
    await expect(panel).toContainText(/h hoje/);
    await expect(panel).toContainText('Sessão no VS Code');
    await expect(panel.getByRole('img', { name: /Linha do dia de trabalho/ })).toBeVisible();
    await expect(panel).toContainText(/lançadas/);

    await panel.getByRole('button', { name: 'Lançar as horas de hoje' }).click();
    await expect(page.getByText(/em Para aprovar\./).first()).toBeVisible();

    await page.locator('[data-alerts-button]').click();
    const inbox = page.getByRole('dialog').filter({ hasText: 'Para aprovar' });
    await expect(inbox.locator('[data-approval-batch]').first()).toContainText('Horas de 16/12');
    await expect(inbox).toContainText(/Lançar \d+(,5)? h de 16\/12 no/);
  });

  test('o modal das sessões resume o dia', async ({ page }) => {
    await page.goto('/#sala');
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await page.getByTestId('sessions-notice').first().getByRole('button', { name: 'Ver sessões' }).click();
    const dialog = page.getByRole('dialog', { name: 'Sessões do VS Code' });
    await expect(dialog.getByTestId('real-time-summary')).toContainText(/Tempo real de hoje: .* h em/);
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`sem problemas de acessibilidade (${theme})`, async ({ page }) => {
      await page.addInitScript((choice) => localStorage.setItem('harness-theme', choice), theme);
      await page.goto('/#tarefa-4521');
      await page.getByRole('heading', { level: 1 }).first().waitFor();
      await openTab(page, 'Detalhes');
      await page.getByTestId('task-real-time').waitFor();
      const result = await new AxeBuilder({ page }).include('[data-testid="task-real-time"]').analyze();
      expect(result.violations.map((each) => `${each.id}: ${each.nodes.length}`)).toEqual([]);
    });
  }
});
