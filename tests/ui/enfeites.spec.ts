import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/**
 * Os enfeites (18/12): em Ajustes escolhe-se Nenhum, Natal ou Agentes. O Natal
 * põe neve por baixo das telas, luzinhas e gorro; os Agentes passam pelo pé da
 * tela. Nada disso recebe clique nem é lido pelo leitor de tela.
 */

test.describe('enfeites', () => {
  test('em dezembro, sem escolha guardada, o app abre com o Natal', async ({ page }) => {
    await page.addInitScript(() => localStorage.removeItem('maestro-enfeites'));
    await page.clock.install({ time: new Date('2026-12-18T13:00:00Z') });
    await page.clock.resume();
    await page.goto('/#sala');
    await expect(page.locator('html')).toHaveAttribute('data-festive', 'natal');
    await expect(page.locator('[data-festive-snow] .festive-flake').first()).toBeAttached();
    await expect(page.locator('header [data-festive-garland]')).toBeVisible();
  });

  test('em Ajustes troca entre Natal, Agentes e Nenhum, e a escolha fica guardada', async ({ page }) => {
    await page.goto('/#ajustes');
    const group = page.getByRole('group', { name: 'Enfeites do app' });
    await group.getByText('Natal', { exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-festive', 'natal');
    await expect(page.getByText(/Neve caindo por baixo das telas/)).toBeVisible();
    await expect(page.locator('[data-festive-snow]')).toBeAttached();

    await group.getByText('Agentes', { exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-festive', 'agents');
    await expect(page.locator('[data-festive-snow]')).toHaveCount(0);
    // A primeira cena vem logo, e some sozinha.
    await expect(page.locator('[data-festive-parade] svg[data-mascot]').first()).toBeAttached({ timeout: 8_000 });
    await expect(page.locator('[data-festive-parade]')).toHaveAttribute('aria-hidden', 'true');

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-festive', 'agents');

    await page.getByRole('group', { name: 'Enfeites do app' }).getByText('Nenhum', { exact: true }).click();
    await expect(page.locator('html')).not.toHaveAttribute('data-festive', /.+/);
    await expect(page.locator('[data-festive-parade]')).toHaveCount(0);
  });

  test('com o Natal, a tela continua acessível', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('maestro-enfeites', 'natal'));
    await page.goto('/#sala');
    await expect(page.locator('html')).toHaveAttribute('data-festive', 'natal');
    const results = await new AxeBuilder({ page }).include('header').analyze();
    expect(results.violations).toEqual([]);
  });
});
