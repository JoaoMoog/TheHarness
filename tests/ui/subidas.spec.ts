import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/**
 * As subidas numa visão só (18/12): a faixa logo abaixo da esteira, na Sala,
 * abre o quadro em modal (calendário + caminho até produção). O "Subir para
 * homologação" ensaia a junção, confere os testes e tem a fila. Os dois
 * modelos ficam em Agentes › Modelos de IA.
 */

test.describe('subidas', () => {
  test('os indicadores de homologação e da próxima subida, no Dashboard, abrem o quadro com o calendário e as cinco colunas', async ({ page }) => {
    await page.goto('/');
    // A faixa das Subidas virou dois indicadores no alto da Sala (0.109.0).
    const testing = page.locator('[data-kpi="testing"]');
    await expect(testing).toContainText('Em homologação');
    await expect(page.locator('[data-kpi="next"]')).toContainText('Próxima subida');
    await testing.click();
    const dialog = page.getByRole('dialog', { name: 'Subidas' });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('[data-board-day]')).toHaveCount(5);
    await expect(dialog.locator('[data-board-column]')).toHaveCount(5);
    await expect(dialog.locator('[data-board-column="testing"] [data-board-item]').first()).toBeVisible();
    // Cada tarefa da pessoa tem as cinco conferências em ícones.
    await expect(dialog.locator('[data-board-column="testing"] [data-mine] [data-gate]').first()).toBeVisible();
    const results = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
    expect(results.violations.filter((violation) => violation.impact === 'critical' || violation.impact === 'serious')).toEqual([]);
  });

  test('o quadro também fica no alto da Gestão de release', async ({ page }) => {
    await page.goto('/#subidas');
    await expect(page.locator('[data-release-board]')).toBeVisible();
    await expect(page.locator('[data-release-board] [data-desk-lane]')).toHaveCount(4);
  });

  test('subir para homologação: ensaia a junção, confere os testes e entra na fila', async ({ page }) => {
    test.setTimeout(60_000);
    await page.goto('/#tarefa-4521');
    await page.getByRole('button', { name: 'Subir para Homologação' }).click();
    const dialog = page.getByRole('dialog', { name: 'Subir para Homologação' });
    const steps = dialog.locator('[data-homolog-steps]');
    await expect(steps).toBeVisible();
    await steps.getByTestId('rehearse').click();
    await expect(steps.locator('[data-rehearsal="passed"]')).toBeVisible({ timeout: 15_000 });
    await steps.getByTestId('plant-defects').click();
    await expect(steps.locator('[data-defects]')).toContainText(/Pegaram \d+ de \d+/, { timeout: 15_000 });
    await dialog.locator('label', { hasText: 'Entrar na fila' }).click();
    await expect(dialog.getByRole('button', { name: 'Entrar na fila' })).toBeVisible();
    await expect(dialog.getByText('Sobe sozinha na sua vez')).toBeVisible();
  });

  test('dois modelos em Agentes: para código e para o resto', async ({ page }) => {
    await page.goto('/#agentes');
    await page.getByRole('tab', { name: 'Equipe' }).click();
    const roles = page.locator('[data-role-models]');
    await expect(roles).toBeVisible();
    await expect(roles.getByLabel('Para código')).toBeVisible();
    await expect(roles.getByLabel('Para o resto')).toBeVisible();
    await expect(roles.getByLabel('Para o resto').locator('option').first()).toContainText('Haiku');
  });
});
