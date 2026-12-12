import { expect, test } from '@playwright/test';

test.describe('"explica pra mim"', () => {
  test('um pull request de colega é explicado em linguagem simples, com o impacto', async ({ page }) => {
    await page.goto('/#sala');
    // Os PRs de colegas ficam atrás do número "PRs para revisar", com a revisão da IA e o "Explica pra mim".
    await page.getByRole('button', { name: /^PRs para revisar:/ }).click();
    const reviews = page.getByRole('dialog', { name: 'PRs para revisar' });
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
    await page.goto('/#sala');
    await page.getByRole('list', { name: 'As outras' }).getByRole('listitem').filter({ hasText: 'Aprovação em lote' }).getByRole('link', { name: 'Ver por que quebrou' }).click();
    const why = page.getByRole('region', { name: 'Por que quebrou' });
    await why.getByRole('button', { name: /^Explica pra mim a falha/ }).click();
    const card = why.getByRole('region', { name: 'Em linguagem simples' });
    await expect(card).toContainText('O que aconteceu', { timeout: 15_000 });
    await expect(card).toContainText('npm test');
  });
});
