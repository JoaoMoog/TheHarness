import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { openMoreActions, showTimeline } from './tabs';

/**
 * A Sala compacta (0.59.0): o "Agora" com os erros em produção ao lado da fila e
 * uma linha por item, os blocos com menos altura (saúde, linha do tempo, Fluxo ao
 * vivo), "Mais ações" em grupos e um lugar só para anotar pedido. Com o exemplo de
 * um time grande (`?cenario=volume`) e o monitor de 1920×1200 do dia a dia.
 */

const VOLUME = '/?cenario=volume';

test.use({ viewport: { width: 1920, height: 1200 } });

test.describe('a Sala compacta', () => {
  test('no monitor grande, os erros em produção ficam ao lado da fila do "Agora", cada um numa linha', async ({ page }) => {
    await page.goto(VOLUME);
    const now = page.getByRole('region', { name: 'Agora' });
    const incidents = now.getByRole('region', { name: /^Erros em produção/ });
    const front = now.locator('[data-now-item]');
    await expect(incidents).toBeVisible();
    await expect(front).toBeVisible();
    const left = (await incidents.boundingBox())!;
    const right = (await front.boundingBox())!;
    // Lado a lado: a fila começa à direita dos erros, na mesma altura.
    expect(right.x).toBeGreaterThan(left.x + left.width - 1);
    expect(Math.abs(right.y - left.y)).toBeLessThan(40);
    // Uma linha por erro e por item da fila.
    for (const row of await incidents.getByRole('listitem').all()) expect((await row.boundingBox())!.height).toBeLessThan(48);
    for (const row of await now.locator('[data-now-next]').all()) expect((await row.boundingBox())!.height).toBeLessThan(48);
    // O "Agora" inteiro cabe em pouco mais de um quarto da tela.
    expect((await now.boundingBox())!.height).toBeLessThan(340);
    // O aviso diz de onde veio, não só "Aviso".
    await expect(now.locator('[data-now-next]').first()).not.toContainText(/^Aviso/);
  });

  test('anotar pedido tem um lugar só: o botão do alto; Minhas tarefas não repete a caixa', async ({ page }) => {
    await page.goto(VOLUME);
    await expect(page.getByRole('region', { name: 'Minhas tarefas' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Anotar um pedido' })).toHaveCount(0);
    await page.getByRole('main').getByRole('button', { name: 'Novo pedido ou card' }).click();
    await expect(page.getByRole('dialog', { name: 'Novo pedido ou card' })).toBeVisible();
  });

  test('a linha do tempo para em três linhas por raia, e "+N" mostra o resto', async ({ page }) => {
    await page.goto(VOLUME);
    // O Fluxo ao vivo e a Linha do tempo são um bloco só (0.60.0): o seletor do canto troca o jeito de ver.
    await showTimeline(page);
    const timeline = page.getByRole('region', { name: 'Linha do tempo' });
    const more = timeline.getByRole('button', { name: /^Pull requests: mais \d+ escondidos/ });
    await expect(more).toBeVisible();
    const before = (await timeline.boundingBox())!.height;
    await more.click();
    await expect(timeline.getByRole('button', { name: 'Pull requests: mostrar menos' })).toBeVisible();
    expect((await timeline.boundingBox())!.height).toBeGreaterThan(before + 100);
  });

  test('a saúde por repositório mostra uma linha por célula, com o texto inteiro ao passar o mouse', async ({ page }) => {
    await page.goto('/');
    const health = page.getByRole('region', { name: 'Saúde por repositório' });
    const cell = health.getByLabel(/approver-web.*Desenvolvimento/);
    await expect(cell).toBeVisible();
    expect((await cell.boundingBox())!.height).toBeLessThanOrEqual(34);
    await expect(cell).toHaveAttribute('title', /aprova em lote/);
  });

  test('"Mais ações" separa as ações por assunto', async ({ page }) => {
    await page.goto(VOLUME);
    await openMoreActions(page);
    const menu = page.getByRole('dialog', { name: 'Mais ações' });
    for (const group of ['Subir e pipelines', 'Seu tempo', 'Para o time', 'Olhar e entender']) {
      await expect(menu.getByRole('heading', { level: 3, name: group })).toBeVisible();
    }
    await expect(menu.getByRole('region', { name: 'Subir e pipelines' }).getByRole('button', { name: 'Agendar Subida' })).toBeVisible();
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`a Sala de um time grande passa nas regras de acessibilidade (tema ${theme === 'light' ? 'claro' : 'escuro'})`, async ({ page }) => {
      await page.addInitScript((choice) => localStorage.setItem('harness-theme', choice), theme);
      await page.goto(VOLUME);
      await expect(page.locator('[data-now-item]')).toBeVisible();
      await page.waitForTimeout(400);
      const result = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect(result.violations.map((violation) => `${violation.id}: ${violation.nodes[0]?.target.join(' ')}`)).toEqual([]);
    });
  }
});
