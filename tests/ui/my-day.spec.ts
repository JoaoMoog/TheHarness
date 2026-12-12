import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * "Meu dia", na Sala de controle: a daily pronta para colar no Teams, as horas
 * de cada tarefa para o Completed Work do card, a semana em números e a
 * passagem de bastão para um colega.
 */

/** Sexta-feira, 27 de novembro de 2026, 16:00 em São Paulo. */
async function friday(page: Page): Promise<void> {
  await page.clock.install({ time: new Date('2026-11-27T19:00:00Z') });
  await page.clock.resume();
  await page.goto('/');
}

const panel = (page: Page) => page.locator('#room-my-day');

test('a daily vem montada com ontem, hoje e travado, e é copiada para o Teams', async ({ page }) => {
  await friday(page);
  await expect(panel(page).getByTestId('my-day-today')).toHaveText(/^Hoje: .+ contadas nas tarefas\.$/);
  await panel(page).getByTestId('open-daily').click();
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

test('as horas de hoje vão para o Completed Work dos cards, conferidas antes', async ({ page }) => {
  await friday(page);
  await panel(page).getByTestId('open-hours').click();
  const dialog = page.getByRole('dialog', { name: 'Horas no card' });
  const rows = dialog.getByTestId('hours-row');
  await expect(rows.first()).toContainText('#4540 Arquivo de retorno processado duas vezes');
  // A pessoa corrige uma das horas antes de mandar.
  const boleto = rows.filter({ hasText: 'Erro ao gerar segunda via de boleto' });
  await boleto.getByLabel('Horas para Erro ao gerar segunda via de boleto').fill('1,25');
  await dialog.getByRole('button', { name: /^Mandar para \d+ cards?$/ }).click();
  await expect(page.getByText(/^Horas lançadas em \d+ cards?\.$/)).toBeVisible();
  await expect(boleto.getByText(/^1,25 h lançadas no card/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Nada para mandar' })).toBeDisabled();
  // Ontem, com um clique.
  await dialog.getByRole('button', { name: 'Ontem' }).click();
  await expect(rows.first()).toContainText('#4521 Limite do PIX por horário');
});

test('na sexta à tarde, a semana em números está pronta', async ({ page }) => {
  await friday(page);
  await expect(panel(page).getByText('Sexta-feira: sua semana em números está pronta.')).toBeVisible();
  await panel(page).getByTestId('open-week').click();
  const dialog = page.getByRole('dialog', { name: 'Minha semana em números' });
  await expect(dialog.getByTestId('week-range')).toHaveText('Esta semana');
  await expect(dialog.getByTestId('week-time')).toContainText(/\d+h/);
  await expect(dialog.getByRole('heading', { name: /Para onde foi o tempo/ })).toBeVisible();
  await expect(dialog.getByText('Bug', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Semana anterior' }).click();
  await expect(dialog.getByTestId('week-range')).toHaveText('16/11 a 22/11');
});

test('passar o bastão: resumos revisados, a IA reescreve, e os cards vão para o colega', async ({ page }) => {
  await friday(page);
  await panel(page).getByTestId('open-handoff').click();
  const dialog = page.getByRole('dialog', { name: 'Passar o bastão' });
  await expect(dialog.getByRole('button', { name: 'Escolha para quem' })).toBeDisabled();
  await dialog.getByLabel('Para quem').fill('ana.souza@empresa.com.br');
  const first = dialog.getByTestId('handoff-row').first();
  await expect(first.getByRole('textbox')).toHaveValue(/^- Onde parei: /);
  // Muitas tarefas: elas vêm em páginas.
  await expect(dialog.getByText(/^1–4 de \d+$/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Escrever com a IA' }).click();
  await expect(first.getByText('Escrito pela IA')).toBeVisible();
  await dialog.getByRole('button', { name: 'Desmarcar todas' }).click();
  await first.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Passar 1 card para ana.souza@empresa.com.br' }).click();
  await expect(first.getByText('Passada para ana.souza@empresa.com.br')).toBeVisible();
});

test('numa janela estreita, o painel e as janelas cabem sem rolar para o lado', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await friday(page);
  await panel(page).scrollIntoViewIfNeeded();
  await panel(page).getByTestId('open-hours').click();
  await expect(page.getByRole('dialog', { name: 'Horas no card' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
