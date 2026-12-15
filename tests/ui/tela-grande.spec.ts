import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

/**
 * Num monitor grande (1920 x 1200), os Ajustes aproveitam a largura: o
 * "Nesta página" vira uma coluna parada à esquerda, as perguntas e os outros
 * cartões vão em duas colunas, e a página fica bem mais curta. No notebook e
 * no celular, nada disso atrapalha.
 */

const box = async (locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> => {
  const found = await locator.boundingBox();
  if (!found) throw new Error('sem caixa');
  return found;
};

const pageHeight = (page: Page): Promise<number> => page.evaluate(() => document.querySelector<HTMLElement>('[data-screen-scroller]')?.scrollHeight ?? 0);

test.describe('num monitor grande', () => {
  test.use({ viewport: { width: 1920, height: 1200 } });

  test('Ajustes: o índice fica à esquerda, as perguntas e os cartões em duas colunas', async ({ page }) => {
    await page.goto('/#ajustes');
    const index = page.getByRole('navigation', { name: 'Nesta página' });
    const automatic = page.getByRole('region', { name: 'Automático' });
    await expect(automatic).toBeVisible();
    // O índice está ao lado do conteúdo, não em cima dele.
    expect((await box(index)).x + (await box(index)).width).toBeLessThan((await box(automatic)).x);

    // Grupos de perguntas lado a lado.
    const ai = await box(page.getByRole('region', { name: 'Inteligência artificial' }));
    const quality = await box(page.getByRole('region', { name: 'Qualidade antes da homologação' }));
    expect(quality.x).toBeGreaterThan(ai.x + ai.width - 1);
    expect(Math.abs(quality.y - ai.y)).toBeLessThan(2);

    // Os outros cartões também: Tarefa atual numa coluna, Subidas para produção na outra.
    const current = await box(page.getByRole('region', { name: 'Tarefa atual' }));
    const release = await box(page.getByRole('region', { name: 'Subidas para produção' }));
    expect(release.x).toBeGreaterThan(current.x + current.width - 1);

    // Nada de texto técnico em cada pergunta: os nomes ficam no Avançado.
    await expect(page.getByText(/^Em Avançado:/)).toHaveCount(0);
    // A página ficou curta (era mais de 10 mil pixels numa coluna só).
    expect(await pageHeight(page)).toBeLessThan(7000);
  });

  test('Ajustes: o índice marca a parte que está na tela e leva até ela', async ({ page }) => {
    await page.goto('/#ajustes');
    const index = page.getByRole('navigation', { name: 'Nesta página' });
    await expect(index.getByRole('button', { name: 'Automático' })).toHaveAttribute('aria-current', 'location');
    await index.getByRole('button', { name: 'Voz e conversa' }).click();
    await expect(index.getByRole('button', { name: 'Voz e conversa' })).toHaveAttribute('aria-current', 'location');
    // O índice continua à vista depois de rolar.
    await expect(index).toBeInViewport();
  });

  test('Conexões: três cartões por linha', async ({ page }) => {
    await page.goto('/#conexoes');
    const azure = await box(page.getByRole('heading', { name: 'Azure DevOps', exact: true }));
    const copilot = await box(page.getByRole('heading', { name: 'GitHub Copilot', exact: true }));
    const aws = await box(page.getByRole('heading', { name: 'AWS', exact: true }));
    expect(Math.abs(copilot.y - azure.y)).toBeLessThan(2);
    expect(Math.abs(aws.y - azure.y)).toBeLessThan(2);
  });
});

test.describe('no celular', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('Ajustes: o índice volta a ser atalhos no alto, um cartão embaixo do outro, e nada rola para o lado', async ({ page }) => {
    await page.goto('/#ajustes');
    const index = page.getByRole('navigation', { name: 'Nesta página' });
    const automatic = page.getByRole('region', { name: 'Automático' });
    await expect(automatic).toBeVisible();
    expect((await box(index)).y + (await box(index)).height).toBeLessThan((await box(automatic)).y);
    const ai = await box(page.getByRole('region', { name: 'Inteligência artificial' }));
    const spend = await box(page.getByRole('region', { name: 'Quanto gastar com a IA' }));
    expect(spend.y).toBeGreaterThan(ai.y + ai.height - 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
