import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * O lembrete de registrar o dia: depois da hora marcada (17:30 por padrão), a
 * Sala de controle oferece "Registrar o dia", que abre a janela do check-in em "O que
 * você fez hoje?"; "Lembrar em 30 min" adia; nos Ajustes, a hora e os dias.
 */

/** Quarta-feira, 25 de novembro de 2026, no horário de São Paulo. */
async function clockAt(page: Page, iso: string): Promise<void> {
  await page.clock.install({ time: new Date(iso) });
  await page.clock.resume();
}

const checkin = (page: Page) => page.locator('#room-checkin');

test('depois da hora, a Sala oferece registrar o dia, e o check-in abre por cima, em "O que você fez hoje?"', async ({ page }) => {
  // 17:40 em São Paulo.
  await clockAt(page, '2026-11-25T20:40:00Z');
  await page.goto('/');
  await expect(checkin(page).getByTestId('day-log-waiting')).toHaveText(/Hora de registrar o dia/);
  await checkin(page).getByRole('button', { name: 'Registrar o dia' }).click();
  const dialog = page.getByRole('dialog', { name: 'Check-in' });
  await expect(dialog.locator('#conversation-question')).toHaveText(/^Hora de registrar o dia\. O que você fez hoje\?/);
  await expect(page).not.toHaveURL(/#conversa/);

  await dialog.getByLabel('Sua resposta').fill('Terminei a validação do valor e abri o pull request.');
  await dialog.getByRole('button', { name: 'Enviar' }).click();
  await expect(dialog.getByText('Terminei a validação do valor e abri o pull request.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Encerrar' }).click();
  await expect(dialog.getByRole('region', { name: 'O que o check-in mudou' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Fechar', exact: true }).first().click();
  await expect(dialog).toBeHidden();
  // Registrado: o painel não pede de novo hoje.
  await expect(checkin(page).getByTestId('day-log-waiting')).toHaveCount(0);
  await expect(checkin(page).getByRole('button', { name: 'Lembrar em 30 min' })).toHaveCount(0);
});

test('"Lembrar em 30 min" adia o lembrete', async ({ page }) => {
  await clockAt(page, '2026-11-25T20:40:00Z');
  await page.goto('/');
  await checkin(page).getByRole('button', { name: 'Lembrar em 30 min' }).click();
  await expect(checkin(page).getByTestId('day-log-waiting')).toHaveText('Fica para depois: o lembrete volta às 18:10.');
});

test('antes da hora, o Check-in espera em "Para depois", e aberto mostra "Registrar o dia"', async ({ page }) => {
  await clockAt(page, '2026-11-25T13:00:00Z');
  await page.goto('/');
  // De manhã o Check-in é de outra hora do dia: um clique na linha "Para depois" o abre.
  const later = page.getByRole('region', { name: 'Blocos guardados' });
  await expect(later).toContainText('volta no fim do dia');
  await later.getByRole('button', { name: 'Mostrar Check-in com o Maestro' }).click();
  await expect(checkin(page).getByTestId('day-log-waiting')).toHaveCount(0);
  await expect(checkin(page).getByRole('button', { name: 'Registrar o dia' })).toBeVisible();
});

test('na janela do check-in encerrado, "Registrar o dia" começa outro direto na pergunta do dia', async ({ page }) => {
  await clockAt(page, '2026-11-25T13:00:00Z');
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'Check-in', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Check-in' });
  await expect(dialog.locator('#conversation-question')).toBeVisible();
  await dialog.getByRole('button', { name: 'Encerrar' }).click();
  await dialog.getByRole('button', { name: 'Registrar o dia' }).click();
  await expect(dialog.locator('#conversation-question')).toHaveText(/^Hora de registrar o dia\. O que você fez hoje\?/);
});

test('nos Ajustes, a hora e os dias do lembrete, e quando ele vem', async ({ page }) => {
  await clockAt(page, '2026-11-25T13:00:00Z');
  await page.goto('/#ajustes');
  const title = page.getByRole('heading', { name: 'Lembrete para registrar o dia' });
  await expect(title).toBeVisible();
  await expect(page.getByTestId('day-log-next')).toHaveText('Próximo lembrete: hoje às 17:30.');
  await page.getByLabel('Às', { exact: true }).fill('18:15');
  await expect(page.getByTestId('day-log-next')).toHaveText('Próximo lembrete: hoje às 18:15.');
  // Sem a quarta, o próximo é quinta.
  await page.getByRole('button', { name: 'quarta' }).click();
  await expect(page.getByRole('button', { name: 'quarta' })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('day-log-next')).toHaveText('Próximo lembrete: amanhã às 18:15.');
  // Desligado, os campos somem.
  await page.getByRole('switch', { name: 'Lembrete para registrar o dia' }).click();
  await expect(page.getByTestId('day-log-next')).toHaveCount(0);
});
