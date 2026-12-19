import { expect, test } from '@playwright/test';
import { openTab, openModalRow } from './tabs';

/**
 * Custo num lugar só (0.29.0): a tela Custos tem tudo (o uso do Copilot, cada
 * trabalho com a média por vez, cada tarefa com em quê gastou e a AWS por
 * sistema); Agentes, a tarefa e a Sala mostram só um número com o link.
 */
test.describe('custo num lugar só', () => {
  test('Agentes mostra só o gasto do mês, com o caminho para Custos', async ({ page }) => {
    await page.goto('/#agentes');
    await expect(page.getByRole('tab', { name: 'Gastos' })).toHaveCount(0);
    const line = page.getByTestId('cost-summary');
    await expect(line).toContainText('Gasto da IA neste mês:');
    await line.getByRole('link', { name: 'Ver tudo em Custos' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Custos' })).toBeVisible();
  });

  test('Custos tem cada trabalho com a média por vez, e em quê cada tarefa gastou', async ({ page }) => {
    await page.goto('/#custos');
    await openModalRow(page, 'cost-by-work');
    const work = page.getByRole('region', { name: 'Média por vez de cada trabalho' });
    await expect(work.getByText('Correção')).toBeVisible();
    await expect(work.getByText(/média de US\$/).first()).toBeVisible();
    await work.getByText('Como é medido').click();
    await expect(work.getByText(/não dá para separar por tarefa/)).toBeVisible();
    await page.keyboard.press('Escape');
    await page.locator('[data-costs-where]').getByText('Tarefas', { exact: true }).click();
    const tasks = page.getByRole('region', { name: 'Tarefas que mais gastaram' });
    await tasks.getByText('Em quê (desde o começo da tarefa)').first().click();
    await expect(tasks.getByText(/\d+ vez/).first()).toBeVisible();
  });

  test('a tarefa mostra quanto já custou e com qual IA, e leva a Custos', async ({ page }) => {
    await page.goto('/#tarefa-4521');
    await openTab(page, 'Detalhes');
    const panel = page.getByRole('region', { name: 'Custo de IA' });
    await expect(panel.getByText('GitHub Copilot · US$ 0,69')).toBeVisible();
    await expect(panel.getByRole('link', { name: 'Ver tudo em Custos' })).toHaveAttribute('href', '#custos');
  });
});
