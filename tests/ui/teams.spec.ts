import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * O Teams conectado: o passo a passo do aplicativo no Entra ID, o login, e as
 * mensagens que viram pedidos sozinhas, com o tipo do card e o tamanho, como o
 * protótipo os mostra (o mesmo código do app, com o Teams de mentira).
 */

const card = (page: Page, name: string) => page.getByRole('listitem').filter({ has: page.getByRole('heading', { level: 2, name, exact: true }) });

test('o Teams se conecta com o aplicativo do Entra ID e as mensagens viram pedidos com o tipo e o tamanho', async ({ page }) => {
  await page.goto('/#conexoes');
  const teams = card(page, 'Teams');
  // O que cadastrar no Entra ID está no próprio cartão, com o pedido pronto para a TI.
  await teams.getByText('Como cadastrar o aplicativo no Entra ID (uma vez só)').click();
  await expect(teams).toContainText('http://localhost');
  await expect(teams).toContainText('Chat.Read');
  await expect(teams).toContainText('Permitir fluxos de cliente público');

  await teams.getByLabel('ID do aplicativo').fill('7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f');
  await teams.getByRole('button', { name: 'Conectar' }).click();
  await expect(teams.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(teams).toContainText('O app só lê as suas conversas');
  // O "valeu, pessoal!" fica de fora; o pedido em duas mensagens seguidas vira um só.
  await expect(teams).toContainText('Última leitura: 4 mensagens novas, 2 viraram pedidos.', { timeout: 10_000 });

  // O card no board: para aprovar (padrão) ou sozinho.
  await teams.getByLabel('Quando um pedido do Teams vira tarefa').selectOption('fazer');
  await expect(page.getByRole('status')).toContainText('Vale para os próximos pedidos do Teams.');

  await page.goto('/#sala');
  const mine = page.getByRole('list', { name: 'As outras' });
  const bug = mine.getByRole('listitem').filter({ hasText: 'data de vencimento errada' });
  await expect(bug).toContainText('Bug');
  await expect(bug).toContainText('Rápida');
  const report = mine.getByRole('listitem').filter({ hasText: 'relatório novo de inadimplência' });
  await expect(report).toContainText('Feature');
  await expect(report).toContainText('Demorada');

  // Rápidas e demoradas separadas com um clique.
  await page.getByRole('group', { name: 'Mostrar tarefas' }).getByRole('button', { name: 'Rápidas' }).click();
  await expect(bug).toBeVisible();
  await expect(report).toHaveCount(0);
});
