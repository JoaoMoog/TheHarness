import { expect, test } from '@playwright/test';
import { openTab } from './tabs';

/**
 * Em paralelo: vários agentes ao mesmo tempo, ambiente de teste por PR,
 * fatiar o card grande, o plano da semana e o primeiro dia de quem chega.
 */

test.describe('vários agentes ao mesmo tempo', () => {
  test('a aba Agora mostra as vagas e o limite se escolhe ali mesmo', async ({ page }) => {
    await page.goto('/#agentes');
    await openTab(page, 'Agora');
    const panel = page.getByRole('region', { name: 'Agentes ao mesmo tempo' });
    await expect(panel).toContainText('0 de 3 vagas em uso');
    await expect(panel).toContainText('cada um trabalha na sua cópia do repositório', { ignoreCase: true });
    await panel.getByLabel('Quantos ao mesmo tempo').selectOption('5');
    await expect(page.getByText('Agora até 5 agentes trabalham ao mesmo tempo.')).toBeVisible();
    await expect(panel).toContainText('0 de 5 vagas em uso');
  });
});
