import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const section = (page: Page, title: string) =>
  page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: title, exact: true }) });

test.describe('"explica pra mim"', () => {
  test('um pull request de colega é explicado em linguagem simples, com o impacto', async ({ page }) => {
    await page.goto('/');
    const reviews = section(page, 'Para revisar');
    const read = reviews.getByRole('article').filter({ hasText: 'Tela de comprovante com QR code' });
    await read.getByRole('button', { name: 'Explica pra mim o pull request: Tela de comprovante com QR code' }).click();
    const card = read.getByRole('region', { name: 'Em linguagem simples' });
    await expect(card).toContainText('Impacto médio', { timeout: 15_000 });
    await expect(card).toContainText('O que mudou');
    await expect(card).toContainText('Impacto:');
    await card.getByRole('button', { name: 'Fechar explicação' }).click();
    await expect(card).toHaveCount(0);
  });

  test('uma execução que falhou é explicada pelo log, sem precisar lê-lo', async ({ page }) => {
    await page.goto('/');
    const attention = page.getByRole('region', { name: 'Precisa de você' });
    await attention.getByRole('link', { name: /approver-web/ }).click();
    const why = page.getByRole('region', { name: 'Por que quebrou' });
    await why.getByRole('button', { name: /^Explica pra mim a falha/ }).click();
    const card = why.getByRole('region', { name: 'Em linguagem simples' });
    await expect(card).toContainText('O que aconteceu', { timeout: 15_000 });
    await expect(card).toContainText('npm test');
  });
});
