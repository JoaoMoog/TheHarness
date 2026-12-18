import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/**
 * O piloto do card (0.96.0): uma faixa na tarefa diz a próxima etapa e o que
 * já está pronto para ela; o VS Code abre com o resumo do card; no sino dá
 * para ligar o "Aprovar pelo Teams". Nada sai sem o ok da pessoa.
 */

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-18T13:00:00Z') });
});

test.describe('piloto do card', () => {
  test('a tarefa mostra a próxima etapa pronta, sem erros de acessibilidade', async ({ page }) => {
    await page.goto('/#tarefa-4498');
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    const strip = page.getByTestId('pilot-strip').first();
    await expect(strip).toHaveAttribute('data-move', 'open-pr');
    await expect(strip).toContainText('Pronto: abrir o PR');
    await expect(strip).toContainText('arquivos na branch');
    const results = await new AxeBuilder({ page }).include('[data-testid="pilot-strip"]').analyze();
    expect(results.violations).toEqual([]);
  });

  test('o VS Code abre com o resumo do card', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/#tarefa-4521');
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    const strip = page.getByTestId('pilot-strip').first();
    await expect(strip).toHaveAttribute('data-move', 'to-staging');
    await strip.getByTestId('pilot-vscode').click();
    await expect(page.getByText(/resumo do card/).first()).toBeVisible();
  });

  test('o sino oferece aprovar pelo Teams', async ({ page }) => {
    await page.goto('/');
    await page.locator('[data-alerts-button]').click();
    const inbox = page.getByRole('dialog').filter({ hasText: 'Para aprovar' });
    await inbox.getByRole('tab', { name: /Para aprovar/ }).click().catch(() => undefined);
    const box = inbox.getByTestId('teams-approvals');
    await expect(box).toContainText('Aprovar pelo Teams');
    await box.click();
    await expect(inbox.getByText('Conecte o Teams para aprovar por lá.')).toBeVisible();
  });
});
