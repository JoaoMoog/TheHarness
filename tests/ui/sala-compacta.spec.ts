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

test.describe('a Sala compacta', () => {
  test('o "Agora" fica no fim da Sala, com os erros em produção em cima da fila, cada um numa linha', async ({ page }) => {
    await page.goto(VOLUME);
    const now = page.getByRole('region', { name: 'Agora' });
    const incidents = now.getByRole('region', { name: /^Erros em produção/ });
    const front = now.locator('[data-now-item]');
    await expect(incidents).toBeVisible();
    await expect(front).toBeVisible();
    const top = (await incidents.boundingBox())!;
    const below = (await front.boundingBox())!;
    // Um embaixo do outro, com a largura toda (0.65.0).
    expect(below.y).toBeGreaterThan(top.y + top.height - 1);
    // No fim da Sala: depois de Minhas tarefas e dos blocos da direita, que começam na mesma linha.
    const tasks = (await page.getByRole('region', { name: 'Minhas tarefas' }).boundingBox())!;
    expect((await now.boundingBox())!.y).toBeGreaterThan(tasks.y);
    const rightFirst = (await page.locator('[data-room-block="health"]').boundingBox())!;
    expect(Math.abs(rightFirst.y - tasks.y)).toBeLessThan(2);
    // Uma linha por erro e por item da fila.
    for (const row of await incidents.getByRole('listitem').all()) expect((await row.boundingBox())!.height).toBeLessThan(48);
    for (const row of await now.locator('[data-now-next]').all()) expect((await row.boundingBox())!.height).toBeLessThan(48);
    // O "Agora" inteiro cabe em menos da metade da tela.
    expect((await now.boundingBox())!.height).toBeLessThan(600);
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
