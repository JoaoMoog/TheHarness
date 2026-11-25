import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * Automático in the prototype, which runs the same code as the app with a
 * pretend AI: turned on in Ajustes, a request becomes a task, and its code
 * is read, with no other click.
 */

const section = (page: Page, title: string) =>
  page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: title, exact: true }) });

test('turned on in Ajustes, a written request becomes a task whose code the AI reads, with no other click', async ({ page }) => {
  await page.goto('/#ajustes');
  const panel = section(page, 'Automático');
  const automatic = panel.getByRole('switch', { name: 'Automático' });
  // Off until the person turns it on, and nothing spent yet today.
  await expect(automatic).not.toBeChecked();
  await expect(panel).toContainText('Hoje: 0 de 100 créditos');
  // What leaves the computer is said where it is turned on.
  await panel.getByRole('button', { name: 'O que vai para o GitHub Copilot' }).click();
  await expect(panel.getByRole('listitem')).toHaveCount(5);
  await expect(panel).toContainText('Os prints não saem do computador.');
  await automatic.click();
  await expect(automatic).toBeChecked();

  await page.getByRole('navigation').getByRole('link', { name: 'Visão geral' }).click();
  const box = page.getByRole('textbox', { name: 'Anotar pedido' });
  await box.fill('O extrato em PDF precisa mostrar o CNPJ no cabeçalho.');
  await box.press('Enter');

  // It is on the board by itself, written by the AI.
  await page.getByRole('navigation').getByRole('link', { name: 'Tarefas' }).click();
  const card = section(page, 'A fazer').getByRole('link', { name: /extrato em PDF precisa mostrar o CNPJ/ });
  await expect(card).toBeVisible({ timeout: 10_000 });
  await card.click();
  const prevalidation = section(page, 'Pré-validação');
  await expect(prevalidation.getByRole('heading', { level: 3, name: 'O que entendi' })).toBeVisible({ timeout: 20_000 });

  // What it spent counts against the day.
  await page.getByRole('navigation').getByRole('link', { name: 'Ajustes' }).click();
  await expect(section(page, 'Automático')).not.toContainText('Hoje: 0 de 100 créditos');
  await expect(section(page, 'Automático')).toContainText(/Hoje: \d+ de 100 créditos/);
});
