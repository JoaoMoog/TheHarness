import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/**
 * Agendar subidas (0.103.0): lugar próprio no menu. Escolhe homologação ou
 * produção, a tarefa e um horário da grade; cada horário diz se dá, e
 * "Agendar" abre o modal de sempre já preenchido.
 */

test.describe('agendar subidas', () => {
  test('o menu leva a Agendar subidas; homologação: tarefa, horário livre e o modal de sempre com a hora', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Agendar subidas' }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'Agendar subidas' })).toBeVisible();
    await expect(page.getByTestId('schedule-go')).toBeDisabled();
    const first = page.locator('[data-schedule-task]').filter({ has: page.locator('button[role="checkbox"]:not([disabled])') }).first();
    await first.click();
    await expect(page.locator('[data-schedule-day]')).toHaveCount(5);
    await page.getByTestId('schedule-first-free').click();
    await expect(page.locator('[data-schedule-verdict="free"]')).toContainText('dá para subir');
    const results = await new AxeBuilder({ page }).include('main').analyze();
    expect(results.violations.filter((violation) => violation.impact === 'critical' || violation.impact === 'serious')).toEqual([]);
    await page.getByTestId('schedule-go').click();
    const dialog = page.getByRole('dialog', { name: 'Subir para Homologação' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Dia e hora')).not.toHaveValue('');
  });

  test('produção: horários da noite e quem ainda não pode subir diz por quê', async ({ page }) => {
    await page.goto('/#agendar');
    await page.locator('label', { hasText: 'Produção' }).first().click();
    await expect(page.locator('[data-schedule-candidates]')).toContainText('falta o de acordo');
    await expect(page.locator('[data-schedule-day]').nth(1).locator('[data-slot-state]')).toHaveCount(6);
    await expect(page.locator('[data-schedule-day]').nth(1)).toContainText('22:00');
  });

  test('o "Agendar Subida" de produção e o Mais ações levam para agendar homologação', async ({ page }) => {
    await page.goto('/#sala');
    await page.getByRole('button', { name: 'Mais ações' }).first().click();
    await page.locator('[data-schedule-hml]').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Agendar subidas' })).toBeVisible();
    await expect(page.locator('label', { hasText: 'Homologação' }).first().locator('input')).toBeChecked();
  });
});
