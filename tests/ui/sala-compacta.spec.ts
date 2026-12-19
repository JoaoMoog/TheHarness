import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { openMoreActions } from './tabs';

/**
 * A Sala compacta (0.59.0): o "Agora" com os erros em produção ao lado da fila e
 * uma linha por item, os blocos com menos altura (saúde, linha do tempo, Fluxo ao
 * vivo), "Mais ações" em grupos e um lugar só para anotar pedido. Com o exemplo de
 * um time grande (`?cenario=volume`) e o monitor de 1920×1200 do dia a dia.
 */

const VOLUME = '/?cenario=volume';

test.use({ viewport: { width: 1920, height: 1200 } });

test.describe('o Dashboard compacto', () => {
  test('o "Agora" fica numa coluna ao lado do painel dos ambientes, com os erros em produção em cima da fila, cada um numa linha', async ({ page }) => {
    await page.goto(VOLUME);
    // Desde a 0.127.0 o "Agora" é um resumo: os erros numa linha, a coisa mais importante e as próximas, uma linha cada.
    const now = page.getByRole('region', { name: 'Agora' });
    const incidents = now.locator('[data-now-summary="incidents"]');
    const front = now.locator('[data-now-summary][data-front]');
    await expect(incidents).toBeVisible();
    await expect(front).toBeVisible();
    const top = (await incidents.boundingBox())!;
    const below = (await front.boundingBox())!;
    // Um embaixo do outro, com a largura toda (0.65.0).
    expect(below.y).toBeGreaterThan(top.y + top.height - 1);
    // Numa coluna ao lado do painel dos ambientes (0.115.0), começando na mesma linha (0.110.0: a Sala cabe numa tela, sem rolar).
    const tasks = (await page.locator('[data-room-dashboard]').boundingBox())!;
    const nowBox = (await now.boundingBox())!;
    expect(nowBox.x).toBeGreaterThan(tasks.x + tasks.width);
    expect(Math.abs(nowBox.y - tasks.y)).toBeLessThan(2);
    // Uma linha por erro e por item da fila.
    // O nome do alarme cabe em até duas linhas (0.102.1, a fila do Datadog vem no fim): a linha fica baixa mesmo assim.
    for (const row of await now.locator('[data-now-summary]').all()) expect((await row.boundingBox())!.height).toBeLessThan(52);
    // O "Agora" inteiro é baixo: o detalhe fica no modal.
    expect((await now.boundingBox())!.height).toBeLessThan(320);
    // O aviso diz de onde veio, não só "Aviso".
    await expect(now.locator('[data-now-summary]:not([data-front])').nth(1)).not.toContainText(/^Aviso/);
  });

  test('anotar pedido tem um lugar só: o botão do alto', async ({ page }) => {
    await page.goto(VOLUME);
    await expect(page.locator('[data-room-dashboard]')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Anotar um pedido' })).toHaveCount(0);
    await page.getByRole('main').getByRole('button', { name: 'Novo pedido ou card' }).click();
    await expect(page.getByRole('dialog', { name: 'Novo pedido ou card' })).toBeVisible();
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
    test(`o Dashboard de um time grande passa nas regras de acessibilidade (tema ${theme === 'light' ? 'claro' : 'escuro'})`, async ({ page }) => {
      await page.addInitScript((choice) => localStorage.setItem('harness-theme', choice), theme);
      await page.goto(VOLUME);
      await expect(page.locator('[data-now-summary]').first()).toBeVisible();
      await page.waitForTimeout(400);
      const result = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect(result.violations.map((violation) => `${violation.id}: ${violation.nodes[0]?.target.join(' ')}`)).toEqual([]);
    });
  }
});
