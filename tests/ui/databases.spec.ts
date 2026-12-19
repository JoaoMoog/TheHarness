import { expect, test } from '@playwright/test';
import { openAgent } from './tabs';

test.describe('Bancos de dados', () => {
  test('em Conexões, mostra os bancos, o que foi consultado e experimenta uma consulta só de leitura', async ({ page }) => {
    await page.goto('/#conexoes');
    const section = page.getByRole('region', { name: 'Bancos de dados' });
    await expect(section.getByText('Consultas feitas')).toBeVisible();
    // 0.128.0: um ladrilho por banco; o cartão inteiro abre no modal.
    await section.locator('[data-database-tile]').filter({ hasText: 'Pagamentos — homologação' }).first().click();
    const card = page.getByRole('dialog');
    await expect(card.getByRole('heading', { name: 'Pagamentos — homologação', exact: false }).last()).toBeVisible();
    await expect(card.getByText('Agentes podem consultar')).toBeVisible();

    await card.getByRole('button', { name: 'Experimentar uma consulta' }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('textbox').last().fill('DELETE FROM boletos');
    await dialog.getByRole('button', { name: /^Rodar/ }).click();
    await expect(dialog.getByText(/só lê|só de leitura|Só leitura/i).first()).toBeVisible();
    await dialog.getByRole('textbox').last().fill('SELECT * FROM boletos');
    await dialog.getByRole('button', { name: /^Rodar/ }).click();
    await expect(dialog.getByText(/\d+ linhas/).first()).toBeVisible();
    await page.keyboard.press('Escape');

    // O usuário que escreve no banco aparece já no ladrilho, e o aviso inteiro no modal.
    const writer = section.locator('[data-database-tile]').filter({ hasText: 'Portal — dev' });
    await expect(writer.locator('[data-database-can-write]')).toBeVisible();
    await writer.click();
    await expect(page.getByRole('dialog').getByText('Este usuário pode escrever no banco.', { exact: false })).toBeVisible();
  });

  test('traz do DBeaver só o que foi escolhido', async ({ page }) => {
    await page.goto('/#conexoes');
    await page.getByRole('button', { name: 'Trazer do DBeaver' }).click();
    const dialog = page.getByRole('dialog', { name: 'Trazer do DBeaver' });
    await expect(dialog.getByText('já trazida', { exact: false })).toBeVisible();
    // O túnel SSH do DBeaver vem junto; o com servidor de salto ainda não.
    await expect(dialog.getByText('pelo túnel SSH bastion.empresa.com.br', { exact: false })).toBeVisible();
    await expect(dialog.getByText('túnel SSH com servidor de salto: ainda não suportado', { exact: false })).toBeVisible();
    await expect(dialog.getByRole('checkbox', { name: /Analytics \(salto\)/ })).toBeDisabled();
    await expect(dialog.getByRole('checkbox', { name: /Cadastro \(túnel\)/ })).toBeChecked();
    await dialog.getByRole('button', { name: /^Trazer \d conex/ }).click();
    const section = page.getByRole('region', { name: 'Bancos de dados' });
    await expect(section.locator('[data-database-tile]').filter({ hasText: 'Cobrança HML' })).toBeVisible();
    await section.getByTestId(/^database-tile-cadastro/).click();
    await expect(page.getByRole('dialog').getByText('pelo túnel SSH bastion.empresa.com.br')).toBeVisible();
  });

  test('um banco atrás de um bastion: o túnel SSH no formulário e a impressão digital guardada no teste', async ({ page }) => {
    await page.goto('/#conexoes');
    await page.getByRole('button', { name: 'Adicionar banco' }).first().click();
    const form = page.getByRole('dialog', { name: 'Adicionar banco de dados' });
    await form.getByLabel('Nome').fill('Cadastro atrás do bastion');
    await form.getByLabel('Servidor', { exact: true }).fill('10.0.3.14');
    await form.getByLabel('Usuário', { exact: true }).fill('leitura');
    await form.getByLabel('Senha', { exact: true }).fill('s3nha');
    const tunnel = form.locator('[data-ssh-tunnel]');
    await tunnel.getByRole('switch').click();
    await form.getByRole('button', { name: 'Guardar e testar' }).click();
    await expect(tunnel.getByText('Digite o servidor SSH.')).toBeVisible();
    await tunnel.getByLabel('Servidor SSH').fill('bastion.empresa.com.br');
    await tunnel.getByLabel('Usuário do SSH').fill('ec2-user');
    await tunnel.getByLabel('Senha do SSH').fill('ssh');
    await form.getByRole('button', { name: 'Guardar e testar' }).click();
    await page.getByRole('region', { name: 'Bancos de dados' }).getByTestId('database-tile-cadastro-atras-do-bastion').click();
    const card = page.getByRole('dialog').getByTestId('database-cadastro-atras-do-bastion');
    await expect(card.getByText('pelo túnel SSH bastion.empresa.com.br')).toBeVisible();
    await expect(card.getByText(/Testado/)).toBeVisible({ timeout: 10_000 });
    await card.getByRole('button', { name: /Editar/ }).click();
    await expect(page.getByRole('dialog').getByText(/Servidor SSH conferido: SHA256:/)).toBeVisible();
  });

  test('na tarefa, "Analisar com o banco" responde com as consultas usadas', async ({ page }) => {
    await page.goto('/#tarefa-4498');
    const panel = await openAgent(page, 'analyst');
    await expect(panel.getByText('Bancos que ele pode consultar')).toBeVisible();
    await panel.getByRole('button', { name: 'Analisar', exact: true }).click();
    await expect(panel.getByText('Consultas usadas')).toBeVisible({ timeout: 15_000 });
  });
});
