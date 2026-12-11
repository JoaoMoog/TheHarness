import { expect, test } from '@playwright/test';

/** Votar num pull request pelo app, sem ir ao Azure. */

test.describe('aprovar um pull request pelo Maestro', () => {
  test('"Aprovar" na lista de PRs para revisar envia o voto e o PR sai da lista', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /PRs para revisar/ }).click();
    const dialog = page.getByRole('dialog', { name: 'PRs para revisar' });
    await expect(dialog.getByText('Tela de comprovante com QR code')).toBeVisible();
    await dialog.getByRole('button', { name: 'Aprovar no Azure: Tela de comprovante com QR code' }).click();
    await expect(page.getByText('Aprovado no Azure: Tela de comprovante com QR code')).toBeVisible();
    await expect(dialog.getByText('Tela de comprovante com QR code')).toHaveCount(0);
    await expect(dialog.getByText('Aprovação por alçada de valor')).toBeVisible();
  });

  test('"Outro voto" traz os outros votos do Azure; "Aguardar o autor" mantém o PR esperando você', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /PRs para revisar/ }).click();
    const dialog = page.getByRole('dialog', { name: 'PRs para revisar' });
    await dialog.getByRole('button', { name: 'Outro voto: Aprovação por alçada de valor' }).click();
    const others = dialog.getByRole('group', { name: 'Outro voto: Aprovação por alçada de valor' });
    for (const name of ['Aprovar com sugestões', 'Aguardar o autor', 'Rejeitar']) await expect(others.getByRole('button', { name })).toBeVisible();
    await expect(others.getByRole('button', { name: 'Tirar meu voto' })).toHaveCount(0);
    await others.getByRole('button', { name: 'Aguardar o autor' }).click();
    await expect(page.getByText('Pedido de ajuste enviado ao autor: Aprovação por alçada de valor')).toBeVisible();
    await expect(dialog.getByText('Aprovação por alçada de valor')).toBeVisible();
  });
});
