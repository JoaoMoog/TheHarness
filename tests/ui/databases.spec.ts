import { expect, test } from '@playwright/test';
import { openTab } from './tabs';

test.describe('Bancos de dados', () => {
  test('em Conexões, mostra os bancos, o que foi consultado e experimenta uma consulta só de leitura', async ({ page }) => {
    await page.goto('/#conexoes');
    const section = page.getByRole('region', { name: 'Bancos de dados' });
    await expect(section.getByRole('heading', { name: 'Pagamentos — homologação', exact: false })).toBeVisible();
    await expect(section.getByText('Agentes podem consultar')).toBeVisible();
    await expect(section.getByText('Este usuário pode escrever no banco.', { exact: false })).toBeVisible();
    await expect(section.getByText('Consultas feitas')).toBeVisible();

    await section.getByRole('button', { name: 'Experimentar uma consulta' }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('textbox').last().fill('DELETE FROM boletos');
    await dialog.getByRole('button', { name: /^Rodar/ }).click();
    await expect(dialog.getByText(/só lê|só de leitura|Só leitura/i).first()).toBeVisible();
    await dialog.getByRole('textbox').last().fill('SELECT * FROM boletos');
    await dialog.getByRole('button', { name: /^Rodar/ }).click();
    await expect(dialog.getByText(/\d+ linhas/).first()).toBeVisible();
  });

  test('traz do DBeaver só o que foi escolhido', async ({ page }) => {
    await page.goto('/#conexoes');
    await page.getByRole('button', { name: 'Trazer do DBeaver' }).click();
    const dialog = page.getByRole('dialog', { name: 'Trazer do DBeaver' });
    await expect(dialog.getByText('já trazida', { exact: false })).toBeVisible();
    await expect(dialog.getByText('túnel SSH', { exact: false })).toBeVisible();
    await dialog.getByRole('button', { name: /^Trazer \d conex/ }).click();
    await expect(page.getByRole('region', { name: 'Bancos de dados' }).getByRole('heading', { name: 'Cobrança HML' })).toBeVisible();
  });

  test('na tarefa, "Analisar com o banco" responde com as consultas usadas', async ({ page }) => {
    await page.goto('/#tarefa-4498');
    await openTab(page, 'Agentes');
    const panel = page.getByRole('region', { name: 'Analisar com o banco' });
    await expect(panel.getByText('Bancos que ele pode consultar')).toBeVisible();
    await panel.getByRole('button', { name: 'Analisar', exact: true }).click();
    await expect(panel.getByText('Consultas usadas')).toBeVisible({ timeout: 15_000 });
  });
});
