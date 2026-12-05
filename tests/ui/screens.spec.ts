import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const SCREENS = [
  { hash: 'visao-geral', title: 'Visão geral' },
  { hash: 'tarefas', title: 'Tarefas' },
  { hash: 'tarefa-4521', title: 'Limite do PIX por horário' },
  { hash: 'caixa-de-entrada', title: 'Caixa de entrada' },
  { hash: 'subidas', title: 'Subidas' },
  { hash: 'ambientes', title: 'Ambientes' },
  { hash: 'pipelines', title: 'Pipelines' },
  { hash: 'agentes', title: 'Agentes' },
  { hash: 'conexoes', title: 'Conexões' },
  { hash: 'ajustes', title: 'Ajustes' },
] as const;

/** Junta tudo o que a página relata como quebrado enquanto um teste roda. */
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
  test.describe(`todas as telas, tema ${scheme}`, () => {
    test.use({ colorScheme: scheme });

    for (const screen of SCREENS) {
      test(`${screen.hash} abre sem problemas`, async ({ page }) => {
        const errors = watchForErrors(page);
        await page.goto(`/#${screen.hash}`);

        await expect(page.getByRole('heading', { level: 1, name: screen.title })).toBeVisible();
        await expect(page.getByRole('navigation', { name: 'Lugares do app' })).toBeVisible();
        expect(await sidewaysOverflow(page)).toBe(0);
        expect(errors).toEqual([]);
      });
    }

    test('o fundo da página acompanha o tema', async ({ page }) => {
      await page.goto('/');
      const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      expect(background).toBe(scheme === 'dark' ? 'rgb(10, 20, 36)' : 'rgb(244, 246, 250)');
    });
  });
}

test.describe('andar pelo app', () => {
  test('a tela muda mesmo quando a janela não está sendo desenhada, como atrás de outra', async ({ page }) => {
    // Uma transição de tela que nunca recebe um desenho para começar: ela nunca chama o callback.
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

  test('o menu marca o lugar atual e move o foco para o novo título', async ({ page }) => {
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

  test('uma tela nova abre no topo, não onde a anterior estava rolada', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Visão geral' })).toBeVisible();
    const main = page.getByRole('main');
    await main.evaluate((element) => element.scrollTo({ top: 500 }));
    await expect.poll(() => main.evaluate((element) => element.scrollTop)).toBeGreaterThan(100);

    await page.getByRole('link', { name: /Erro ao gerar segunda via de boleto/ }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'Erro ao gerar segunda via de boleto' })).toBeVisible();
    expect(await main.evaluate((element) => element.scrollTop)).toBe(0);
  });

  test('uma tarefa fica sob "Tarefas" no menu', async ({ page }) => {
    await page.goto('/#tarefa-4467');
    await expect(page.getByRole('heading', { level: 1, name: 'Extrato em PDF' })).toBeVisible();
    await expect(page.getByRole('navigation').getByRole('link', { name: 'Tarefas' })).toHaveAttribute('aria-current', 'page');
  });

  test('um endereço que não existe abre a primeira tela', async ({ page }) => {
    await page.goto('/#nao-existe');
    await expect(page.getByRole('heading', { level: 1, name: 'Visão geral' })).toBeVisible();
  });

  test('a busca acha uma tarefa sem acentos e a abre', async ({ page }) => {
    await page.goto('/');
    // O atalho é ligado assim que a primeira tela está na página.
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

  test('escolher um sistema restringe todas as listas a ele', async ({ page }) => {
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

test.describe('numa tela estreita', () => {
  test.use({ viewport: { width: 400, height: 800 } });

  test('os lugares vão para um menu e nada rola para o lado', async ({ page }) => {
    const errors = watchForErrors(page);
    for (const screen of SCREENS) {
      await page.goto(`/#${screen.hash}`);
      await expect(page.getByRole('heading', { level: 1, name: screen.title })).toBeVisible();
      expect(await sidewaysOverflow(page), `sideways overflow on ${screen.hash}`).toBe(0);
    }

    await page.goto('/');
    const places = page.locator('#places');
    await expect(places).toBeHidden();
    // A região de navegação continua lá, com o botão Menu.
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
