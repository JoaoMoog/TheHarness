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

  test('quando a regra não entende, o Enter leva à conversa, onde o Copilot traduz; nada acontece sem confirmar', async ({ page }) => {
    await page.goto('/');
    const field = page.getByRole('textbox', { name: 'Peça ao Maestro' });
    const preview = page.locator('[data-ask-preview]');
    await field.fill('quero me concentrar um pouco agora');
    await expect(preview.getByRole('button', { name: 'Perguntar ao Maestro' })).toBeVisible();
    await field.press('Enter');
    const chat = page.locator('[data-chat-panel]');
    await expect(chat.locator('[data-chat-me]').last()).toContainText('quero me concentrar um pouco agora');
    const command = chat.locator('[data-chat-command]');
    await expect(command).toContainText('Entendido pelo Copilot');
    await expect(command).toContainText('Ligar o modo foco por 45 min');
    await expect(command.getByRole('button', { name: 'Começar' })).toBeVisible();
    await expect(field).toHaveValue('');
  });

  test('no Ctrl K, o que não é pedido nem resultado continua na conversa', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('Control+k');
    const search = page.getByRole('dialog', { name: 'Buscar' });
    await search.getByRole('combobox').fill('xyzw nada a ver');
    await expect(search.getByRole('option', { name: /Continuar na conversa/ })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-chat-panel] [data-chat-me]').last()).toContainText('xyzw nada a ver');
  });
});
