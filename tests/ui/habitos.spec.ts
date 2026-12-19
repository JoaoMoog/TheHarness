import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * "O Maestro aprende com você" e "Para o time" (0.50.0): receitas que viram um
 * lote em "Para aprovar", resposta da conversa fixada na Sala, modo daily,
 * retrospectiva e cartão de entrega. O cenário `?cenario=entregas` traz
 * Subidas no ar e o histórico do que a pessoa fez depois delas.
 */

const dialog = (page: Page) => page.getByRole('dialog');
const ENTREGAS = '/?cenario=entregas';

async function moreActions(page: Page, action: string): Promise<void> {
  await page.getByRole('button', { name: 'Mais ações', exact: true }).click();
  await page.getByRole('button', { name: action, exact: true }).click();
}

test.describe('receitas', () => {
  test('o que se repetiu vira receita, e rodar põe um lote em "Para aprovar"', async ({ page }) => {
    await page.goto(`${ENTREGAS}#ajustes`);
    const panel = page.locator('section, div').filter({ has: page.locator('#recipes-title') }).last();
    await expect(panel).toContainText('Você fez isso 4 vezes depois das Subidas');
    await panel.getByRole('button', { name: 'Guardar receita' }).click();
    await expect(dialog(page).getByRole('checkbox', { name: /Concluir os cards da Subida/ })).toBeChecked();
    await expect(dialog(page).getByRole('checkbox', { name: /cartão de entrega/ })).not.toBeChecked();
    await dialog(page).getByRole('button', { name: 'Guardar receita' }).click();
    await expect(page.getByText('Receita guardada')).toBeVisible();

    await panel.getByRole('button', { name: /^Rodar “Fechar Subida”/ }).click();
    const inbox = dialog(page);
    await expect(inbox.getByRole('tab', { name: /Para aprovar/ })).toHaveAttribute('aria-selected', 'true');
    const lot = inbox.locator('[data-approval-batch]');
    await expect(lot).toContainText('Receita “Fechar Subida” · 5 itens');
    await lot.getByRole('button', { name: 'Marcar o lote' }).click();
    await expect(inbox.getByRole('button', { name: 'Aprovar 5' })).toBeEnabled();
    // Nada saiu: tudo continua esperando o "Aprovar".
    await expect(inbox.getByText('Concluir o card #5142 Comprovante do PIX por e-mail')).toBeVisible();
  });

  test('sem histórico de Subidas, nada é sugerido', async ({ page }) => {
    await page.goto('/#ajustes');
    const panel = page.locator('section, div').filter({ has: page.locator('#recipes-title') }).last();
    await expect(panel).toContainText('Nenhuma receita ainda');
    await expect(panel).not.toContainText('Você fez isso');
  });
});

test.describe('para o time', () => {
  test('modo daily: pessoa por pessoa, cronômetro e os travados no fim', async ({ page }) => {
    await page.goto('/');
    await moreActions(page, 'Modo daily');
    const daily = dialog(page);
    await expect(daily.getByRole('timer')).toBeVisible();
    await expect(daily.getByRole('heading', { level: 3 }).first()).toHaveText('Rafael Nunes');
    await daily.getByRole('button', { name: 'Próxima pessoa' }).click();
    await expect(daily.getByText('2 de 5')).toBeVisible();
    await daily.getByRole('button', { name: 'Para tratar depois da daily' }).click();
    await expect(daily).toContainText('Carla Mendes');
    await expect(daily).toContainText('Pipeline approver-api-ci falhou');
    await expect(daily.getByRole('button', { name: 'Copiar' })).toBeVisible();
  });

  test('retrospectiva: números, 3 perguntas e o combinado guardado', async ({ page }) => {
    await page.goto(ENTREGAS);
    await moreActions(page, 'Retrospectiva');
    const retro = dialog(page);
    await expect(retro.getByRole('heading', { name: 'cards entregues' })).toBeVisible();
    await expect(retro.locator('ol > li')).toHaveCount(3);
    await retro.getByRole('textbox', { name: 'O que o time combinou' }).fill('PR pequeno, até 400 linhas');
    await retro.getByRole('button', { name: 'Guardar o combinado' }).click();
    await expect(page.getByText('Combinado guardado')).toBeVisible();
  });

  test('cartão de entrega: a Subida que foi bem, e postar espera a aprovação', async ({ page }) => {
    await page.goto(ENTREGAS);
    await moreActions(page, 'Cartão de entrega');
    const card = dialog(page);
    await expect(card.locator('[data-delivery-card]')).toContainText('2 melhorias no ar');
    await card.getByRole('button', { name: /Postar no grupo do time/ }).click();
    await expect(page.getByText('Foi para “Para aprovar”')).toBeVisible();
  });

  test('sem Subida boa nos últimos dias, o cartão explica', async ({ page }) => {
    await page.goto('/');
    await moreActions(page, 'Cartão de entrega');
    await expect(dialog(page)).toContainText('Nenhuma Subida terminou bem nos últimos 7 dias');
  });
});

test.describe('fixar no Dashboard', () => {
  test('a resposta da conversa vira um bloco que se atualiza sozinho', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /Conversar com o Maestro/ }).click();
    const box = page.locator('[data-chat-panel]').getByRole('textbox', { name: 'Mensagem para o Maestro' });
    await box.fill('quais PRs esperam revisão há mais de 2 dias?');
    await box.press('Enter');
    await page.locator('[data-chat-panel]').getByRole('button', { name: 'Fixar no Dashboard' }).click();
    await expect(page.locator('[data-chat-panel]').getByText('Fixado no Dashboard')).toBeVisible();
    await page.locator('[data-chat-panel]').getByRole('button', { name: 'Fechar a conversa' }).click();
    const block = page.locator('[data-pinned-blocks]');
    await expect(block).toContainText('PRs esperam revisão há mais de 2 dias');
    await block.getByRole('button', { name: 'Desafixar' }).click();
    await expect(block).toHaveCount(0);
  });
});
