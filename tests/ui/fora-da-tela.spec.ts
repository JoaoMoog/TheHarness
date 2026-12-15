import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * O Maestro fora da tela (0.49.0). A barra de tarefas do Windows não aparece
 * no navegador (tem teste de unidade); aqui ficam a lupa (Ctrl Alt M) e o bom
 * dia falado, que são modais dentro do app.
 */

const dialog = (page: Page) => page.getByRole('dialog');

async function fromSearch(page: Page, action: string): Promise<void> {
  await page.keyboard.press('Control+k');
  const search = page.getByRole('dialog');
  await search.getByRole('combobox').fill(action);
  await search.getByRole('option', { name: new RegExp(action) }).first().click();
}

test.describe('a lupa sobre o texto copiado', () => {
  test('colar um número de card acha a tarefa e leva até ela', async ({ page }) => {
    await page.goto('/');
    await fromSearch(page, 'Lupa');
    await expect(dialog(page).getByRole('heading', { name: 'O que eu sei sobre isso' })).toBeVisible();
    const field = dialog(page).getByRole('textbox', { name: 'Texto copiado' });
    await field.fill('o cliente perguntou do #4498, alguma novidade?');
    await field.press('Enter');
    const found = dialog(page).locator('[data-finding="task"]').first();
    await expect(found).toContainText('#4498 Erro ao gerar segunda via de boleto');
    await expect(dialog(page)).toContainText('Sem gastar Copilot');
    await found.click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Erro ao gerar segunda via de boleto');
  });

  test('sem nada achado, oferece a conversa; um pedido pode virar pedido', async ({ page }) => {
    await page.goto('/');
    await fromSearch(page, 'Lupa');
    const field = dialog(page).getByRole('textbox', { name: 'Texto copiado' });
    await field.fill('receita de bolo de cenoura com cobertura');
    await field.press('Enter');
    await expect(dialog(page)).toContainText('Não achei nada sobre isso');
    await expect(dialog(page).getByRole('button', { name: 'Perguntar na conversa' })).toBeVisible();

    await field.fill('Pode ajustar o layout da tela de login? Está quebrando no celular');
    await field.press('Enter');
    await dialog(page).getByRole('button', { name: 'Virar pedido' }).click();
    await expect(dialog(page).getByRole('heading', { name: 'Novo pedido ou card' })).toBeVisible();
    await expect(dialog(page).getByRole('textbox').first()).toHaveValue(/layout da tela de login/);
  });

  test('o atalho dentro do app abre a lupa para colar', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await page.keyboard.press('Control+Alt+m');
    await expect(dialog(page).getByRole('heading', { name: 'O que eu sei sobre isso' })).toBeVisible();
  });
});

test.describe('o bom dia falado', () => {
  test('abre pela busca com o resumo do dia escrito e o botão de ouvir', async ({ page }) => {
    await page.goto('/');
    await fromSearch(page, 'Ouvir o resumo do dia');
    const morning = dialog(page);
    await expect(morning.getByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)/ })).toBeVisible();
    const text = morning.locator('[data-morning-text]');
    await expect(text).toContainText('Desde a sua última visita');
    await expect(text).toContainText('Bom trabalho!');
    await expect(morning.getByRole('button', { name: /Ouvir|Pular hoje|Fechar/ }).first()).toBeVisible();
  });

  test('dá para desligar nos Ajustes', async ({ page }) => {
    await page.goto('/#ajustes');
    const row = page.getByText('Bom dia falado', { exact: true });
    await row.scrollIntoViewIfNeeded();
    await expect(row).toBeVisible();
    await expect(page.getByText('Lupa sobre o texto copiado', { exact: true })).toBeVisible();
  });
});
