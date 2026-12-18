import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/**
 * O quadro das subidas abre um resumo ao clicar; o agente confere se a
 * subida já está na homologação ou em produção; as branches mortas ficam
 * no fim da tela Subidas e apagar vira pedido em "Para aprovar" (18/12).
 */

test.describe('onde está e branches mortas', () => {
  test('clicar numa subida do quadro abre o resumo, e o agente confere onde ela está', async ({ page }) => {
    await page.goto('/#subidas');
    const item = page.locator('[data-release-board] [data-board-column="testing"] [data-mine] button').first();
    await item.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const reach = dialog.locator('[data-reach]');
    await expect(reach).toBeVisible();
    await reach.getByTestId('check-reach').click();
    await expect(reach.locator('[data-reach-cell="hml"]')).toBeVisible({ timeout: 15_000 });
    await expect(reach.locator('[data-reach-cell="prod"]')).toBeVisible();
    const results = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
    expect(results.violations.filter((violation) => violation.impact === 'critical' || violation.impact === 'serious')).toEqual([]);
  });

  test('procurar branches mortas e pedir para apagar manda para "Para aprovar"', async ({ page }) => {
    await page.goto('/#subidas');
    await page.getByTestId('find-dead-branches').click();
    const panel = page.locator('[data-dead-branches]');
    const first = panel.locator('[data-dead-branch]').first();
    await expect(first).toBeVisible({ timeout: 15_000 });
    await expect(panel.locator('[data-dead-branch="develop"]')).toHaveCount(0);
    await first.getByRole('checkbox').click();
    await panel.getByTestId('ask-delete-branches').first().click();
    await expect(page.getByText('Pedido em "Para aprovar". Nada foi apagado ainda.')).toBeVisible();
    const results = await new AxeBuilder({ page }).include('[data-dead-branches]').analyze();
    expect(results.violations.filter((violation) => violation.impact === 'critical' || violation.impact === 'serious')).toEqual([]);
  });
});
