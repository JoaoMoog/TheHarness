import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * The prototype is one page: the whole interface inline, React from a CDN.
 * Here the CDN answers with the same React files from node_modules, so the
 * test runs offline and opens exactly the page that is published.
 */

const PAGE = pathToFileURL(join(process.cwd(), 'dist-prototype', 'mesa-de-controle-harness.html')).href;

async function openPrototype(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  const asked: string[] = [];
  await page.route('https://cdnjs.cloudflare.com/**', async (route) => {
    const url = route.request().url();
    asked.push(url);
    const file = url.endsWith('/umd/react-dom.production.min.js')
      ? 'node_modules/react-dom/umd/react-dom.production.min.js'
      : url.endsWith('/umd/react.production.min.js')
        ? 'node_modules/react/umd/react.production.min.js'
        : null;
    if (!file) return route.abort();
    await route.fulfill({ body: await readFile(join(process.cwd(), file)), contentType: 'application/javascript' });
  });
  // The fonts come from Google on the published page; without them the page falls back to system letters.
  await page.route('https://fonts.googleapis.com/**', (route) => route.fulfill({ body: '', contentType: 'text/css' }));
  await page.goto(PAGE);
  await expect(page.getByRole('heading', { level: 1, name: 'Visão geral' })).toBeVisible();
  // React, and nothing else, comes from outside the page.
  expect(asked.map((url) => url.replace(/^.*\/libs\//, '')).sort()).toEqual([
    expect.stringMatching(/^react-dom\/18\.3\.1\/umd\/react-dom\.production\.min\.js$/),
    expect.stringMatching(/^react\/18\.3\.1\/umd\/react\.production\.min\.js$/),
  ]);
  return errors;
}

test('the published page opens, finds, opens a window and closes it with Esc', async ({ page }) => {
  const errors = await openPrototype(page);

  // Search, on cmdk.
  await page.keyboard.press('Control+k');
  const search = page.getByRole('combobox', { name: 'Buscar' });
  await expect(search).toBeFocused();
  await search.fill('pix');
  await expect(page.getByRole('option', { name: /Limite do PIX por horário/ })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // A window, on Radix: focus goes in, Esc closes it and focus comes back.
  const note = page.getByRole('banner').getByRole('button', { name: 'Anotar pedido' });
  await note.click();
  const dialog = page.getByRole('dialog', { name: 'Anotar pedido' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'O que pediram' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(note).toBeFocused();

  // Moving around the menu.
  await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: 'Tarefas' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Tarefas' })).toBeVisible();

  expect(errors).toEqual([]);
});

test('the published page follows a dark computer', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  const errors = await openPrototype(page);
  const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(background).toBe('rgb(10, 20, 36)');
  expect(errors).toEqual([]);
});
