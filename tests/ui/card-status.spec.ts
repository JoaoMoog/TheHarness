import { expect, test } from '@playwright/test';

test.describe('o estado do card e os filhos', () => {
  test('na tarefa, os filhos aparecem com o estado de cada um, e concluir com filhos abertos pede "mesmo assim"', async ({ page }) => {
    await page.goto('/#tarefa-3260');
    const panel = page.getByRole('region', { name: 'Estado no Azure e filhos' });
    await expect(panel.getByText('Active', { exact: true }).first()).toBeVisible();

    const children = panel.getByRole('region', { name: /Filhos/ });
    await expect(children).toContainText('4 · 3 abertos');
    await expect(children).toContainText('Ainda faltam 3 filhos terminarem.');
    // Os abertos primeiro; o fechado por último. Uma tarefa da pessoa abre a tarefa; a de outra pessoa, o Azure.
    await expect(children.getByRole('listitem')).toHaveText([/#4498.*Active/, /#4540.*Active/, /#4552.*Marina Duarte.*New/, /#4410.*Carlos Lima.*Closed/]);
    await expect(children.getByRole('link', { name: /#4498/ })).toHaveAttribute('href', /#tarefa-4498$/);
    await expect(children.getByRole('link', { name: /#4552/ })).toHaveAttribute('href', /_workitems\/edit\/4552$/);

    // Os estados vêm do Azure, sem o atual.
    const select = panel.getByLabel('Mudar para');
    await expect(select.locator('option')).toHaveText(['New (a fazer)', 'Blocked (em andamento)', 'Resolved (resolvido)', 'Closed (concluído)', 'Removed (removido)']);
    await select.selectOption('Closed');
    await panel.getByRole('button', { name: 'Mudar estado' }).click();
    const warning = panel.getByRole('alert');
    await expect(warning).toContainText('Este card ainda tem 3 filhos abertos');
    await expect(warning).toContainText('#4552 Boleto com desconto até o vencimento · New · Marina Duarte');
    await warning.getByRole('button', { name: 'Voltar' }).click();
    await expect(warning).toHaveCount(0);

    await panel.getByRole('button', { name: 'Mudar estado' }).click();
    await panel.getByRole('button', { name: 'Mudar para “Closed” mesmo assim' }).click();
    await expect(page.getByText('Card #3260 agora está em “Closed”.')).toBeVisible();
    await expect(panel.getByLabel('Mudar para').locator('option')).toHaveText(['New (a fazer)', 'Active (em andamento)', 'Blocked (em andamento)', 'Resolved (resolvido)', 'Removed (removido)']);
  });

  test('um card sem filhos abertos muda direto, e a tarefa acompanha', async ({ page }) => {
    await page.goto('/#tarefa-4498');
    const panel = page.getByRole('region', { name: 'Estado no Azure e filhos' });
    await expect(panel).toContainText('Este card não tem filhos no Azure.');
    await panel.getByLabel('Mudar para').selectOption('Resolved');
    await panel.getByRole('button', { name: 'Mudar estado' }).click();
    await expect(page.getByText('Card #4498 agora está em “Resolved”.')).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: 'filhos abertos' })).toHaveCount(0);
  });

  test('na Sala de controle, um card de cima abre o estado e os filhos dele numa janela', async ({ page }) => {
    await page.goto('/');
    const list = page.getByRole('list', { name: 'As outras' });
    await list.getByRole('button', { name: 'Ver estado e filhos de Pagamentos instantâneos 2027' }).click();
    const dialog = page.getByRole('dialog', { name: '#3001 Pagamentos instantâneos 2027' });
    await expect(dialog.getByRole('region', { name: /Filhos/ })).toContainText('2 · 2 abertos');
    await expect(dialog.getByRole('region', { name: /Filhos/ }).getByRole('listitem')).toHaveText([/#3100 PIX empresarial.*Active/, /#3150 Cobrança registrada.*Active/]);
  });
});
