import { expect, test } from '@playwright/test';
import { gotoTasks } from './tabs';

test.describe('o estado do card e os filhos', () => {
  test('na tarefa, os filhos aparecem com o estado de cada um, e concluir com filhos abertos pede "mesmo assim"', async ({ page }) => {
    await page.goto('/#tarefa-3260');
    const panel = page.getByRole('region', { name: 'Estado no Azure e filhos' });
    await expect(panel.getByText('Active', { exact: true }).first()).toBeVisible();

    // Na tarefa, o estado fica numa linha; os filhos abrem pelo botão com a contagem (18/12).
    const toggle = panel.getByRole('button', { name: /^Filhos/ });
    await expect(toggle).toContainText('4 · 3 abertos');
    await toggle.click();
    const children = panel.getByRole('region', { name: /Filhos/ });
    await expect(children).toContainText('4 · 3 abertos');
    await expect(children).toContainText('Ainda faltam 3 filhos terminarem.');
    // Os abertos primeiro; o fechado por último. Uma tarefa da pessoa abre a tarefa; a de outra pessoa abre no app, nunca no Azure (0.86.0).
    await expect(children.getByRole('listitem')).toHaveText([/#4498.*Active/, /#4540.*Active/, /#4552.*Marina Duarte.*New/, /#4410.*Carlos Lima.*Closed/]);
    await expect(children.getByRole('link', { name: /#4498/ })).toHaveAttribute('href', /#tarefa-4498$/);
    await expect(children.getByRole('button', { name: /#4552/ })).toBeVisible();
    await expect(children.locator('a[href*="_workitems"]')).toHaveCount(0);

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
    await expect(panel.getByRole('button', { name: /^Filhos/ })).toContainText('nenhum');
    await panel.getByLabel('Mudar para').selectOption('Resolved');
    await panel.getByRole('button', { name: 'Mudar estado' }).click();
    await expect(page.getByText('Card #4498 agora está em “Resolved”.')).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: 'filhos abertos' })).toHaveCount(0);
  });

  test('na tela Tarefas, clicar numa Iniciativa abre o card no app: o que faz, estado e filhos, sem ir ao Azure', async ({ page }) => {
    await page.goto('/#tarefas');
    const list = await gotoTasks(page);
    // O título do card de cima não é mais um link para o Azure (0.86.0).
    await expect(list.locator('a[href*="_workitems"]')).toHaveCount(0);
    await list.getByRole('button', { name: 'Pagamentos instantâneos 2027', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Pagamentos instantâneos 2027' });
    const about = dialog.getByRole('region', { name: 'O que é e o que faz' });
    await expect(about).toContainText('Receber e pagar na hora');
    await expect(about).toContainText('O que precisa ter para terminar');
    await expect(about).toContainText('Renata Alves');
    await expect(about).toContainText('30/06/2027');
    await expect(dialog.getByRole('region', { name: /Filhos/ })).toContainText('2 · 2 abertos');
    await expect(dialog.getByRole('region', { name: /Filhos/ }).getByRole('listitem')).toHaveText([/#3100 PIX empresarial.*Active/, /#3150 Cobrança registrada.*Active/]);
    // Um filho abre na mesma janela, e de lá volta-se ao de cima.
    await dialog.getByRole('button', { name: '#3100 PIX empresarial' }).click();
    const epic = page.getByRole('dialog', { name: 'PIX empresarial' });
    await expect(epic.getByRole('region', { name: 'O que é e o que faz' })).toContainText('PIX para empresas');
    await epic.getByRole('button', { name: 'Pagamentos instantâneos 2027' }).click();
    await expect(page.getByRole('dialog', { name: 'Pagamentos instantâneos 2027' })).toBeVisible();
  });
});
