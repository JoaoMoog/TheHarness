import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { openSchedule } from './tabs';

/**
 * Da homologação à Subida (15/12): o de acordo de quem testou vira a "Subida
 * sugerida" em "Para aprovar", dizendo quem aprovou; o agendamento já vem com
 * o passo a passo (a ordem e a hora de cada passo) para a pessoa conferir; e a
 * Subida agendada mostra o passo a passo com o que espera a pessoa.
 */

async function consent(page: Page): Promise<void> {
  await page.goto('/');
  await openSchedule(page);
  const dialog = page.getByRole('dialog', { name: 'Agendar Subida' });
  await dialog.getByRole('button', { name: 'Registrar de acordo' }).first().click();
  const form = page.getByRole('dialog', { name: 'De acordo para produção' });
  await form.getByLabel('Nome do cliente').fill('Marina Duarte');
  await form.getByLabel('Cole a conversa do Teams').fill('Marina: "#H-4467 testei no grupo, pode subir"');
  await form.getByRole('button', { name: 'Registrar' }).click();
}

test.describe('da homologação à Subida, passo a passo', () => {
  test('subir para homologação oferece o pacote H com os scripts da tarefa', async ({ page }) => {
    await page.goto('/#tarefa-4521');
    await page.getByRole('button', { name: 'Subir para Homologação' }).click();
    const dialog = page.getByRole('dialog', { name: 'Subir para Homologação' });
    const pkg = dialog.locator('[data-db-package="hml"]');
    await expect(pkg).toContainText('Pacote H de banco');
    await expect(pkg.getByRole('button', { name: 'Copiar pacote H' })).toBeVisible();
  });

  test('o de acordo vira a Subida sugerida em "Para aprovar", com quem aprovou', async ({ page }) => {
    await consent(page);
    await page.locator('[data-alerts-button]').click();
    const inbox = page.getByRole('dialog').filter({ hasText: 'Para aprovar' });
    await expect(inbox).toContainText('Subida sugerida');
    await expect(inbox).toContainText('Marina Duarte aprovou no grupo de homologação');
    await inbox.getByRole('button', { name: /^Agendar: Subida sugerida/ }).click();
    await expect(page.getByRole('dialog', { name: 'Agendar Subida' }).locator('[data-runbook-panel]')).toBeVisible();
  });

  test('agendar traz o passo a passo para conferir, mudar e levar junto', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await consent(page);
    await openSchedule(page);
    const dialog = page.getByRole('dialog', { name: 'Agendar Subida' });
    const panel = dialog.locator('[data-runbook-panel]');
    await expect(panel.getByRole('heading', { name: 'Passo a passo da subida' })).toBeVisible();
    const steps = panel.locator('[data-runbook-step]');
    await expect(steps.first()).toHaveAttribute('data-runbook-step', 'notice');
    await expect(steps.last()).toHaveAttribute('data-runbook-step', 'check');
    await expect(panel.locator('[data-runbook-step="deploy"]').first()).toContainText('Subir');
    await expect(panel).toContainText('Montado pelo Copilot');
    // O banco vai num pacote N: o Maestro monta o arquivo, a pessoa abre a N.
    const db = panel.locator('[data-runbook-step="db"]');
    await expect(db).toContainText('Subir o pacote N de banco (1 script)');
    await expect(db.getByRole('button', { name: 'Baixar pacote N' })).toBeVisible();

    // Um passo da pessoa: entra antes da conferida de produção.
    await panel.getByPlaceholder('Ex.: ligar a chave da funcionalidade nova').fill('Ligar a chave do boleto novo');
    await panel.getByRole('button', { name: 'Adicionar', exact: true }).click();
    await expect(steps.nth(-2)).toContainText('Ligar a chave do boleto novo');
    // O aviso não sobe nem desce; a conferida também não.
    await expect(panel.getByRole('button', { name: 'Subir "Avisar o time e quem pediu" na ordem' })).toBeDisabled();
    await panel.getByRole('button', { name: 'Subir "Ligar a chave do boleto novo" na ordem' }).click();
    await expect(steps.nth(-3)).toContainText('Ligar a chave do boleto novo');

    await dialog.getByRole('button', { name: /^Agendar para / }).click();
    await expect(page.getByRole('status')).toContainText('Subida agendada para');

    // A Subida agendada mostra o passo a passo, com o que é de quem.
    await page.getByRole('button', { name: /^Próxima Subida/ }).click();
    const detail = page.getByRole('dialog', { name: 'O que sobe' });
    const view = detail.locator('[data-runbook-view]');
    await expect(view).toContainText('Ligar a chave do boleto novo');
    await expect(view).toContainText(/0 de \d+ passos feitos/);
    await view.getByRole('button', { name: 'Mudar passo a passo' }).click();
    const edit = page.getByRole('dialog', { name: 'Mudar o passo a passo da subida' });
    await edit.getByRole('button', { name: 'Tirar "Ligar a chave do boleto novo"' }).click();
    await edit.getByRole('button', { name: 'Salvar passo a passo' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Passo a passo salvo' })).toBeVisible();
    expect(errors).toEqual([]);
  });
});
