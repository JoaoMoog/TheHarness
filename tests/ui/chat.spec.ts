import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { gotoTasks } from './tabs';

/**
 * A conversa com o Maestro (0.48.0): o botão do canto e o Ctrl J abrem um modal
 * lateral que sabe a tela, responde com fontes, pede aprovação para o que
 * escreve fora, muda ajustes com Desfazer e mostra onde fica cada coisa.
 * O app de exemplo usa uma IA de mentira.
 */

const chat = (page: Page) => page.locator('[data-chat-panel]');

async function ask(page: Page, text: string): Promise<void> {
  const field = chat(page).getByRole('textbox', { name: 'Mensagem para o Maestro' });
  await field.fill(text);
  await field.press('Enter');
}

test.describe('a conversa com o Maestro', () => {
  test('o botão do canto abre; sabe a tela; responde com as fontes e o custo; Ctrl J fecha e abre', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1200 });
    await page.goto('/');
    await page.getByRole('button', { name: /Conversar com o Maestro/ }).click();
    await expect(chat(page)).toBeVisible();
    await expect(chat(page).locator('[data-chat-context]')).toContainText('Vendo: Sala de controle');
    // Na tela larga, a conversa fica ao lado: a Sala continua visível.
    await expect(page.getByRole('heading', { level: 1, name: 'Sala de controle' })).toBeVisible();

    await ask(page, 'o que tem no #4521?');
    const answer = chat(page).locator('[data-chat-maestro]').last();
    await expect(answer.locator('[data-chat-sources]')).toContainText('Tirei de:');
    await expect(answer.locator('[data-chat-card]').first()).toBeVisible();
    await expect(chat(page).locator('[data-chat-cost]')).toContainText('créditos');

    await page.keyboard.press('Control+j');
    await expect(chat(page)).toHaveCount(0);
    await page.keyboard.press('Control+j');
    await expect(chat(page).locator('[data-chat-me]').last()).toContainText('#4521');

    // A conversa ficou guardada, com busca.
    await chat(page).getByRole('button', { name: 'Conversas' }).click();
    const list = chat(page).locator('[data-chat-threads]');
    await expect(list).toContainText('o que tem no #4521?');
    await list.getByRole('searchbox').fill('nada parecido');
    await expect(list).toContainText('Nenhuma conversa com isso.');
  });

  test('um ajuste por conversa mostra antes e depois, muda e desfaz', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('Control+j');
    await ask(page, 'meu dia termina às 18h45');
    const setting = chat(page).locator('[data-chat-setting]').last();
    await expect(setting).toContainText('Antes');
    await expect(setting).toContainText('Dia de trabalho: 09:00 às 18:45');
    await setting.getByRole('button', { name: 'Mudar' }).click();
    await expect(setting).toContainText('Pronto, mudei.');
    await setting.getByRole('button', { name: 'Desfazer' }).click();
    await expect(setting).toContainText('Desfeito');
  });

  test('o que a pessoa conta vira memória: aparece no Cérebro e pode ser esquecido', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('Control+j');
    await ask(page, 'Lembra que o Portal de Pagamentos MM manda as baixas para o SAP toda noite');
    const learned = chat(page).locator('[data-chat-learned]').last();
    await expect(learned).toContainText('Guardei na memória');
    await expect(learned).toContainText('O Portal de Pagamentos MM manda as baixas para o SAP toda noite');
    await learned.getByRole('link', { name: 'Ver no Cérebro' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Cérebro' })).toBeVisible();
    await expect(page.getByRole('main').getByText('O Portal de Pagamentos MM manda as baixas para o SAP toda noite').first()).toBeVisible();
    await learned.getByRole('button', { name: /^Esquecer: / }).click();
    await expect(chat(page).locator('[data-chat-learned]')).toHaveCount(0);
    await expect(page.getByRole('main').getByText('O Portal de Pagamentos MM manda as baixas para o SAP toda noite')).toHaveCount(0);
  });

  test('mandar mensagem para alguém vira "Para aprovar", no chat e no sino; recusar não envia', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('Control+j');
    await ask(page, 'avisa a Marina que o boleto sobe hoje');
    const request = chat(page).locator('[data-chat-request]').last();
    await expect(request).toContainText('Mensagem no Teams para Marina Duarte');
    await expect(request).toContainText('Esperando sua aprovação');
    await expect(request.getByRole('button', { name: 'Aprovar e enviar' })).toBeVisible();

    await page.locator('[data-alerts-button]').click();
    const inbox = page.getByRole('dialog').filter({ hasText: 'Para aprovar' });
    await expect(inbox).toContainText('Mensagem no Teams para Marina Duarte');
    await page.keyboard.press('Escape');

    await request.getByRole('button', { name: 'Não enviar' }).click();
    await expect(request).toContainText('Não enviado');
  });

  test('no banco de dados, só consulta: pedir para apagar dado é recusado', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('Control+j');
    await ask(page, 'apaga os boletos duplicados da tabela de cobrança');
    await expect(chat(page).locator('[data-chat-maestro]').last()).toContainText('no banco de dados o Maestro só consulta');
  });

  test('"Me mostra onde" acende a parte e anda quando a pessoa clica', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1200 });
    await page.goto('/');
    await page.keyboard.press('Control+j');
    await ask(page, 'onde agendo uma Subida?');
    const bubble = page.locator('[data-guide-bubble="schedule-release"]');
    await expect(bubble).toContainText('Passo 1 de 2');
    await expect(page.locator('[data-guide-ring]')).toBeVisible();
    await page.locator('[data-guide="more-actions"]').click();
    await expect(bubble).toContainText('Passo 2 de 2');
    await page.locator('[data-guide="schedule-release"]').click();
    await expect(bubble).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: /Agendar Subida/ })).toBeVisible();
  });

  test('"Perguntar ao Maestro sobre isto" no "?" de um bloco e no botão direito', async ({ page }) => {
    await page.goto('/');
    await page.locator('[data-help]').first().click();
    await page.locator('[data-help-ask]').first().click();
    await expect(chat(page).locator('[data-chat-subject]')).toContainText('Sobre:');
    await chat(page).getByRole('button', { name: 'Fechar a conversa' }).click();

    // As tarefas moram na tela Tarefas desde a 0.115.0.
    await gotoTasks(page);
    const row = page.locator('li[data-board-task][data-ask]').first();
    await row.click({ button: 'right', position: { x: 4, y: 4 } });
    const menu = page.getByRole('menu');
    await menu.getByRole('menuitem', { name: 'Perguntar ao Maestro sobre isto' }).click();
    await expect(chat(page).locator('[data-chat-subject]')).toContainText(/Sobre: #?\d*/);
    await expect(chat(page).getByRole('list', { name: 'Sugestões de pergunta' })).toContainText('O que eu preciso saber sobre');
  });

  test('as perguntas do começo arrumam a Sala pelo papel', async ({ page }) => {
    await page.goto('/');
    await page.locator('[data-tour="help"]').click();
    await page.getByRole('button', { name: 'Refazer as perguntas do começo' }).click();
    const log = chat(page);
    await expect(log).toContainText('Qual é o seu perfil?');
    await log.getByRole('button', { name: 'Lidero o time' }).click();
    await expect(log).toContainText('Quais sistemas são seus?');
    await log.locator('[data-first-day="systems"]').getByRole('button', { name: 'Seguir' }).click();
    await expect(log).toContainText('O que vocês usam?');
    await log.locator('[data-first-day="has"]').getByRole('button', { name: 'Seguir' }).click();
    await expect(log).toContainText('A que horas seu dia termina?');
    await log.getByRole('button', { name: '18:00' }).click();
    await expect(log).toContainText('Seu dia termina às 18:00.');
    await expect(log).toContainText('Pronto! Arrumei a Sala para o seu perfil.');
  });

  test('na primeira vez de verdade, as perguntas do começo abrem no lugar do passeio', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => false }));
    await page.goto('/');
    await expect(chat(page)).toContainText('Qual é o seu perfil?');
    await expect(page.locator('[data-tour-overlay]')).toHaveCount(0);
    await chat(page).getByRole('button', { name: 'Pular e arrumar depois' }).click();
    await expect(chat(page)).toContainText('O passeio pela tela continua no "?" do alto');
    await page.reload();
    await expect(page.locator('[data-tour-overlay]')).toHaveCount(0);
  });
});
