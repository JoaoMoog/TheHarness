import { openWhatISee } from './tabs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * Acessibilidade: cada tela, nos dois temas, no notebook e no celular, passa
 * pelas regras da WCAG 2.2 AA que dá para conferir sozinho (contraste, nomes
 * dos botões, papéis e atributos ARIA, tamanho do alvo do clique). Uma tela
 * nova que quebrar alguma regra para aqui, com o que quebrou.
 */

const SCREENS = ['sala', 'tarefa-4498', 'subidas', 'ambientes', 'pipelines', 'agentes', 'cerebro', 'custos', 'aprender', 'conexoes', 'ajustes', 'ajustes-avancado'];
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function problems(page: Page): Promise<string[]> {
  const result = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  return result.violations.flatMap((violation) => violation.nodes.slice(0, 3).map((node) => `${violation.id}: ${node.target.join(' ')} — ${node.failureSummary?.split('\n')[1]?.trim() ?? ''}`));
}

for (const theme of ['light', 'dark'] as const) {
  test.describe(`tema ${theme === 'light' ? 'claro' : 'escuro'}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((choice) => localStorage.setItem('harness-theme', choice), theme);
    });

    test('todas as telas, no notebook', async ({ page }) => {
      test.setTimeout(180_000);
      const found: string[] = [];
      for (const screen of SCREENS) {
        await page.goto(`/#${screen}`);
        await expect(page.getByRole('main')).toBeVisible();
        await page.waitForTimeout(400);
        found.push(...(await problems(page)).map((each) => `#${screen} ${each}`));
      }
      expect(found).toEqual([]);
    });

    test('todas as telas, no celular', async ({ page }) => {
      test.setTimeout(180_000);
      await page.setViewportSize({ width: 390, height: 844 });
      const found: string[] = [];
      for (const screen of SCREENS) {
        await page.goto(`/#${screen}`);
        await expect(page.getByRole('main')).toBeVisible();
        await page.waitForTimeout(400);
        found.push(...(await problems(page)).map((each) => `#${screen} ${each}`));
      }
      expect(found).toEqual([]);
    });

    test('as janelas por cima: O que eu vejo, avisos e a busca', async ({ page }) => {
      const found: string[] = [];
      await page.goto('/#sala');
      await openWhatISee(page);
      await expect(page.getByRole('dialog')).toBeVisible();
      found.push(...(await problems(page)).map((each) => `O que eu vejo ${each}`));
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();

      await page.locator('[data-alerts-button]').first().click();
      await expect(page.getByRole('dialog')).toBeVisible();
      found.push(...(await problems(page)).map((each) => `Avisos ${each}`));
      await page.keyboard.press('Escape');

      await page.keyboard.press('Control+k');
      await expect(page.getByRole('dialog')).toBeVisible();
      found.push(...(await problems(page)).map((each) => `Ctrl K ${each}`));
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();

      // O Plano da semana e o Primeiro dia, que viraram modais.
      for (const [hash, name] of [
        ['planejar', 'Plano da semana'],
        ['primeiro-dia', 'Primeiro dia'],
      ] as const) {
        await page.goto(`/#${hash}`);
        await expect(page.getByRole('dialog', { name })).toBeVisible();
        await page.waitForTimeout(400);
        found.push(...(await problems(page)).map((each) => `${name} ${each}`));
      }
      expect(found).toEqual([]);
    });
  });
}

test('dá para usar o Dashboard só pelo teclado: o foco anda, aparece e volta ao fechar uma janela', async ({ page }) => {
  await page.goto('/#sala');
  await expect(page.getByRole('main')).toBeVisible();
  // O primeiro Tab mostra "Pular para o conteúdo", que leva o foco direto para a tela.
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Pular para o conteúdo' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  // 0.128.0: o alto do Dashboard guarda só "Mais ações"; o foco volta para ele ao fechar.
  const personalize = page.getByRole('group', { name: 'Ações rápidas' }).getByRole('button', { name: 'Mais ações' });
  await personalize.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(personalize).toBeFocused();
});
