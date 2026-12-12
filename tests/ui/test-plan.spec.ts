import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { openTab } from './tabs';

test.describe('o especialista em teste', () => {
  test('escreve o roteiro, baixa a planilha do Excel e anexa ao card', async ({ page }) => {
    await page.goto('/#tarefa-4521');
    await openTab(page, 'Agentes');
    const panel = page.getByRole('region', { name: 'Agentes da tarefa' });
    await panel.getByRole('button', { name: 'Escrever roteiro de teste' }).click();
    await expect(panel.getByText('3 casos de teste')).toBeVisible({ timeout: 15_000 });
    await expect(panel).toContainText('Pagar um pedido com cupom de desconto');
    await expect(panel).toContainText('Não pode quebrar');

    const [download] = await Promise.all([page.waitForEvent('download'), panel.getByRole('button', { name: 'Baixar Excel' }).click()]);
    expect(download.suggestedFilename()).toBe('roteiro-de-teste-4521.xlsx');
    const bytes = readFileSync((await download.path())!);
    expect([...bytes.subarray(0, 2)]).toEqual([0x50, 0x4b]);

    await panel.getByRole('button', { name: 'Anexar ao card' }).click();
    await expect(page.getByText('Roteiro anexado ao card, com um comentário avisando.')).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Anexar de novo' })).toBeVisible();

    await page.goto('/#agentes');
    await expect(page.getByText('Especialista em teste').first()).toBeVisible();
  });
});
