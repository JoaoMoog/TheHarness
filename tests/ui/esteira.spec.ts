import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

/**
 * A esteira (18/12): em Tarefas › Várias a pessoa escolhe algumas tarefas e
 * põe na esteira; cada uma anda na sua pista, com o mascote da vez parado na
 * estação. O envio espera o ok; a dev é conferida; a homologação fica com o
 * botão de sempre. A esteira aparece na Sala e em Tarefas, sem tela nova.
 */

async function putTwoOnLane(page: Page): Promise<string[]> {
  await page.goto('/#tarefas');
  await page.locator('[data-pick-toggle]').click();
  const boxes = page.locator('[data-pick-task]');
  await expect(boxes.first()).toBeVisible();
  const ids = [await boxes.nth(0).getAttribute('data-pick-task'), await boxes.nth(1).getAttribute('data-pick-task')] as string[];
  await boxes.nth(0).click();
  await boxes.nth(1).click();
  await expect(page.locator('[data-pick-bar]')).toContainText('2 escolhidas');
  await page.locator('[data-pick-send]').click();
  const dialog = page.getByRole('dialog', { name: 'Pôr 2 tarefas na esteira' });
  await expect(dialog.locator('svg[data-mascot]')).toHaveCount(6);
  await expect(dialog.locator('[data-esteira-model]')).toContainText('Copilot Fusion High (padrão)');
  await dialog.locator('[data-esteira-start]').click();
  await expect(dialog).toHaveCount(0);
  // Postas na esteira, a escolha termina sozinha.
  await expect(page.locator('[data-pick-toggle]')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[data-pick-bar]')).toHaveCount(0);
  return ids;
}

const laneOf = (page: Page, id: string): Locator => page.locator(`[data-esteira] [data-lane="${id}"]`);

test.describe('esteira', () => {
  test('escolhe várias, elas andam juntas e param no seu ok; o ok envia, a dev é conferida e a homologação espera', async ({ page }) => {
    test.setTimeout(120_000);
    const [first, second] = await putTwoOnLane(page);
    const board = page.locator('[data-esteira]');
    await expect(board).toBeVisible();
    await expect(laneOf(page, first!)).toBeVisible();
    await expect(laneOf(page, second!)).toBeVisible();
    // O mascote fica parado na estação da vez.
    await expect(laneOf(page, first!).locator('[data-station-look="here"] svg[data-mascot]')).toHaveCount(1);

    // Planejar e codificar sozinhos; o envio espera a mãozinha (a sua vez).
    await expect(laneOf(page, first!)).toHaveAttribute('data-station', 'send', { timeout: 60_000 });
    await expect(laneOf(page, first!)).toHaveAttribute('data-lane-status', 'waiting');
    await expect(board.locator('[data-esteira-count="needs-me"]')).toBeVisible();

    // O ok pela própria pista.
    await laneOf(page, first!).locator('[data-lane-action="send"]').click();
    // Sem o endereço da dev, a pista pede, ali mesmo.
    await expect(laneOf(page, first!).locator('[data-dev-address]')).toBeVisible({ timeout: 60_000 });
    await laneOf(page, first!).locator('[data-dev-address]').fill('https://dev.portal.exemplo');
    await laneOf(page, first!).locator('[data-dev-address]').press('Enter');
    await expect(laneOf(page, first!)).toHaveAttribute('data-station', 'staging', { timeout: 60_000 });
    await expect(laneOf(page, first!).locator('[data-dev-test="pass"]')).toBeVisible();
    await laneOf(page, first!).locator('[data-lane-action="staging"]').click();
    await expect(page.getByRole('dialog').first()).toBeVisible();
    await page.keyboard.press('Escape');

    // A Sala mostra a mesma esteira.
    await page.goto('/#sala');
    await expect(page.locator('[data-esteira]')).toBeVisible();
    await expect(laneOf(page, second!)).toBeVisible();
  });

  test('tirar da esteira; o envio também aparece em "Para aprovar"', async ({ page }) => {
    test.setTimeout(90_000);
    const [first, second] = await putTwoOnLane(page);
    await expect(laneOf(page, second!)).toHaveAttribute('data-station', 'send', { timeout: 60_000 });
    await page.locator('[data-alerts-button]').click();
    const box = page.getByRole('dialog', { name: 'Caixa do Maestro' });
    await expect(box).toContainText('Esteira');
    await page.keyboard.press('Escape');
    await laneOf(page, first!).locator('[data-lane-more]').click();
    await page.locator('[data-lane-stop]').click();
    await expect(laneOf(page, first!)).toHaveCount(0);
  });

  test('a esteira passa na acessibilidade, no claro e no escuro', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const [first] = await putTwoOnLane(page);
    await expect(laneOf(page, first!)).toHaveAttribute('data-station', 'send', { timeout: 60_000 });
    for (const theme of ['claro', 'escuro']) {
      await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value === 'escuro' ? 'dark' : 'light'), theme);
      const result = await new AxeBuilder({ page }).include('[data-esteira]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect(result.violations.map((violation) => `${theme} ${violation.id}: ${violation.nodes[0]?.target.join(' ')}`)).toEqual([]);
    }
  });
});
