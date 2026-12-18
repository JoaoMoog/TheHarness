import { expect, test } from '@playwright/test';
import { gotoTasks, openConnection, openMyTasks } from './tabs';
import type { Page } from '@playwright/test';

/**
 * O Microsoft 365 conectado (o calendário e o Teams com um login só): o passo a
 * passo do aplicativo no Entra ID, o login, e as mensagens que viram pedidos sozinhas, com o tipo do card e o tamanho, como o
 * protótipo os mostra (o mesmo código do app, com o Teams de mentira).
 */

const card = (page: Page, name: string) => openConnection(page, name);

test('o Microsoft 365 entra uma vez para o calendário e o Teams, e as mensagens viram pedidos com o tipo e o tamanho', async ({ page }) => {
  await page.goto('/#conexoes');
  // Um cartão só: o Teams não aparece mais sozinho.
  await expect(page.locator('[data-connection-tile="teams"]')).toHaveCount(0);
  const m365 = await card(page, 'Microsoft 365');
  // Nos dados de exemplo, o calendário já entrou antes, separado: o Teams ainda não entrou com este login.
  await expect(m365).toContainText('Teams: ainda não entrou com este login');
  await m365.getByRole('button', { name: 'Desconectar' }).click();

  // O que cadastrar no Entra ID está no próprio cartão, com o pedido pronto para a TI.
  await m365.getByText('Como cadastrar o aplicativo no Entra ID (uma vez só)').click();
  await expect(m365).toContainText('http://localhost');
  await expect(m365).toContainText('Chat.Read');
  await expect(m365).toContainText('Calendars.ReadWrite');
  await expect(m365).toContainText('Permitir fluxos de cliente público');

  await m365.getByLabel('ID do aplicativo').fill('7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f');
  await m365.getByRole('button', { name: 'Conectar', exact: true }).click();
  await expect(m365.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 10_000 });
  // Um login, os dois ligados.
  await expect(m365).toContainText('Calendário: lendo as suas reuniões');
  await expect(m365).toContainText('Teams: lendo as suas conversas');
  // O "valeu, pessoal!" fica de fora; o pedido em duas mensagens seguidas vira um só.
  await expect(m365).toContainText('Última leitura: 3 mensagens novas, 2 viraram pedidos.', { timeout: 10_000 });

  // O card no board: para aprovar (padrão) ou sozinho.
  await m365.getByLabel('Quando um pedido do Teams ou do e-mail vira tarefa').selectOption('fazer');
  await expect(page.getByRole('status')).toContainText('Vale para os próximos pedidos do Teams e do e-mail.');

  await page.goto('/#tarefas');
  const mine = await gotoTasks(page, 'requests');
  const bug = mine.getByRole('listitem').filter({ hasText: 'data de vencimento errada' });
  await expect(bug).toContainText('Bug');
  await expect(bug).toContainText('Rápida');
  const report = mine.getByRole('listitem').filter({ hasText: 'relatório novo de inadimplência' });
  await expect(report).toContainText('Feature');
  await expect(report).toContainText('Demorada');

  // Rápidas e demoradas separadas com um clique.
  // Na tela Tarefas (0.77.0).
  const screen = await openMyTasks(page);
  await screen.locator('[data-tasks-filters]').click();
  await page.getByRole('group', { name: 'Mostrar tarefas' }).getByRole('button', { name: 'Rápidas' }).click();
  await page.keyboard.press('Escape');
  // Os pedidos ainda sem tarefa têm o lugar deles, no alto da tela (0.109.0), e seguem o mesmo filtro.
  await screen.locator('[data-kpi="requests"]').click();
  const list = screen.locator('[data-tasks-place="requests"]');
  await expect(list.getByRole('listitem').filter({ hasText: 'data de vencimento errada' })).toBeVisible();
  await expect(list.getByRole('listitem').filter({ hasText: 'relatório novo de inadimplência' })).toHaveCount(0);
});
