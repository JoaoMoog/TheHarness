import { expect, test } from '@playwright/test';
import { openTab } from './tabs';

test.describe('Erro em produção, estimativa e bibliotecas', () => {
  test('o alarme de produção aparece na Sala e vira card de bug com o agente', async ({ page }) => {
    await page.goto('/#sala');
    const panel = page.getByRole('region', { name: 'Erros em produção' });
    await expect(panel).toBeVisible();
    // Um alarme do CloudWatch e um monitor do Datadog esperando a pessoa.
    await expect(panel.getByText('2 erros em produção esperando você')).toBeVisible();
    await expect(panel.getByText(/Provável causa: release\/2026-12-11-2200/)).toBeVisible();

    await panel.getByRole('button', { name: 'Ver os erros' }).first().click();
    await expect(panel.getByText(/NullReferenceException/).first()).toBeVisible();

    await panel.getByRole('button', { name: 'Criar o card de bug de "prod-portal-api-5xx" e chamar o agente de bug' }).click();
    await expect(panel.getByText('1 erro em produção esperando você')).toBeVisible();
    await expect(panel.getByRole('link', { name: 'Ver a tarefa' })).toBeVisible();
    await panel.getByRole('link', { name: 'Ver a tarefa' }).click();
    await expect(page.getByRole('heading', { level: 1, name: /Erro em produção:/ })).toBeVisible();
  });

  test('a tarefa mostra quanto as parecidas levaram, e quais foram', async ({ page }) => {
    await page.goto('/#tarefa-4498');
    await openTab(page, 'Custo e histórico');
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
    const panel = page.getByRole('region', { name: 'Bibliotecas e falhas de segurança' });
    await expect(panel).toBeVisible();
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
