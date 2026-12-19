import { expect, test } from '@playwright/test';
import { openTab } from './tabs';

test.describe('Produção: sala de guerra, hotfix e custo da AWS', () => {
  test('aceitar o erro abre a sala de guerra; anotar, mandar o status e fechar escreve o relatório', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await page.goto('/#sala');
    const panel = page.getByRole('region', { name: 'Erros em produção' });
    await panel.getByRole('button', { name: 'Criar card e chamar o agente: prod-portal-api-5xx' }).click();
    await panel.getByRole('button', { name: 'Abrir a sala de guerra de prod-portal-api-5xx' }).first().click();

    // A sala de guerra é um modal por cima da Sala (0.43.0).
    await expect(page.getByRole('dialog', { name: 'Incidente: prod-portal-api-5xx' })).toBeVisible();
    const timeline = page.getByRole('region', { name: 'Linha do tempo' });
    await expect(timeline.getByText('Sala de guerra aberta.')).toBeVisible();
    await timeline.getByLabel('Anotar na linha do tempo').fill('Reiniciei o serviço de boletos');
    await timeline.getByRole('button', { name: 'Anotar' }).click();
    await expect(timeline.getByText('Reiniciei o serviço de boletos')).toBeVisible();

    const status = page.getByRole('region', { name: 'Mensagem para o time' });
    await expect(status.getByText(/\[Incidente em produção\] prod-portal-api-5xx/)).toBeVisible();
    await status.getByRole('button', { name: 'Copiar e marcar como enviada' }).click();
    await expect(status.getByText(/Última enviada às/)).toBeVisible();

    const close = page.getByRole('region', { name: 'Fechar o incidente' });
    await close.getByRole('button', { name: 'Fechar o incidente' }).click();
    await close.getByLabel('O que quem usa sentiu (opcional)').fill('Segunda via fora por 20 minutos');
    await close.getByRole('button', { name: 'Fechar e escrever o relatório' }).click();
    const report = page.getByRole('region', { name: 'Relatório pós-incidente' });
    await expect(report.getByText('Escrito pela IA')).toBeVisible({ timeout: 10_000 });
    await report.getByRole('button', { name: /Criar (o card|os \d+ cards) de ação no Azure/ }).click();
    await expect(report.getByRole('link', { name: /^Card \d+/ }).first()).toBeVisible();
    await expect(report.getByRole('button', { name: /Criar (o card|os \d+ cards) de ação no Azure|Criando os cards/ })).toHaveCount(0, { timeout: 10_000 });
    expect(errors).toEqual([]);
  });

  test('o hotfix começa pela sala de guerra e mostra os passos na tarefa', async ({ page }) => {
    await page.goto('/#sala');
    const panel = page.getByRole('region', { name: 'Erros em produção' });
    await panel.getByRole('button', { name: 'Criar card e chamar o agente: prod-portal-api-5xx' }).click();
    await panel.getByRole('button', { name: 'Abrir a sala de guerra de prod-portal-api-5xx' }).first().click();
    await page.getByRole('button', { name: 'Começar hotfix' }).click();
    await expect(page.getByRole('heading', { level: 1, name: /Erro em produção:/ })).toBeVisible();
    // O agente de bug começa sozinho e a tarefa abre nos Agentes: o hotfix fica no Resumo.
    const hotfix = page.getByRole('region', { name: 'Hotfix' });
    await expect(async () => {
      await openTab(page, 'Resumo');
      await expect(hotfix.getByText(/hotfix\//).first()).toBeVisible({ timeout: 1000 });
    }).toPass();
    // Sem o motivo, não sobe.
    await expect(hotfix.getByRole('button', { name: 'Subir agora' })).toBeDisabled();
    await hotfix.getByLabel('Por que subir agora (fica registrado)').fill('Segunda via fora do ar');
    await hotfix.getByRole('button', { name: 'Subir agora' }).click();
    // Em produção, a volta para a dev espera o ok da pessoa (0.44.0): nada de PR sozinho.
    await expect(async () => {
      await openTab(page, 'Resumo');
      await expect(hotfix.getByRole('button', { name: 'Levar para a dev agora' })).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 20_000 });
    await expect(hotfix.getByRole('link', { name: /→ develop/ })).toHaveCount(0);
    await hotfix.getByRole('button', { name: 'Levar para a dev agora' }).click();
    await expect(async () => {
      await openTab(page, 'Resumo');
      await expect(hotfix.getByText('Hotfix concluído: em produção e a caminho da dev.')).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 20_000 });
    // No fim, a correção volta para a dev por pull request, e a exceção ao congelamento fica registrada.
    await expect(hotfix.getByRole('link', { name: /→ develop/ }).first()).toBeVisible();
    await expect(hotfix.getByText(/Motivo: Segunda via fora do ar/)).toBeVisible();
  });

  test('o Dashboard mostra o total da AWS na semana e leva ao custo por sistema, em Custos', async ({ page }) => {
    await page.goto('/#sala');
    // Sem aumento depois de uma Subida, o custo está "Tudo certo": um clique na linha do pé abre o bloco.
    await page.getByRole('region', { name: 'Blocos guardados' }).getByRole('button', { name: 'Mostrar Custo da AWS' }).click();
    const cost = page.getByRole('region', { name: 'Custo da AWS' });
    await expect(cost).toBeVisible();
    await expect(cost.getByText(/Últimos 7 dias/)).toBeVisible();
    await cost.getByRole('link', { name: 'Por sistema, em Custos' }).click();
    const bySystem = page.getByRole('region', { name: 'Custo da AWS por sistema, na última semana' });
    await expect(bySystem.getByText(/na semana/).first()).toBeVisible();
    await expect(bySystem.getByRole('img', { name: /Custo por dia de/ }).first()).toBeVisible();
  });
});
