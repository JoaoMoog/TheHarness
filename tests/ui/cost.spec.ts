import { expect, test } from '@playwright/test';

test.describe('custo por tarefa', () => {
  test('a tela dos agentes mostra o total, cada trabalho e as tarefas que mais gastaram', async ({ page }) => {
    await page.goto('/#agentes');
    await page.getByRole('tab', { name: 'Gastos' }).click();
    const panel = page.getByRole('region', { name: 'Custo por tarefa' });
    await expect(panel).toBeVisible();
    // 210,2 + 51 + 69 + 31,4 créditos = US$ 3,62, em 3 tarefas.
    await expect(panel.getByText('US$ 3,62')).toBeVisible();
    await expect(panel.getByText('em 3 tarefas')).toBeVisible();
    await expect(panel.getByText('Correção')).toBeVisible();
    await expect(panel.getByRole('link').first()).toHaveAttribute('href', '#tarefa-4389');
    await panel.getByText('Como é medido').click();
    await expect(panel.getByText(/não dá para separar por tarefa/)).toBeVisible();
    if (process.env['CUSTO_PRINTS']) await panel.screenshot({ path: `${process.env['CUSTO_PRINTS']}/custo-agentes.png` });
  });

  test('a tarefa mostra quanto já custou, por trabalho e por IA', async ({ page }) => {
    await page.goto('/#tarefa-4521');
    await page.getByRole('tab', { name: 'Custo e histórico' }).click();
    const panel = page.getByRole('region', { name: 'Custo de IA' });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('heading', { name: 'Custo de IA' })).toBeVisible();
    await expect(panel.getByText('Validar com IA')).toBeVisible();
    await expect(panel.getByText('GitHub Copilot · US$ 0,69')).toBeVisible();
    if (process.env['CUSTO_PRINTS']) await panel.screenshot({ path: `${process.env['CUSTO_PRINTS']}/custo-tarefa.png` });
  });
});
