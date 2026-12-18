import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { gotoTasks } from './tabs';

/**
 * Anexos no pedido e no card (0.93.0): o clipe do "Novo pedido ou card", os
 * anexos que ficam com o pedido em Minhas tarefas e os que vão para o card no
 * "Criar card no Azure". O exemplo guarda os anexos na memória da página.
 */

const PDF = { name: 'contrato.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7 contrato de teste') };
const XLSX = { name: 'precos.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from('PK planilha') };
const EXE = { name: 'setup.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('MZ') };

async function openCapture(page: Page): Promise<import('@playwright/test').Locator> {
  await page.goto('/#sala');
  await expect(page.getByRole('heading', { level: 1, name: 'Sala de controle' })).toBeVisible();
  await page.keyboard.press('n');
  const dialog = page.getByRole('dialog', { name: 'Novo pedido ou card' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test.describe('anexos no pedido e no card', () => {
  test('o clipe anexa; o que não é aceito avisa; o "x" tira', async ({ page }) => {
    const dialog = await openCapture(page);
    await expect(dialog.getByRole('button', { name: 'Anexar arquivo' })).toBeVisible();
    await dialog.getByTestId('attach-input').setInputFiles([PDF, XLSX, EXE]);
    const chips = dialog.getByRole('list', { name: 'Anexos' });
    await expect(chips.getByRole('listitem')).toHaveCount(2);
    await expect(chips).toContainText('contrato.pdf');
    await expect(chips).toContainText('precos.xlsx');
    await expect(page.getByText('setup.exe não foi anexado')).toBeVisible();
    await chips.getByRole('button', { name: 'Tirar precos.xlsx' }).click();
    await expect(chips.getByRole('listitem')).toHaveCount(1);
  });

  test('guardado, o pedido mostra o anexo nos pedidos da tela Tarefas', async ({ page }) => {
    const dialog = await openCapture(page);
    await dialog.getByRole('textbox').fill('Conferir o contrato novo do cliente Acme');
    await dialog.getByTestId('attach-input').setInputFiles([PDF]);
    await expect(dialog.getByRole('list', { name: 'Anexos' })).toContainText('contrato.pdf');
    await dialog.getByRole('button', { name: 'Guardar pedido' }).click();
    await expect(dialog).toHaveCount(0);
    // O pedido aberto na tela Tarefas mostra o anexo.
    await (await gotoTasks(page, 'requests')).getByText('Conferir o contrato novo do cliente Acme').first().click();
    await expect(page.getByRole('list', { name: 'Anexos' }).filter({ hasText: 'contrato.pdf' }).first()).toBeVisible();
  });

  test('"Criar card no Azure" leva os anexos para o rascunho do card', async ({ page }) => {
    const dialog = await openCapture(page);
    await dialog.getByRole('textbox').fill('registra uma atividade de revisão do contrato');
    await dialog.getByTestId('attach-input').setInputFiles([PDF, XLSX]);
    await expect(dialog.getByRole('list', { name: 'Anexos' }).getByRole('listitem')).toHaveCount(2);
    await dialog.getByRole('button', { name: 'Criar card no Azure' }).click();
    const review = page.getByRole('dialog', { name: 'Confira antes de criar' });
    await expect(review).toBeVisible({ timeout: 15_000 });
    const attached = review.getByTestId('card-attachments');
    await expect(attached).toContainText('contrato.pdf');
    await expect(attached).toContainText('precos.xlsx');
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`o modal com anexos passa no axe (${theme})`, async ({ page }) => {
      await page.addInitScript((value) => localStorage.setItem('harness-theme', value), theme);
      const dialog = await openCapture(page);
      await dialog.getByTestId('attach-input').setInputFiles([PDF, XLSX]);
      await expect(dialog.getByRole('list', { name: 'Anexos' }).getByRole('listitem')).toHaveCount(2);
      const result = await new AxeBuilder({ page }).include('[role="dialog"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(result.violations.map((each) => `${each.id}: ${each.nodes.map((node) => node.target.join(' ')).join(', ')}`)).toEqual([]);
    });
  }
});
