import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const SCREENS = [
  { hash: 'sala', title: 'Sala de controle' },
  { hash: 'tarefa-4521', title: 'Limite do PIX por horário' },
  { hash: 'subidas', title: 'Subidas' },
  { hash: 'ambientes', title: 'Ambientes' },
  { hash: 'pipelines', title: 'Pipelines' },
  { hash: 'agentes', title: 'Agentes' },
  { hash: 'conexoes', title: 'Conexões' },
  { hash: 'ajustes', title: 'Ajustes' },
  { hash: 'ajustes-avancado', title: 'Avançado' },
  { hash: 'cerebro', title: 'Cérebro' },
  { hash: 'custos', title: 'Custos' },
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
    // "Do computador": aqui o tema vem do sistema emulado, e não do padrão escuro do app.
    test.beforeEach(async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem('harness-theme', 'system'));
    });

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
      await page.goto('/#sala');
      const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      expect(background).toBe(scheme === 'dark' ? 'rgb(11, 15, 23)' : 'rgb(250, 250, 250)');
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
    await page.goto('/#sala');
    await page.evaluate(() => {
      location.hash = '#subidas';
    });
    await expect(page.getByRole('heading', { level: 1, name: 'Subidas' })).toBeVisible();
  });

  test('o menu marca o lugar atual e move o foco para o novo título', async ({ page }) => {
    await page.goto('/#sala');
    const nav = page.getByRole('navigation', { name: 'Lugares do app' });
    await expect(nav.getByRole('link', { name: /^Sala/ })).toHaveAttribute('aria-current', 'page');

    // Entregas abre na primeira aba dela (Subidas); as outras ficam nas abas do lugar.
    await nav.getByRole('link', { name: 'Entregas' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Subidas' })).toBeVisible();
    const inside = page.getByRole('navigation', { name: 'Partes de Entregas' });
    await expect(inside.getByRole('link')).toHaveText(['Subidas', 'Ambientes', 'Pipelines']);
    await inside.getByRole('link', { name: 'Pipelines' }).click();
    const title = page.getByRole('heading', { level: 1, name: 'Pipelines' });
    await expect(title).toBeVisible();
    await expect(title).toBeFocused();
    await expect(nav.getByRole('link', { name: 'Entregas' })).toHaveAttribute('aria-current', 'page');
    await expect(inside.getByRole('link', { name: 'Pipelines' })).toHaveAttribute('aria-current', 'page');
    await expect(page).toHaveURL(/#pipelines$/);
  });

  test('uma tela nova abre no topo, não onde a anterior estava rolada', async ({ page }) => {
    // A Sala cabe numa tela na tela larga (0.110.0): no celular ela ainda rola.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/#sala');
    await expect(page.getByRole('heading', { level: 1, name: 'Sala de controle' })).toBeVisible();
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
    await expect(page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: 'Tarefas' })).toHaveAttribute('aria-current', 'page');
  });

  test('um endereço que não existe abre a primeira tela', async ({ page }) => {
    await page.goto('/#nao-existe');
    await expect(page.getByRole('heading', { level: 1, name: 'Sala de controle' })).toBeVisible();
  });

  test('a busca acha uma tarefa sem acentos e a abre', async ({ page }) => {
    await page.goto('/#sala');
    // O atalho é ligado assim que a primeira tela está na página.
    await expect(page.getByRole('heading', { level: 1, name: 'Sala de controle' })).toBeVisible();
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
    await page.goto('/#sala');
    await expect(page.getByRole('link', { name: /Extrato em PDF/ }).first()).toBeVisible();

    await page.getByLabel('Sistema').selectOption({ label: 'Approver' });
    await expect(page.getByRole('link', { name: /Aprovação em lote/ }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /Extrato em PDF/ })).toHaveCount(0);

    await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: 'Entregas' }).click();
    await page.getByRole('navigation', { name: 'Partes de Entregas' }).getByRole('link', { name: 'Pipelines' }).click();
    await expect(page.getByRole('button', { name: /^approver-web/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^portal-api/ })).toHaveCount(0);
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

    await page.goto('/#sala');
    const places = page.locator('#places');
    await expect(places).toBeHidden();
    // A região de navegação continua lá, com o botão Menu.
    const menu = page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('button', { name: 'Menu' });
    await expect(menu).toBeVisible();
    await menu.click();
    await expect(places).toBeVisible();

    await places.getByRole('link', { name: 'Entregas' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Subidas' })).toBeVisible();
    await expect(places).toBeHidden();
    expect(errors).toEqual([]);
  });
});
