import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * O Automático no protótipo, que roda o mesmo código do app com uma IA de
 * mentira: ligado em Ajustes, um pedido vira tarefa, e o código dele é lido,
 * sem nenhum outro clique.
 */

const section = (page: Page, title: string) =>
  page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: title, exact: true }) });

test('ligado em Ajustes, um pedido escrito vira uma tarefa cujo código a IA lê, sem nenhum outro clique', async ({ page }) => {
  await page.goto('/#ajustes');
  const panel = section(page, 'Automático');
  const automatic = panel.getByRole('switch', { name: 'Automático' });
  // Desligado até a pessoa ligar, e nada gasto ainda hoje.
  await expect(automatic).not.toBeChecked();
  await expect(panel).toContainText('Hoje: 0 de 100 créditos');
  // O que sai do computador é dito onde ele é ligado.
  await panel.getByRole('button', { name: 'O que vai para o GitHub Copilot' }).click();
  await expect(panel.getByRole('listitem')).toHaveCount(5);
  await expect(panel).toContainText('Os prints não saem do computador.');
  await automatic.click();
  await expect(automatic).toBeChecked();

  await page.getByRole('navigation').getByRole('link', { name: 'Visão geral' }).click();
  const box = page.getByRole('textbox', { name: 'Anotar pedido' });
  await box.fill('O extrato em PDF precisa mostrar o CNPJ no cabeçalho.');
  await box.press('Enter');

  // Ela aparece no quadro sozinha, escrita pela IA.
  await page.getByRole('navigation').getByRole('link', { name: 'Tarefas' }).click();
  const card = section(page, 'A fazer').getByRole('link', { name: /extrato em PDF precisa mostrar o CNPJ/ });
  await expect(card).toBeVisible({ timeout: 10_000 });
  await card.click();
  const prevalidation = section(page, 'Pré-validação');
  await expect(prevalidation.getByRole('heading', { level: 3, name: 'O que entendi' })).toBeVisible({ timeout: 20_000 });

  // O que ele gastou conta no limite do dia.
  await page.getByRole('navigation').getByRole('link', { name: 'Ajustes' }).click();
  await expect(section(page, 'Automático')).not.toContainText('Hoje: 0 de 100 créditos');
  await expect(section(page, 'Automático')).toContainText(/Hoje: \d+ de 100 créditos/);
});

test('o aviso acompanha uma mensagem pega: entendida, virou tarefa, código lido; desfazer e refazer são um clique cada', async ({ page }) => {
  await page.goto('/#ajustes');
  await page.getByRole('switch', { name: 'Automático' }).click();
  await page.getByRole('navigation').getByRole('link', { name: 'Visão geral' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Visão geral' })).toBeVisible();
  await page.getByRole('button', { name: 'Pegar mensagem', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Pegar mensagem' });
  await dialog.getByRole('button', { name: /^Marcar a mensagem de Marina Duarte: No extrato em PDF/ }).click();
  await dialog.getByRole('button', { name: 'Pronto' }).click();

  const notice = page.getByRole('region', { name: 'Mensagem que você acabou de pegar' });
  await expect(notice).toContainText('Entendendo o pedido…');
  await expect(notice).toContainText(/Tarefa criada: No extrato em PDF, o total precisa vir em negrito/, { timeout: 10_000 });
  await expect(notice).toContainText('Portal de Pagamentos MM');
  // O mouse fica parado sobre ele enquanto o código é lido.
  await notice.hover();
  await expect(notice).toContainText('Pré-validação pronta', { timeout: 20_000 });

  // Um engano: a tarefa some, e a mensagem volta para a Caixa de entrada com o print.
  await notice.getByRole('button', { name: 'Desfazer' }).click();
  await expect(notice).toContainText('Guardado na Caixa de entrada');
  await expect(notice.locator('img')).toHaveCount(1);
  // Um clique a faz virar tarefa de novo, e outro a abre.
  await notice.getByRole('button', { name: 'Virar tarefa' }).click();
  await expect(notice).toContainText('Tarefa criada', { timeout: 10_000 });
  await notice.getByRole('button', { name: 'Abrir tarefa' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /No extrato em PDF, o total precisa vir em negrito/ })).toBeVisible();
  await expect(notice).toHaveCount(0);
});

test('um pedido escrito com o Automático ligado recebe o mesmo aviso, não só "guardado"', async ({ page }) => {
  await page.goto('/#ajustes');
  await page.getByRole('switch', { name: 'Automático' }).click();
  await page.getByRole('navigation').getByRole('link', { name: 'Visão geral' }).click();
  const box = page.getByRole('textbox', { name: 'Anotar pedido' });
  await box.fill('Obrigado!');
  await box.press('Enter');
  const notice = page.getByRole('region', { name: 'Mensagem que você acabou de pegar' });
  await expect(notice).toContainText('Entendendo o pedido…');
  await expect(notice).toContainText('Não parece um pedido', { timeout: 10_000 });
  await expect(notice).toContainText('É só um agradecimento.');
  await expect(notice.getByRole('button', { name: 'Virar tarefa' })).toBeVisible();
});
