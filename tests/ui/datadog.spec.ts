import { expect, test } from '@playwright/test';

test.describe('Datadog', () => {
  test('a Sala mostra os serviços que pedem atenção primeiro, com os erros da última hora', async ({ page }) => {
    await page.goto('/#sala');
    const panel = page.getByRole('region', { name: 'Serviços no Datadog' });
    await expect(panel).toBeVisible();
    await expect(panel.getByText(/1 em alerta · 1 em aviso/)).toBeVisible();
    // Começa só com os que pedem atenção: o em alerta, o em aviso e o que tem erros subindo.
    const rows = panel.getByRole('listitem');
    await expect(rows.first()).toContainText('boletos-worker');
    await expect(rows.first()).toContainText('Em alerta');
    await expect(rows.first()).toContainText('63 erros na última hora');
    await expect(rows.first()).toContainText('subindo (eram 2 na hora anterior)');
    await expect(panel.getByText('gateway')).toHaveCount(0);
    await expect(panel.getByRole('link', { name: 'Ver os erros de boletos-worker no Datadog' })).toHaveAttribute('href', /app\.datadoghq\.com\/logs\?query=status%3Aerror%20env%3Aprod%20service%3Aboletos-worker/);

    // "Todos" mostra o resto, com paginação.
    await panel.getByText(/^Todos \(/).click();
    await expect(panel.getByText('approver-api')).toBeVisible();
    await panel.getByRole('button', { name: 'Ler agora' }).click();
    await expect(page.getByText('Datadog lido de novo.')).toBeVisible();
  });

  test('o monitor em alerta aparece em "Erros em produção", com o link para o Datadog', async ({ page }) => {
    await page.goto('/#sala');
    const panel = page.getByRole('region', { name: 'Erros em produção' });
    const item = panel.getByRole('listitem').filter({ hasText: 'boletos-worker: fila de retorno parada' });
    await expect(item.getByText('Datadog', { exact: true })).toBeVisible();
    await expect(item.getByRole('link', { name: 'Abrir no Datadog' })).toHaveAttribute('href', 'https://app.datadoghq.com/monitors/90210');
  });

  test('em Conexões, conecta com o site e o token, e desconecta', async ({ page }) => {
    await page.goto('/#conexoes');
    const card = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Datadog' }) });
    await expect(card.getByText('Conectado', { exact: true })).toBeVisible();
    await expect(card.getByText('38 ferramentas do MCP para os agentes')).toBeVisible();
    await expect(card.getByText('O app só lê o Datadog.', { exact: false })).toBeVisible();

    await card.getByRole('button', { name: 'Desconectar' }).click();
    await expect(page.getByRole('region', { name: 'Serviços no Datadog' })).toHaveCount(0);
    await expect(card.getByLabel('Site do Datadog')).toBeVisible();
    await card.getByLabel('Site do Datadog').selectOption('datadoghq.eu');
    // Sem token, não tenta: diz o que falta.
    await card.getByRole('button', { name: 'Conectar' }).click();
    await expect(page.getByText('Escreva o token do Datadog (ou as duas chaves) para conectar.')).toBeVisible();
    await card.getByLabel('Token do Datadog').fill('ddpat_exemplo');
    await card.getByRole('button', { name: 'Conectar' }).click();
    await expect(page.getByText('Token guardado, cifrado neste computador.')).toBeVisible();
    await expect(card.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 10_000 });
    await expect(card.getByText(/Conectado como datadoghq\.com · Empresa com um token do Datadog/)).toBeVisible();
  });
});
