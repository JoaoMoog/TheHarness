import { expect, test } from '@playwright/test';
import { openAsk } from './tabs';

/**
 * "Peça ao Maestro" com dias da semana, e o Copilot (modelo barato) quando a
 * regra fixa não entende. Desde a 0.60.0 o pedido é feito no mesmo campo da
 * busca, no alto ("Buscar ou pedir ao Maestro"). O app de exemplo usa uma IA de mentira.
 */
test.describe('"Peça ao Maestro" entende mais', () => {
  test('entende o dia da semana na Subida', async ({ page }) => {
    await page.goto('/');
    const field = await openAsk(page);
    await field.fill('agenda a Subida do #4521 sexta às 22h');
    const order = page.getByRole('dialog', { name: 'Buscar' }).getByRole('option').first();
    await expect(order).toContainText(/#4521/);
    await expect(order).toContainText(/22:00/);
  });

  test('quando a regra não entende, o Enter leva à conversa, onde o Copilot traduz; nada acontece sem confirmar', async ({ page }) => {
    await page.goto('/');
    const field = await openAsk(page);
    await field.fill('quero me concentrar um pouco agora');
    await expect(page.getByRole('dialog', { name: 'Buscar' }).getByRole('option', { name: /Continuar na conversa/ })).toBeVisible();
    await field.press('Enter');
    const chat = page.locator('[data-chat-panel]');
    await expect(chat.locator('[data-chat-me]').last()).toContainText('quero me concentrar um pouco agora');
    const command = chat.locator('[data-chat-command]');
    await expect(command).toContainText('Entendido pelo Copilot');
    await expect(command).toContainText('Ligar o modo foco por 45 min');
    await expect(command.getByRole('button', { name: 'Começar' })).toBeVisible();
  });

  test('na busca, o que não é pedido nem resultado continua na conversa', async ({ page }) => {
    await page.goto('/');
    const field = await openAsk(page);
    await field.fill('xyzw nada a ver');
    await expect(page.getByRole('dialog', { name: 'Buscar' }).getByRole('option', { name: /Continuar na conversa/ })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-chat-panel] [data-chat-me]').last()).toContainText('xyzw nada a ver');
  });
});
