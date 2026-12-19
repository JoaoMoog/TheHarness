import { expect, test } from '@playwright/test';

/** Inteligência › Custos: o painel para quem decide, com os dados de exemplo. */
test.describe('painel de custos', () => {
  test('mostra os números do mês, o aviso do orçamento, os gráficos e para onde o dinheiro vai', async ({ page }) => {
    await page.goto('/#custos');
    await expect(page.getByRole('heading', { level: 1, name: 'Custos' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Partes de Inteligência' }).getByRole('link', { name: 'Custos' })).toHaveAttribute('aria-current', 'page');
    // O exemplo gasta no ritmo de passar do orçamento de US$ 75.
    // 0.128.0: o aviso do orçamento abre pelo número do orçamento.
    await page.locator('[data-budget-open]').click();
    await expect(page.getByRole('dialog').getByRole('status').filter({ hasText: 'acima do orçamento de US$ 75,00' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: 'Gasto com IA' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Previsão para o mês' })).toBeVisible();
    await expect(page.getByRole('meter', { name: /usado/ })).toBeVisible();
    // Um gráfico só (18/12): o acumulado, e o por dia num clique.
    await expect(page.getByRole('img', { name: 'Acumulado no mês' })).toBeVisible();
    await page.getByRole('group', { name: 'Como ver o gasto' }).getByText('Por dia', { exact: true }).click();
    await expect(page.getByRole('img', { name: 'Gasto por dia' })).toBeVisible();
    await expect(page.getByRole('img', { name: 'Acumulado no mês' })).toHaveCount(0);
    await expect(page.getByRole('list', { name: 'Por trabalho da IA' })).toBeVisible();
    // "Para onde vai": uma aba por jeito de ver.
    await page.locator('[data-costs-where]').getByText('Sistema', { exact: true }).click();
    await expect(page.getByRole('list', { name: 'Por sistema', exact: true }).getByText('Portal de Pagamentos MM')).toBeVisible();
    // A AWS inteira, pela tag de custo, ligada ao mesmo sistema: recolhida, com o total na linha.
    const fold = page.getByRole('region', { name: 'AWS', exact: true });
    await expect(fold.getByRole('button', { name: /^Custo da AWS/ })).toContainText('no período');
    await fold.getByRole('button', { name: /^Custo da AWS/ }).click();
    const aws = page.getByRole('region', { name: 'Custo da AWS' });
    await expect(aws.getByRole('heading', { name: 'AWS no período' })).toBeVisible();
    await expect(aws.getByText(/IA e AWS juntas no período/)).toBeVisible();
    await expect(aws.getByRole('list', { name: 'Por sistema (tag de custo)' }).getByText('Portal de Pagamentos MM')).toBeVisible();
    // A tabela tem os mesmos números do gráfico.
    const daily = page.locator('[data-costs-chart="daily"]');
    await daily.getByRole('button', { name: 'Ver em tabela' }).click();
    await expect(daily.getByRole('columnheader', { name: 'GitHub Copilot' })).toBeVisible();
    // A lista de tarefas leva à tarefa.
    await page.locator('[data-costs-where]').getByText('Tarefas', { exact: true }).click();
    const tasks = page.getByRole('region', { name: 'Tarefas que mais gastaram' });
    await expect(tasks.getByRole('link').first()).toHaveAttribute('href', /#tarefa-/);
  });

  test('troca o período: mês passado sem previsão e 3 meses em semanas', async ({ page }) => {
    await page.goto('/#custos');
    await page.getByText('Mês passado', { exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Previsão para o mês' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Média por dia' })).toBeVisible();
    await page.getByText('Últimos 3 meses', { exact: true }).click();
    await expect(page.getByRole('img', { name: 'Gasto por semana' })).toBeVisible();
    await expect(page.getByRole('img', { name: 'Acumulado no mês' })).toHaveCount(0);
  });

  test('o orçamento é uma pergunta dos Ajustes', async ({ page }) => {
    await page.goto('/#ajustes');
    await expect(page.getByText('Quanto a IA pode gastar por mês?')).toBeVisible();
  });

  test('numa tela estreita, nada sai para o lado', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/#custos');
    await expect(page.getByRole('heading', { level: 1, name: 'Custos' })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
