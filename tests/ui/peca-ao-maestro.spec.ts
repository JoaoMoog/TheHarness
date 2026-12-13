import { expect, test } from '@playwright/test';

/**
 * "Peça ao Maestro" com dias da semana, e o Copilot (modelo barato) quando a
 * regra fixa não entende. O app de exemplo usa uma IA de mentira.
 */
test.describe('"Peça ao Maestro" entende mais', () => {
  test('entende o dia da semana na Subida', async ({ page }) => {
    await page.goto('/');
    const field = page.getByRole('textbox', { name: 'Peça ao Maestro' });
    await field.fill('agenda a Subida do #4521 sexta às 22h');
    const preview = page.locator('[data-ask-preview]');
    await expect(preview).toContainText('O Maestro vai');
    await expect(preview).toContainText(/#4521/);
    await expect(preview).toContainText(/22:00/);
    await expect(preview.locator('[data-ask-by-ai]')).toHaveCount(0);
  });

  test('quando a regra não entende, o Enter pede ao Copilot, que traduz; nada acontece sem confirmar', async ({ page }) => {
    await page.goto('/');
    const field = page.getByRole('textbox', { name: 'Peça ao Maestro' });
    const preview = page.locator('[data-ask-preview]');
    await field.fill('quero me concentrar um pouco agora');
    await expect(preview).toContainText('Não reconheci um pedido.');
    await expect(preview.getByRole('button', { name: 'Pedir ao Copilot para entender' })).toBeVisible();
    await field.press('Enter');
    await expect(preview.locator('[data-ask-by-ai]')).toHaveText('Entendido pelo Copilot');
    await expect(preview).toContainText('Ligar o modo foco por 45 min');
    await expect(preview.getByRole('button', { name: 'Fazer' })).toBeVisible();

    // Mudou o texto: vale de novo a regra fixa, e o que o Copilot leu sai.
    await field.fill('isso aqui não quer dizer nada');
    await expect(preview.locator('[data-ask-by-ai]')).toHaveCount(0);
    await preview.getByRole('button', { name: 'Pedir ao Copilot para entender' }).click();
    await expect(preview).toContainText('O Copilot também não entendeu');
    await field.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Buscar' }).getByRole('combobox')).toHaveValue('isso aqui não quer dizer nada');
  });

  test('uma palavra só continua sendo busca, sem gastar a IA', async ({ page }) => {
    await page.goto('/');
    const field = page.getByRole('textbox', { name: 'Peça ao Maestro' });
    await field.fill('boletos');
    await expect(page.locator('[data-ask-preview]').getByRole('button', { name: 'Pedir ao Copilot para entender' })).toHaveCount(0);
  });
});
