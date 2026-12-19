import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { gotoTasks, openAgent, openNote } from './tabs';

/**
 * O Automático no protótipo, que roda o mesmo código do app com uma IA de
 * mentira: ligado em Ajustes, um pedido é entendido sozinho. Com o Azure
 * ligado (o exemplo), a tarefa nasce como card, com o clique da pessoa em
 * "Criar card no Azure"; quando o card chega, o código dele é lido sozinho.
 */

const section = (page: Page, title: string) =>
  page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: title, exact: true }) });

test('ligado em Ajustes, um pedido escrito é entendido sozinho, vira card com um clique, e o código do card é lido', async ({ page }) => {
  await page.goto('/#ajustes');
  const panel = section(page, 'Automático');
  const automatic = panel.getByRole('switch', { name: 'Automático' });
  // Desligado até a pessoa ligar, e nada gasto ainda hoje.
  await expect(automatic).not.toBeChecked();
  // O limite do dia sai do orçamento do mês (o que sobra ÷ dias úteis), então
  // muda com a data: o teste guarda o número que a tela mostrou.
  await expect(panel).toContainText(/Hoje: 0 de \d+ créditos/);
  const limit = (await panel.textContent())?.match(/Hoje: 0 de (\d+) créditos/)?.[1] ?? '';
  // O que sai do computador é dito onde ele é ligado.
  await panel.getByRole('button', { name: 'O que vai para o GitHub Copilot' }).click();
  await expect(panel.getByRole('listitem')).toHaveCount(5);
  await expect(panel).toContainText('Os prints não saem do computador.');
  await automatic.click();
  await expect(automatic).toBeChecked();

  await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: /^Dashboard/ }).click();
  const box = await openNote(page);
  await box.fill('O extrato em PDF precisa mostrar o CNPJ no cabeçalho.');
  await box.press('Enter');

  // Entendido sozinho, mas nenhuma tarefa nasce só neste computador: o card espera o clique.
  const notice = page.getByRole('region', { name: 'Pedido que você acabou de anotar' });
  await expect(notice.getByRole('button', { name: 'Criar card no Azure' })).toBeVisible({ timeout: 10_000 });
  const card = page.getByRole('list', { name: 'Lista de tarefas' }).getByRole('link', { name: /^Abrir a tarefa: .*extrato em PDF precisa mostrar o CNPJ/ });
  await notice.getByRole('button', { name: 'Criar card no Azure' }).click();
  const draft = page.getByRole('dialog', { name: 'Confira antes de criar' });
  await draft.getByLabel('Título').fill('O extrato em PDF precisa mostrar o CNPJ no cabeçalho');
  await draft.getByRole('button', { name: 'Criar o card no Azure' }).click();
  await page.getByRole('dialog', { name: 'Card criado' }).getByRole('button', { name: 'Fechar' }).first().click();

  // O card chega como tarefa (na tela Tarefas), e o Automático lê o código dele.
  await gotoTasks(page);
  await expect(card).toBeVisible({ timeout: 10_000 });
  await card.click();
  const prevalidation = await openAgent(page, 'prevalidator');
  await expect(prevalidation.getByRole('heading', { level: 3, name: 'O que entendi' })).toBeVisible({ timeout: 20_000 });

  // O que ele gastou conta no limite do dia.
  await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: 'Ajustes' }).click();
  await expect(section(page, 'Automático')).not.toContainText(`Hoje: 0 de ${limit} créditos`);
  await expect(section(page, 'Automático')).toContainText(new RegExp(`Hoje: [1-9]\\d* de ${limit} créditos`));
});

test('com o Azure ligado, o aviso de um pedido entendido oferece o card, não uma tarefa só daqui; fechar o rascunho não cria nada', async ({ page }) => {
  await page.goto('/#ajustes');
  await page.getByRole('switch', { name: 'Automático' }).click();
  await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: /^Dashboard/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  const box = await openNote(page);
  await box.fill('No extrato em PDF, o total precisa vir em negrito.');
  await box.press('Enter');

  const notice = page.getByRole('region', { name: 'Pedido que você acabou de anotar' });
  await expect(notice).toContainText('Entendendo o pedido…');
  await expect(notice.getByRole('button', { name: 'Criar card no Azure' })).toBeVisible({ timeout: 10_000 });
  await expect(notice).not.toContainText('Tarefa criada');
  await expect(notice.getByRole('button', { name: 'Virar tarefa' })).toHaveCount(0);

  await notice.getByRole('button', { name: 'Criar card no Azure' }).click();
  const draft = page.getByRole('dialog', { name: 'Confira antes de criar' });
  await expect(draft.getByTestId('spoken-from')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(draft).toHaveCount(0);
  // Nada foi criado: o pedido continua na lista, esperando.
  await expect((await gotoTasks(page, 'requests')).getByRole('listitem').filter({ hasText: /total precisa vir em negrito/i })).toBeVisible();
});

test('um pedido escrito com o Automático ligado recebe o mesmo aviso, não só "guardado"', async ({ page }) => {
  await page.goto('/#ajustes');
  await page.getByRole('switch', { name: 'Automático' }).click();
  await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: /^Dashboard/ }).click();
  const box = await openNote(page);
  await box.fill('Obrigado!');
  await box.press('Enter');
  const notice = page.getByRole('region', { name: 'Pedido que você acabou de anotar' });
  await expect(notice).toContainText('Entendendo o pedido…');
  await expect(notice).toContainText('Não parece um pedido', { timeout: 10_000 });
  await expect(notice).toContainText('É só um agradecimento.');
  await expect(notice.getByRole('button', { name: 'Criar card no Azure' })).toBeVisible();
});
