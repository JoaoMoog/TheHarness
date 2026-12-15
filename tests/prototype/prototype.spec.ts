import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * O protótipo é uma página só: a interface inteira embutida, com o React junto.
 * O teste abre exatamente a página que é publicada, sem internet.
 */

const PAGE = pathToFileURL(join(process.cwd(), 'dist-prototype', 'mesa-de-controle-harness.html')).href;

async function openPrototype(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  // Nada vem de fora da página, a não ser as letras (a rota registrada por último responde primeiro).
  const asked: string[] = [];
  await page.route(/^https?:\/\//, (route) => {
    asked.push(route.request().url());
    return route.abort();
  });
  // Na página publicada, as letras vêm do Google; sem elas, a página usa as letras do sistema.
  await page.route('https://fonts.googleapis.com/**', (route) => route.fulfill({ body: '', contentType: 'text/css' }));
  await page.goto(PAGE);
  await expect(page.getByRole('heading', { level: 1, name: 'Sala de controle' })).toBeVisible();
  expect(asked).toEqual([]);
  return errors;
}

test('a página publicada abre, busca, abre uma janela e a fecha com Esc', async ({ page }) => {
  const errors = await openPrototype(page);

  // A busca, feita com o cmdk.
  await page.keyboard.press('Control+k');
  const search = page.getByRole('combobox', { name: 'Buscar' });
  await expect(search).toBeFocused();
  await search.fill('pix');
  await expect(page.getByRole('option', { name: /Limite do PIX por horário/ })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Uma janela, feita com o Radix: o foco entra, o Esc a fecha e o foco volta.
  const note = page.getByRole('group', { name: 'Ações rápidas' }).getByRole('button', { name: 'Novo pedido ou card' });
  await note.click();
  const dialog = page.getByRole('dialog', { name: 'Novo pedido ou card' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'O que pediram' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(note).toBeFocused();

  // Andando pelo menu.
  await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: 'Entregas' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Subidas' })).toBeVisible();

  expect(errors).toEqual([]);
});

test('a página publicada acompanha um computador no tema escuro', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  const errors = await openPrototype(page);
  const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(background).toBe('rgb(11, 15, 23)');
  expect(errors).toEqual([]);
});
