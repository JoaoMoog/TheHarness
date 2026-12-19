import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * A Sala mais clara (0.47.0): uma frase no alto que resume o dia, o mapa do
 * caminho do trabalho no "?", as cores de cada tipo de coisa, o movimento calmo
 * (parado para quem pede menos movimento) e a limpeza sugerida.
 */

async function openHelp(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Ajuda', exact: true }).click();
}

test.describe('o Dashboard mais clara', () => {
  test('os indicadores no alto resumem o dia, e cada um leva para onde aquilo se resolve', async ({ page }) => {
    await page.goto('/');
    // A frase do dia virou indicadores (0.109.0): um número por coisa, sem frase para ler.
    await expect(page.locator('[data-day-sentence]')).toHaveCount(0);
    const waiting = page.locator('[data-kpi="waiting"]');
    await expect(waiting).toContainText(/Esperando você\s*\d+/);
    // Os erros em produção ficam vermelhos quando há um.
    await expect(page.locator('[data-kpi="production"]')).toHaveAttribute('data-tone', 'bad');
    // Os indicadores ficam logo abaixo das ações.
    const order = await page.evaluate(() => {
      const row = document.querySelector('[data-kpi-row]')!;
      const actions = document.querySelector('[data-tour="actions"]')!;
      return row.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_PRECEDING;
    });
    expect(order).toBeTruthy();
    await waiting.click();
    await expect(page.getByRole('dialog', { name: 'Caixa do Maestro' })).toBeVisible();
    await page.keyboard.press('Escape');
    // As tarefas paradas levam à tela Tarefas (0.124.0); as branches sem uso, à parte delas na Gestão de release.
    await page.locator('[data-kpi="stalled"]').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Tarefas' })).toBeVisible();
    await page.goto('/#sala');
    await page.locator('[data-kpi="branches"]').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Gestão de release' })).toBeVisible();
  });

  test('o "?" do alto abre o caminho do trabalho: sete passos, com o número de agora, e cada um leva até lá', async ({ page }) => {
    await page.goto('/');
    await openHelp(page);
    await page.getByRole('button', { name: /Como funciona o Maestro/ }).click();
    const map = page.getByRole('dialog', { name: 'O caminho do trabalho' });
    await expect(map).toBeVisible();
    const steps = map.getByRole('list', { name: 'Os sete passos, do pedido à produção' }).locator('[data-map-step]');
    await expect(steps).toHaveCount(7);
    await expect(steps.first()).toContainText('Pedido');
    await expect(steps.last()).toContainText('Produção');
    await expect(map.getByRole('list', { name: 'As cores do Maestro' })).toBeVisible();
    await map.getByRole('button', { name: 'Card: ir para Tarefas' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Tarefas' })).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'O caminho do trabalho' })).toHaveCount(0);
  });

  test('o mapa também abre pela busca (Ctrl K), e o passeio e o glossário continuam no "?"', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox').fill('como funciona');
    await page.getByRole('option', { name: /Como funciona o Maestro/ }).click();
    await expect(page.getByRole('dialog', { name: 'O caminho do trabalho' })).toBeVisible();
    await page.keyboard.press('Escape');
    await openHelp(page);
    await page.getByRole('button', { name: 'Glossário' }).click();
    const glossary = page.getByRole('dialog', { name: 'Glossário do Maestro' });
    await expect(glossary.getByRole('heading', { name: 'As cores' })).toBeVisible();
    await expect(glossary.getByRole('list', { name: 'As cores do Maestro' }).getByRole('listitem')).toHaveCount(7);
  });

  test('cores que ensinam: o mesmo ícone colorido no alto do modal', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('group', { name: 'Ações rápidas' }).getByRole('button', { name: 'Novo pedido ou card' }).click();
    const capture = page.locator('[data-slot="dialog-content"][data-kind="request"]');
    await expect(capture).toBeVisible();
    await expect(capture.locator('h2 svg[data-kind="request"]')).toBeVisible();
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`o mapa, o menu de ajuda e a sugestão passam nas regras de acessibilidade (tema ${theme === 'light' ? 'claro' : 'escuro'})`, async ({ page }) => {
      const since = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
      await page.addInitScript(([choice, day]) => {
        localStorage.setItem('harness-theme', choice!);
        localStorage.setItem('maestro-uso-funcoes', JSON.stringify({ since: day, used: {}, kept: {} }));
      }, [theme, since]);
      await page.goto('/');
      await expect(page.getByRole('region', { name: 'Sugestão de limpeza' })).toBeVisible();
      const axe = async (): Promise<string[]> =>
        (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((violation) => `${violation.id}: ${violation.nodes[0]?.target.join(' ')}`);
      expect(await axe()).toEqual([]);
      await openHelp(page);
      expect(await axe()).toEqual([]);
      await page.getByRole('button', { name: /Como funciona o Maestro/ }).click();
      await expect(page.getByRole('dialog', { name: 'O caminho do trabalho' })).toBeVisible();
      await page.waitForTimeout(400);
      expect(await axe()).toEqual([]);
    });
  }

  test('movimento calmo só para quem não pediu menos movimento', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/');
    await openHelp(page);
    await page.getByRole('button', { name: /Como funciona o Maestro/ }).click();
    const step = page.locator('[data-work-map] > li').first();
    await expect(step).toBeVisible();
    expect(await step.evaluate((element) => getComputedStyle(element).animationName)).toBe('calm-in');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(await step.evaluate((element) => getComputedStyle(element).animationName)).toBe('none');
  });

  test('limpeza sugerida: o que não é usado há 14 dias aparece no pé do Dashboard; esconder é um clique, com Desfazer', async ({ page }) => {
    const longAgo = new Date(Date.now() - 30 * 86_400_000);
    const day = `${longAgo.getFullYear()}-${String(longAgo.getMonth() + 1).padStart(2, '0')}-${String(longAgo.getDate()).padStart(2, '0')}`;
    await page.addInitScript((since) => {
      if (!sessionStorage.getItem('uso-posto')) {
        localStorage.setItem('maestro-uso-funcoes', JSON.stringify({ since, used: {}, kept: {} }));
        sessionStorage.setItem('uso-posto', '1');
      }
    }, day);
    await page.goto('/');
    const offer = page.getByRole('region', { name: 'Sugestão de limpeza' });
    await expect(offer).toBeVisible();
    await expect(offer).toContainText(/Você não usa .+ há \d+ dias\./);
    const hide = offer.getByRole('button', { name: /^Esconder/ });
    await hide.click();
    await expect(offer).toContainText('Pronto, escondido');
    const hidden = await page.evaluate(() => JSON.parse(localStorage.getItem('maestro-funcoes-escondidas') ?? '[]') as string[]);
    expect(hidden.length).toBeGreaterThan(0);
    expect(hidden).not.toContain('incidents');

    await offer.getByRole('button', { name: 'Desfazer' }).click();
    const back = await page.evaluate(() => JSON.parse(localStorage.getItem('maestro-funcoes-escondidas') ?? '[]') as string[]);
    expect(back).toEqual([]);
    // Respondida, a sugestão espera uma semana.
    await expect(page.getByRole('region', { name: 'Sugestão de limpeza' })).toHaveCount(0);
  });

  test('"Manter" fecha a sugestão e avisa que não pergunta de novo tão cedo', async ({ page }) => {
    const longAgo = new Date(Date.now() - 30 * 86_400_000);
    const day = `${longAgo.getFullYear()}-${String(longAgo.getMonth() + 1).padStart(2, '0')}-${String(longAgo.getDate()).padStart(2, '0')}`;
    await page.addInitScript((since) => localStorage.setItem('maestro-uso-funcoes', JSON.stringify({ since, used: {}, kept: {} })), day);
    await page.goto('/');
    const offer = page.getByRole('region', { name: 'Sugestão de limpeza' });
    await offer.getByRole('button', { name: 'Manter' }).click();
    await expect(page.getByText('Certo, fica. Não pergunto de novo tão cedo.')).toBeVisible();
    await expect(offer).toHaveCount(0);
  });
});
