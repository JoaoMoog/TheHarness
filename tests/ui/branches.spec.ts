import { deskPart } from './tabs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/**
 * O quadro das subidas abre um resumo ao clicar; o agente confere se a
 * subida já está na homologação ou em produção; as branches mortas ficam
 * no fim da tela Subidas e apagar vira pedido em "Para aprovar" (18/12).
 */

test.describe('onde está e branches mortas', () => {
  test('clicar numa subida do quadro mostra o caminho dela, e o agente confere onde ela está', async ({ page }) => {
    await page.goto('/#subidas');
    const item = page.locator('[data-desk-lane="testing"] [data-mine] button').first();
    await item.click();
    const trail = page.locator('[data-desk-trail]');
    await expect(trail).toBeVisible();
    await trail.getByTestId('check-reach').click();
    await expect(trail.locator('[data-reach-cell="hml"]')).toBeVisible({ timeout: 15_000 });
    await expect(trail.locator('[data-reach-cell="prod"]')).toBeVisible();
    const results = await new AxeBuilder({ page }).include('[data-desk-trail]').analyze();
    expect(results.violations.filter((violation) => violation.impact === 'critical' || violation.impact === 'serious')).toEqual([]);
  });

  test('procurar branches mortas e pedir para apagar manda para "Para aprovar"', async ({ page }) => {
    await page.goto('/#subidas');
    await deskPart(page, 'dead');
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
