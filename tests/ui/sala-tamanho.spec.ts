import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * O tamanho de cada bloco da Sala (0.103.0): o canto de baixo, à direita,
 * aumenta e diminui largura e altura; o app lembra; dois cliques (ou Home) e
 * "Voltar ao de sempre" em "O que eu vejo" devolvem o tamanho de sempre.
 */

test.use({ viewport: { width: 1920, height: 1200 } });

async function drag(page: Page, grip: ReturnType<Page['locator']>, dx: number, dy: number): Promise<void> {
  await grip.scrollIntoViewIfNeeded();
  const box = (await grip.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  await page.mouse.up();
}

test.describe('o tamanho dos blocos do Dashboard', () => {
  test('o "Agora" diminui pelo canto, rola por dentro e fica assim depois de abrir de novo', async ({ page }) => {
    await page.goto('/?cenario=volume');
    const block = page.locator('[data-sized-block="needsMe"]');
    await expect(block).toBeVisible();
    const before = (await block.boundingBox())!;
    const grip = block.getByRole('button', { name: 'Mudar o tamanho: Agora' });
    // O "Agora" é um resumo baixo desde a 0.127.0: diminui até 110 para rolar por dentro.
    await drag(page, grip, -300, -(before.height - 110));
    const after = (await block.boundingBox())!;
    expect(after.width).toBeLessThan(before.width - 250);
    expect(Math.abs(after.height - 110)).toBeLessThan(12);
    // O que não cabe rola dentro do bloco.
    const inner = block.locator('[data-sized-inner]');
    expect(await inner.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    await expect(block).toHaveAttribute('data-sized', 'true');

    await page.reload();
    const again = (await page.locator('[data-sized-block="needsMe"]').boundingBox())!;
    expect(Math.abs(again.height - after.height)).toBeLessThan(2);
    expect(Math.abs(again.width - after.width)).toBeLessThan(2);

    // O botão de voltar aparece ao lado do canto e devolve o tamanho de sempre.
    await page.locator('[data-sized-block="needsMe"]').getByRole('button', { name: 'Tamanho de sempre: Agora' }).click();
    const back = (await page.locator('[data-sized-block="needsMe"]').boundingBox())!;
    expect(Math.abs(back.width - before.width)).toBeLessThan(2);
    expect(Math.abs(back.height - before.height)).toBeLessThan(2);
  });

  test('pelo teclado: setas mudam o tamanho e Home volta ao de sempre', async ({ page }) => {
    await page.goto('/');
    const block = page.locator('[data-sized-block="needsMe"]');
    const before = (await block.boundingBox())!;
    const grip = block.getByRole('button', { name: 'Mudar o tamanho: Agora' });
    await grip.focus();
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowLeft');
    const smaller = (await block.boundingBox())!;
    expect(smaller.height).toBeLessThan(before.height - 60);
    expect(smaller.width).toBeLessThan(before.width - 30);
    await page.keyboard.press('Home');
    const back = (await block.boundingBox())!;
    expect(Math.abs(back.height - before.height)).toBeLessThan(2);
  });

  test('a coluna da esquerda fica mais larga e o resto do Dashboard acompanha', async ({ page }) => {
    await page.goto('/');
    const side = page.locator('[data-sized-block="side"]');
    // A coluna logo depois da esquerda (o "Agora", 0.110.0) é a que anda junto.
    const right = page.locator('[data-room-now]');
    const before = (await side.boundingBox())!;
    const rightBefore = (await right.boundingBox())!;
    await drag(page, side.getByRole('button', { name: 'Mudar o tamanho: Coluna da esquerda' }), 200, 0);
    const after = (await side.boundingBox())!;
    expect(after.width).toBeGreaterThan(before.width + 150);
    const rightAfter = (await right.boundingBox())!;
    expect(rightAfter.x).toBeGreaterThan(rightBefore.x + 150);

    // "Voltar ao de sempre" em "O que eu vejo" devolve todos os tamanhos.
    await page.getByRole('button', { name: 'O que eu vejo' }).click();
    await page.getByRole('dialog').getByRole('button', { name: /^Voltar/ }).first().click();
    await page.keyboard.press('Escape');
    expect(Math.abs((await side.boundingBox())!.width - before.width)).toBeLessThan(2);
  });

  test('sem falhas de acessibilidade com o canto à mostra, claro e escuro', async ({ page }) => {
    await page.goto('/');
    await page.locator('[data-sized-block="needsMe"]').hover();
    for (const theme of ['light', 'dark'] as const) {
      await page.evaluate((value) => document.documentElement.classList.toggle('dark', value === 'dark'), theme);
      const result = await new AxeBuilder({ page }).include('[data-sized-block]').analyze();
      expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
    }
  });
});
