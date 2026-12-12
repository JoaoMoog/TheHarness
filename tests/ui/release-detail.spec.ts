import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/** "O que sobe": clicar na Subida agendada mostra tudo o que vai para produção, anotado. */

async function scheduleRelease(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('group', { name: 'Ações rápidas' }).getByRole('button', { name: 'Agendar Subida' }).click();
  let dialog = page.getByRole('dialog', { name: 'Agendar Subida' });
  await dialog.getByRole('button', { name: 'Registrar de acordo' }).first().click();
  const consent = page.getByRole('dialog', { name: 'De acordo para produção' });
  await consent.getByLabel('Nome do cliente').fill('Marina Duarte');
  await consent.getByLabel('Cole a conversa do Teams').fill('Marina: "pode subir, validei em homologação"');
  await consent.getByRole('button', { name: 'Registrar' }).click();
  await page.getByRole('group', { name: 'Ações rápidas' }).getByRole('button', { name: 'Agendar Subida' }).click();
  dialog = page.getByRole('dialog', { name: 'Agendar Subida' });
  await dialog.getByRole('button', { name: /^Agendar para / }).click();
  await expect(page.getByRole('status')).toContainText('Subida agendada para');
}

test.describe('o que sobe na Subida agendada', () => {
  test('cada script de banco pede o script que desfaz; a IA sugere e a pessoa salva', async ({ page }) => {
    await scheduleRelease(page);
    await page.getByRole('button', { name: /^Próxima Subida/ }).click();
    const dialog = page.getByRole('dialog', { name: 'O que sobe' });
    const back = dialog.getByRole('region', { name: 'Volta do banco' });
    await expect(back.getByText('Falta o script que desfaz')).toBeVisible();
    await back.getByRole('button', { name: 'Escrever a volta' }).click();
    await back.getByRole('button', { name: 'Pedir à IA' }).click();
    await expect(back.getByLabel(/Script que desfaz/)).not.toHaveValue('');
    await back.getByRole('button', { name: 'Salvar a volta' }).click();
    await expect(back.getByText('Todos os scripts de banco têm volta.')).toBeVisible();
    await expect(back.getByText('Volta sugerida pela IA, conferida por você')).toBeVisible();
  });

  test('pela Sala: cards, repositórios, pacotes, scripts de banco, commits, risco e notas', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await scheduleRelease(page);
    await page.getByRole('button', { name: /^Próxima Subida/ }).click();
    const dialog = page.getByRole('dialog', { name: 'O que sobe' });
    await expect(dialog.getByText(/^release\//).first()).toBeVisible();
    await expect(dialog.getByText(/^Sobe /)).toBeVisible();
    await expect(dialog.getByText(/^Agendada por /)).toBeVisible();

    const totals = dialog.getByRole('list', { name: 'O que sobe, em números' });
    await expect(totals).toContainText('1 card');
    await expect(totals).toContainText(/pacotes? mud/);

    const cards = dialog.getByRole('region', { name: 'Cards' });
    await expect(cards).toContainText('De acordo do cliente: Marina Duarte');

    const packages = dialog.getByRole('list', { name: 'Pacotes' }).first();
    await expect(packages).toBeVisible();
    await expect(packages.getByText('nova versão').first()).toBeVisible();
    await expect(dialog.getByRole('region', { name: 'Commits' }).first()).toBeVisible();
    await expect(dialog.getByRole('region', { name: 'Risco da subida' })).toBeVisible();
    await expect(dialog.getByRole('region', { name: 'Notas de versão' })).toBeVisible();

    await dialog.getByRole('button', { name: 'Copiar tudo' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Copiado' })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('pela tela de Subidas: "Ver tudo o que sobe" abre o mesmo detalhe', async ({ page }) => {
    await scheduleRelease(page);
    await page.goto('/#subidas');
    await page.getByRole('button', { name: 'Ver tudo o que sobe' }).first().click();
    await expect(page.getByRole('dialog', { name: 'O que sobe' }).getByRole('region', { name: 'Por repositório' })).toBeVisible();
  });
});
