import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const SCREENS = [
  { hash: 'visao-geral', title: 'Visão geral' },
  { hash: 'tarefas', title: 'Tarefas' },
  { hash: 'tarefa-4521', title: 'Limite do PIX por horário' },
  { hash: 'caixa-de-entrada', title: 'Caixa de entrada' },
  { hash: 'subidas', title: 'Subidas' },
  { hash: 'pipelines', title: 'Pipelines' },
  { hash: 'agentes', title: 'Agentes' },
  { hash: 'conexoes', title: 'Conexões' },
  { hash: 'ajustes', title: 'Ajustes' },
] as const;

/** Collects anything the page reports as broken while a test runs. */
function watchForErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(String(error)));
  return errors;
}

async function sidewaysOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`every screen, ${scheme} theme`, () => {
    test.use({ colorScheme: scheme });

    for (const screen of SCREENS) {
      test(`${screen.hash} opens cleanly`, async ({ page }) => {
        const errors = watchForErrors(page);
        await page.goto(`/#${screen.hash}`);

        await expect(page.getByRole('heading', { level: 1, name: screen.title })).toBeVisible();
        await expect(page.getByRole('navigation', { name: 'Lugares do app' })).toBeVisible();
        expect(await sidewaysOverflow(page)).toBe(0);
        expect(errors).toEqual([]);
      });
    }

    test('the page background follows the theme', async ({ page }) => {
      await page.goto('/');
      const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      expect(background).toBe(scheme === 'dark' ? 'rgb(10, 20, 36)' : 'rgb(244, 246, 250)');
    });
  });
}

test.describe('getting around', () => {
  test('the screen changes even when the window is not being drawn, as behind another one', async ({ page }) => {
    // A screen transition that never gets a drawing to start from: it never calls back.
    await page.addInitScript(() => {
      const never = new Promise<void>(() => undefined);
      Object.defineProperty(document, 'startViewTransition', {
        configurable: true,
        value: () => ({ finished: never, ready: never, updateCallbackDone: never, skipTransition() {} }),
      });
    });
    await page.goto('/');
    await page.evaluate(() => {
      location.hash = '#tarefas';
    });
    await expect(page.getByRole('heading', { level: 1, name: 'Tarefas' })).toBeVisible();
  });

  test('the menu marks the current place and moves focus to the new title', async ({ page }) => {
    await page.goto('/');
    const nav = page.getByRole('navigation', { name: 'Lugares do app' });
    await expect(nav.getByRole('link', { name: 'Visão geral' })).toHaveAttribute('aria-current', 'page');

    await nav.getByRole('link', { name: 'Pipelines' }).click();
    const title = page.getByRole('heading', { level: 1, name: 'Pipelines' });
    await expect(title).toBeVisible();
    await expect(title).toBeFocused();
    await expect(nav.getByRole('link', { name: 'Pipelines' })).toHaveAttribute('aria-current', 'page');
    await expect(page).toHaveURL(/#pipelines$/);
  });

  test('a new screen opens at its top, not where the last one was scrolled to', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Visão geral' })).toBeVisible();
    const main = page.getByRole('main');
    await main.evaluate((element) => element.scrollTo({ top: 500 }));
    await expect.poll(() => main.evaluate((element) => element.scrollTop)).toBeGreaterThan(100);

    await page.getByRole('link', { name: /Erro ao gerar segunda via de boleto/ }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'Erro ao gerar segunda via de boleto' })).toBeVisible();
    expect(await main.evaluate((element) => element.scrollTop)).toBe(0);
  });

  test('a task stays under "Tarefas" in the menu', async ({ page }) => {
    await page.goto('/#tarefa-4467');
    await expect(page.getByRole('heading', { level: 1, name: 'Extrato em PDF' })).toBeVisible();
    await expect(page.getByRole('navigation').getByRole('link', { name: 'Tarefas' })).toHaveAttribute('aria-current', 'page');
  });

  test('an address that does not exist opens the first screen', async ({ page }) => {
    await page.goto('/#nao-existe');
    await expect(page.getByRole('heading', { level: 1, name: 'Visão geral' })).toBeVisible();
  });

  test('search finds a task without accents and opens it', async ({ page }) => {
    await page.goto('/');
    // The shortcut is wired once the first screen is on the page.
    await expect(page.getByRole('heading', { level: 1, name: 'Visão geral' })).toBeVisible();
    await page.keyboard.press('Control+k');
    const search = page.getByRole('combobox', { name: 'Buscar' });
    await expect(search).toBeFocused();

    await search.fill('aprovacao');
    await expect(page.getByRole('option', { name: /Aprovação em lote/ })).toHaveAttribute('aria-selected', 'true');
    await search.press('Enter');

    await expect(page.getByRole('heading', { level: 1, name: 'Aprovação em lote' })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('choosing a system narrows every list to it', async ({ page }) => {
    await page.goto('/#tarefas');
    await expect(page.getByRole('link', { name: /Extrato em PDF/ })).toBeVisible();

    await page.getByLabel('Sistema').selectOption({ label: 'Approver' });
    await expect(page.getByRole('link', { name: /Aprovação em lote/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /Extrato em PDF/ })).toHaveCount(0);

    await page.getByRole('navigation').getByRole('link', { name: 'Pipelines' }).click();
    await expect(page.getByRole('link', { name: /approver-api/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /portal-api/ })).toHaveCount(0);
  });
});

test.describe('on a narrow screen', () => {
  test.use({ viewport: { width: 400, height: 800 } });

  test('the places move into a menu and nothing scrolls sideways', async ({ page }) => {
    const errors = watchForErrors(page);
    for (const screen of SCREENS) {
      await page.goto(`/#${screen.hash}`);
      await expect(page.getByRole('heading', { level: 1, name: screen.title })).toBeVisible();
      expect(await sidewaysOverflow(page), `sideways overflow on ${screen.hash}`).toBe(0);
    }

    await page.goto('/');
    const places = page.locator('#places');
    await expect(places).toBeHidden();
    // The navigation landmark is still there, holding the Menu button.
    const menu = page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('button', { name: 'Menu' });
    await expect(menu).toBeVisible();
    await menu.click();
    await expect(places).toBeVisible();

    await places.getByRole('link', { name: 'Subidas' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Subidas' })).toBeVisible();
    await expect(places).toBeHidden();
    expect(errors).toEqual([]);
  });
});
