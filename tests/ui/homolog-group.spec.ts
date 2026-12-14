import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * O grupo de homologação no Teams: escolher o grupo em Ajustes, postar a
 * funcionalidade com o roteiro e ver a resposta de quem testa chegar sozinha
 * (o Teams de mentira responde "aprovado" um pouco depois do post).
 */

const card = (page: Page, name: string) => page.getByRole('listitem').filter({ has: page.getByRole('heading', { level: 2, name, exact: true }) });

async function connectTeamsAndChooseGroup(page: Page): Promise<void> {
  await page.goto('/#conexoes');
  // O Teams entra pelo login do Microsoft 365: nos dados de exemplo, o calendário já entrou; o Teams ainda não.
  const teams = card(page, 'Microsoft 365');
  await teams.getByRole('button', { name: 'Conectar de novo' }).click();
  await expect(teams).toContainText('Teams: lendo as suas conversas', { timeout: 10_000 });
  const settings = teams.getByTestId('homolog-group-settings');
  await expect(settings).toContainText('ChatMessage.Send');
  await settings.getByRole('button', { name: 'Ver os meus grupos' }).click();
  await settings.getByLabel('Grupo', { exact: true }).selectOption({ label: 'Homologação - Pagamentos (9 pessoas)' });
  await expect(page.getByRole('status')).toContainText('Vale para as próximas tarefas em homologação.');
  // Tudo pede o ok da pessoa (0.44.0): postar sozinho é uma escolha dela.
  await expect(settings.getByLabel('Quando postar')).toHaveValue('propor');
}

test('posta a tarefa em homologação no grupo do Teams e a aprovação de quem testa chega sozinha', async ({ page }) => {
  await connectTeamsAndChooseGroup(page);
  await page.goto('/#tarefa-4467');
  const panel = page.getByTestId('homolog-group-panel');
  await expect(panel).toContainText('Teste no grupo do Teams');
  await expect(panel).toContainText('Produção espera a aprovação do grupo');
  await panel.getByRole('button', { name: 'Postar no grupo do Teams' }).click();
  // Sem roteiro, o especialista em teste escreve antes: a tarefa mostra os Agentes trabalhando, e o Resumo mostra o post.
  await expect(page.getByRole('tab', { name: 'Agentes' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: 'Resumo' }).click();
  await expect(panel).toContainText('Esperando quem testa', { timeout: 15_000 });
  await expect(panel).toContainText('Postado em "Homologação - Pagamentos"');
  await expect(panel.getByRole('link', { name: 'Abrir a planilha' })).toHaveAttribute('href', /sharepoint\.com/);
  // Primeiro uma ponderação, depois uma falha (reprova), depois o aprovado: vale o último.
  await expect(panel).toContainText('O filtro por mês demora', { timeout: 15_000 });
  await expect(panel).toContainText('Reprovado por Paula Reis', { timeout: 15_000 });
  await expect(panel).toContainText('no celular o PDF abre em branco');
  await expect(panel.getByText('Aprovado', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(panel).toContainText('Aprovado por Paula Reis');
  await expect(panel).toContainText('O que disseram (3)');
});

test('sem o grupo escolhido, a tarefa não mostra o bloco do grupo', async ({ page }) => {
  await page.goto('/#tarefa-4467');
  await expect(page.getByTestId('homolog-group-panel')).toHaveCount(0);
});
