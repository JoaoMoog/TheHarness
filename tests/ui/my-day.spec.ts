import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { openAsk } from './tabs';

/**
 * A daily pronta para colar no Teams. O painel "Meu dia" (horas no card,
 * semana em números, passagem de bastão) saiu da Sala na 0.86.0: o João
 * disse que não ia ser usado.
 */

/** Sexta-feira, 27 de novembro de 2026, 16:00 em São Paulo. */
async function friday(page: Page): Promise<void> {
  await page.clock.install({ time: new Date('2026-11-27T19:00:00Z') });
  await page.clock.resume();
  await page.goto('/');
}

test('a daily vem montada com ontem, hoje e travado, e é copiada para o Teams', async ({ page }) => {
  await friday(page);
  // O painel Meu dia saiu da Sala (0.86.0); a daily continua no pedido "daily" da busca.
  await expect(page.locator('#room-my-day')).toHaveCount(0);
  const ask = await openAsk(page);
  await ask.fill('daily');
  await ask.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Daily pronta' });
  const text = dialog.getByLabel('O texto da daily');
  await expect(text).toHaveValue(/^Ontem:\n- #4521 Limite do PIX por horário/);
  await expect(text).toHaveValue(/\nHoje:\n- Sigo em #4521 Limite do PIX por horário/);
  await expect(text).toHaveValue(/\nTravado:\n/);
  // Mudou o texto: dá para voltar ao montado.
  await text.fill('Só isto.');
  await dialog.getByRole('button', { name: 'Montar de novo' }).click();
  await expect(text).toHaveValue(/^Ontem:/);
  await dialog.getByRole('button', { name: 'Copiar' }).click();
  await expect(page.getByText('Daily copiada. É só colar no Teams.')).toBeVisible();
});
