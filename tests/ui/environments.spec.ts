import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test.describe('Ambientes', () => {
  test('mostra dev, homologação e produção lado a lado, e o histórico de quem subiu', async ({ page }) => {
    await page.goto('/#ambientes');
    await expect(page.getByRole('heading', { level: 1, name: 'Ambientes' })).toBeVisible();

    const side = page.getByRole('region', { name: 'Lado a lado' }).or(page.locator('section', { has: page.getByRole('heading', { name: 'Lado a lado' }) }));
    for (const environment of ['Desenvolvimento', 'Homologação', 'Produção']) {
      await expect(side.getByRole('heading', { level: 3, name: environment }).first()).toBeVisible();
    }
    await expect(side.getByText('Cálculo de juros', { exact: false }).first()).toBeVisible();

    const history = page.locator('section', { has: page.getByRole('heading', { name: 'Histórico e auditoria' }) });
    await expect(history.getByText('No ar em Produção').first()).toBeVisible();
    await expect(history.getByText('Quem: voce@empresa.com.br').first()).toBeVisible();

    // Só produção, e só o que chegou.
    await history.getByText('Produção', { exact: true }).click();
    await history.getByText('Só o que chegou').click();
    await expect(history.getByText('Pull request para Desenvolvimento aberto')).toHaveCount(0);
    await expect(history.getByText('No ar em Produção').first()).toBeVisible();

    // Procurar pelo card.
    await history.getByRole('searchbox').fill('4412');
    await expect(history.locator('li').filter({ hasText: 'No ar em Produção' })).toHaveCount(1);

    const [download] = await Promise.all([page.waitForEvent('download'), history.getByRole('button', { name: 'Exportar CSV' }).click()]);
    expect(download.suggestedFilename()).toMatch(/^mharness-historico-\d{4}-\d{2}-\d{2}\.csv$/);
    const csv = await readFile((await download.path())!, 'utf8');
    expect(csv).toContain('Quando;Ambiente;O que;Tarefas');
    expect(csv).toContain('4412');
  });

  test('uma subida feita no app entra no histórico na hora', async ({ page }) => {
    // Meio-dia: os dados de exemplo marcam uma subida para as 23:00, e depois disso ela já teria disparado sozinha.
    await page.clock.install({ time: new Date('2026-11-25T15:00:00Z') });
    await page.goto('/#subidas');
    const row = page.getByRole('row').filter({ hasText: 'Limite do PIX por horário' });
    await row.getByRole('button', { name: /Subir para/ }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Abrir Pull Request' }).click();
    await expect(dialog).toBeHidden();
    await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: 'Ambientes' }).click();
    const history = page.locator('section', { has: page.getByRole('heading', { name: 'Histórico e auditoria' }) });
    const first = history.locator('li').first();
    await expect(first).toContainText('Limite do PIX por horário');
    await expect(first).toContainText('Pull request para Homologação aberto');
    await expect(first).toContainText('Quem: voce@empresa.com.br');
  });

  test('no celular, nada rola para o lado', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/#ambientes');
    await expect(page.getByRole('heading', { level: 1, name: 'Ambientes' })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBe(0);
  });
});
