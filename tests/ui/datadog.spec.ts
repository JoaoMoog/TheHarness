import { expect, test } from '@playwright/test';
import { showServices } from './tabs';

test.describe('Datadog', () => {
  test('a Sala mostra os serviços que pedem atenção primeiro, com os erros da última hora', async ({ page }) => {
    await page.goto('/#sala');
    // Os serviços são uma aba da Saúde (0.60.0): o seletor do canto mostra quantos pedem atenção.
    await expect(page.getByRole('group', { name: 'Ver a saúde por' })).toContainText('Datadog (2)');
    await showServices(page);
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
    await expect(panel.getByRole('link', { name: 'Ver erros no Datadog: boletos-worker' })).toHaveAttribute('href', /app\.datadoghq\.com\/logs\?query=status%3Aerror%20env%3Aprod%20service%3Aboletos-worker/);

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
    await expect(item.getByText(/^Datadog · há/)).toBeVisible();
    await expect(item.getByRole('link', { name: 'Abrir no Datadog' })).toHaveAttribute('href', 'https://app.datadoghq.com/monitors/90210');
  });

  test('em Conexões, entra pelo endereço do Datadog no navegador, ou com um token, e desconecta', async ({ page }) => {
    await page.goto('/#conexoes');
    const card = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Datadog' }) });
    await expect(card.getByText('Conectado', { exact: true })).toBeVisible();
    await expect(card.getByText('38 ferramentas do MCP para os agentes')).toBeVisible();
    await expect(card.getByText('O app só lê o Datadog.', { exact: false })).toBeVisible();

    await card.getByRole('button', { name: 'Desconectar' }).click();
    await expect(page.getByRole('region', { name: 'Serviços no Datadog' })).toHaveCount(0);
    // O endereço que a pessoa usa no navegador, e o login do Datadog: sem site para escolher, sem token para colar.
    await expect(card.getByLabel('Site do Datadog')).toHaveCount(0);
    const address = card.getByLabel('Endereço do Datadog');
    await address.fill('');
    await card.getByRole('button', { name: 'Entrar no Datadog' }).click();
    await expect(page.getByText('Cole o endereço do Datadog que você usa no navegador.')).toBeVisible();
    await address.fill('https://suaempresa.datadoghq.com/monitors/manage');
    await card.getByRole('button', { name: 'Entrar no Datadog' }).click();
    await expect(card.getByText('Termine o login do Datadog no navegador que abriu e clique em Authorize. Depois volte para cá.')).toBeVisible();
    await expect(card.getByRole('button', { name: 'Usar um código' })).toHaveCount(0);
    await expect(card.getByText(/Conectado como suaempresa\.datadoghq\.com pelo login do Datadog no navegador/)).toBeVisible({ timeout: 10_000 });

    // O token fica em "Outras formas de entrar", para quando o navegador não dá.
    await card.getByRole('button', { name: 'Desconectar' }).click();
    await card.getByText('Outras formas de entrar (token)').click();
    await card.getByRole('button', { name: 'Conectar com o token' }).click();
    await expect(page.getByText('Escreva o token do Datadog (ou as duas chaves) para conectar.')).toBeVisible();
    await card.getByLabel('Token do Datadog').fill('ddpat_exemplo');
    await card.getByRole('button', { name: 'Conectar com o token' }).click();
    await expect(page.getByText('Token guardado, cifrado neste computador.')).toBeVisible();
    await expect(card.getByText(/Conectado como datadoghq\.com · Empresa com um token do Datadog/)).toBeVisible({ timeout: 10_000 });
  });
});
