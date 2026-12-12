import { expect, test } from '@playwright/test';

test.describe('a árvore do Azure', () => {
  test('a tarefa mostra a árvore inteira, da Iniciativa até ela; cada nível abre o estado e os filhos dele', async ({ page }) => {
    await page.goto('/#tarefa-4467');
    const tree = page.getByRole('navigation', { name: 'Onde este card fica' });
    await expect(tree.getByRole('listitem')).toHaveText([/Iniciativa\s*Portal do cliente/, /Épico\s*Autoatendimento/, /Feature\s*Extratos e relatórios/, /História\s*Este card/]);
    await tree.getByRole('button', { name: 'Extratos e relatórios' }).click();
    const dialog = page.getByRole('dialog', { name: '#3310 Extratos e relatórios' });
    await expect(dialog.getByRole('link', { name: 'Abrir no Azure' })).toHaveAttribute('href', /_workitems\/edit\/3310$/);
    await expect(dialog.getByRole('region', { name: /Filhos/ })).toContainText('3 · 2 abertos');
  });
});

test.describe('o tema', () => {
  test('o botão do cabeçalho troca entre claro e escuro, e Ajustes acompanha', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/#sala');
    // O app abre escuro por padrão, mesmo com o computador no claro.
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: 'Usar tema claro' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.getByRole('button', { name: 'Usar tema escuro' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: 'Usar tema claro' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // A escolha fica guardada.
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.getByRole('button', { name: 'Usar tema escuro' })).toBeVisible();
  });
});
