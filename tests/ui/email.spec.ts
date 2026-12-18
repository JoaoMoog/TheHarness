import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { openConnection, openMyTasks } from './tabs';

/**
 * Os e-mails do Outlook (18/12): o mesmo login do Microsoft 365 lê a caixa de
 * entrada, e o e-mail que marca a pessoa com @ vira pedido, ao lado dos do
 * Teams, com o ícone de e-mail e o link para o Outlook. O resto (agradecimento,
 * robô, comunicado para todos) fica de fora. O protótipo roda o mesmo código
 * do app, com o Outlook de mentira.
 */
test('o e-mail que marca você vira pedido, e dá para desconsiderar', async ({ page }) => {
  await page.goto('/#conexoes');
  const m365 = await openConnection(page, 'Microsoft 365');
  await m365.getByRole('button', { name: 'Desconectar' }).click();
  // A permissão nova está no passo a passo do Entra ID e no pedido para a TI.
  await m365.getByText('Como cadastrar o aplicativo no Entra ID (uma vez só)').click();
  await expect(m365).toContainText('Mail.Read');
  await m365.getByLabel('ID do aplicativo').fill('7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f');
  await m365.getByRole('button', { name: 'Conectar', exact: true }).click();
  await expect(m365.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(m365).toContainText('E-mail: lendo os e-mails que te marcam');
  await expect(m365).toContainText('o Maestro não responde, não move nem marca e-mail como lido');

  await page.keyboard.press('Escape');
  await page.goto('/#sala');
  const tasks = await openMyTasks(page);
  // Os pedidos têm o lugar deles no alto de Tarefas (0.109.0), ao lado do board.
  await expect(tasks.locator('[data-kpi="requests"]')).toContainText('e-mail');
  await tasks.locator('[data-kpi="requests"]').click();
  const screen = tasks.locator('[data-tasks-place="requests"]');
  const email = screen.getByRole('listitem').filter({ hasText: 'E-mail · Boletos com juros em dobro' });
  await expect(email).toHaveCount(1, { timeout: 10_000 });
  await expect(email.getByRole('link', { name: /E-mail · Boletos com juros em dobro/ })).toHaveAttribute('href', /outlook\.office\.com/);
  // Agradecimento, aviso de robô e comunicado para todos não viram pedido.
  await expect(screen).not.toContainText('Valeu pela ajuda');
  await expect(screen).not.toContainText('fatura');
  await expect(screen).not.toContainText('refeitório');

  const results = await new AxeBuilder({ page }).include('main').analyze();
  expect(results.violations.filter((violation) => violation.impact === 'critical' || violation.impact === 'serious')).toEqual([]);

  // Não é pedido para mim: o X tira da lista, e nada vai para o Outlook.
  await email.locator('[data-loose-ignore]').click();
  await expect(screen.getByRole('listitem').filter({ hasText: 'Boletos com juros em dobro' })).toHaveCount(0);
});
