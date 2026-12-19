import { expect, test } from '@playwright/test';
import { openTab, openNow } from './tabs';

test.describe('Erro em produção, estimativa e bibliotecas', () => {
  test('o alarme de produção aparece no Dashboard e vira card de bug com o agente', async ({ page }) => {
    await page.goto('/#sala');
    // No Dashboard, os erros são uma linha do "Agora" (0.127.0); o modal "Agora" tem cada um, com os botões.
    await expect(page.locator('[data-now-summary="incidents"]')).toContainText('2 erros em produção');
    await openNow(page);
    const panel = page.getByRole('region', { name: 'Erros em produção' });
    await expect(panel).toBeVisible();
    // Um alarme do CloudWatch e um monitor do Datadog esperando a pessoa.
    await expect(panel.getByText('2 erros em produção esperando você')).toBeVisible();
    // Uma linha por erro: a causa e os erros dos logs ficam no modal do incidente, que abre pelo nome.
    await expect(panel.getByText(/Provável causa/)).toHaveCount(0);
    await panel.getByRole('button', { name: 'Abrir a sala de guerra de prod-portal-api-5xx' }).click();
    const dialog = page.getByRole('dialog', { name: 'Incidente: prod-portal-api-5xx' });
    await expect(dialog.getByText(/Provável causa: release\/2026-12-11-2200/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Ver os erros' }).click();
    await expect(dialog.getByText(/NullReferenceException/).first()).toBeVisible();
    await dialog.getByRole('button', { name: 'Fechar' }).first().click();
    await expect(dialog).toHaveCount(0);

    await openNow(page);
    await panel.getByRole('button', { name: 'Criar card e chamar o agente: prod-portal-api-5xx' }).click();
    await expect(panel.getByText('1 erro em produção esperando você')).toBeVisible();
    await expect(panel.getByRole('link', { name: 'Ver a tarefa' })).toBeVisible();
    await panel.getByRole('link', { name: 'Ver a tarefa' }).click();
    await expect(page.getByRole('heading', { level: 1, name: /Erro em produção:/ })).toBeVisible();
  });

  test('muitos erros: o "Agora" mostra poucos, uma linha cada, e o resto fica em "Ver todos"', async ({ page }) => {
    await page.goto('/#sala');
    await openNow(page);
    const panel = page.getByRole('region', { name: 'Erros em produção' });
    // O que foi deixado de lado não ocupa a Sala: só os que pedem atenção.
    await expect(panel.getByRole('listitem')).toHaveCount(2);
    await expect(panel.getByText('prod-approver-api-latencia-p95')).toHaveCount(0);
    await panel.getByRole('button', { name: 'Ver todos (3)' }).click();
    const dialog = page.getByRole('dialog', { name: 'Erros em produção' });
    await expect(dialog.getByRole('listitem')).toHaveCount(2);
    await dialog.getByText('Todos (3)').click();
    await expect(dialog.getByText('prod-approver-api-latencia-p95')).toBeVisible();
    // Decidir também pelo modal do incidente.
    await dialog.getByRole('button', { name: /Abrir a sala de guerra de \[prod\] boletos-worker/ }).click();
    const one = page.getByRole('dialog', { name: /Incidente: \[prod\] boletos-worker/ });
    await one.getByRole('button', { name: 'Não é nada' }).click();
    await expect(one.getByRole('button', { name: 'Não é nada' })).toHaveCount(0);
  });

  test('a tarefa mostra quanto as parecidas levaram, e quais foram', async ({ page }) => {
    await page.goto('/#tarefa-4498');
    await openTab(page, 'Detalhes');
    const panel = page.getByRole('region', { name: 'Estimativa pelo histórico' });
    await expect(panel.getByText(/Parecidas levaram/)).toBeVisible();
    await panel.getByRole('button', { name: /As parecidas/ }).click();
    await expect(panel.getByText('Segunda via de boleto com data errada')).toBeVisible();
    await expect(panel.getByText('Uma referência, não um prazo', { exact: false })).toBeVisible();

    await panel.getByRole('button', { name: 'Pedir à IA' }).click();
    await expect(panel.getByText(/A IA escolheu as de fato parecidas/)).toBeVisible();
  });

  test('as bibliotecas com falha vêm primeiro, e o agente atualiza só o que passou nos testes', async ({ page }) => {
    await page.goto('/#ambientes');
    await page.locator('[data-desk-part="libraries"]').click();
    const panel = page.getByRole('region', { name: 'Bibliotecas e falhas de segurança' });
    await expect(panel).toBeVisible();
    // Cada projeto é uma linha recolhida; abre o projeto, depois o repositório.
    await panel.getByRole('button', { name: 'Portal de Pagamentos MM' }).click();
    await panel.getByRole('button', { name: 'portal-api', exact: true }).click();
    await panel.getByRole('button', { name: 'portal-web', exact: true }).click();
    const api = panel.getByRole('region', { name: 'portal-api' });
    await expect(api.getByText('Falha crítica').first()).toBeVisible();

    // A de versão grande não vem marcada.
    const web = panel.getByRole('region', { name: 'portal-web' });
    await expect(web.getByRole('checkbox', { name: 'Atualizar react', exact: true })).not.toBeChecked();
    await expect(web.getByRole('checkbox', { name: 'Atualizar axios', exact: true })).toBeChecked();

    // Todas, com a busca.
    await web.getByText(/^Todas/).click();
    await expect(web.getByText('em dia').first()).toBeVisible();

    await web.getByRole('button', { name: /Atualizar \d+ com o agente/ }).click();
    await expect(web.getByText('O que o agente fez')).toBeVisible({ timeout: 10_000 });
    await expect(web.getByText(/passaram nos testes|passou nos testes/)).toBeVisible();
    await expect(web.getByRole('link', { name: /Pull request !/ })).toBeVisible();
    // O que já está no pull request não vem marcado de novo.
    await expect(web.getByRole('checkbox', { name: 'Atualizar axios', exact: true })).not.toBeChecked();
    await expect(web.getByText('Já no pull request do agente').first()).toBeVisible();
  });
});
