import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * Pessoas e comunicação: avisar quem pediu quando chega em produção, a wiki do
 * sistema proposta pela IA, o roteiro da demo da sprint e as perguntas ao
 * histórico no Ctrl K.
 */

/** Quinta-feira, 10 de dezembro de 2026, 10:00 em São Paulo. */
async function clockAt(page: Page, iso = '2026-12-10T13:00:00Z'): Promise<void> {
  await page.clock.install({ time: new Date(iso) });
  await page.clock.resume();
}

test.describe('avisar quem pediu', () => {
  test('a tarefa que chegou em produção mostra a mensagem pronta; copiar marca como avisado', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await clockAt(page);
    await page.goto('/#tarefa-4412');
    const strip = page.getByTestId('tell-requester');
    await expect(strip).toContainText('Chegou em produção');
    await expect(strip).toContainText('Carlos Lima ainda não sabe');
    await strip.getByRole('button', { name: 'Ver mensagem' }).click();
    const dialog = page.getByRole('dialog', { name: 'Avisar Carlos Lima' });
    await expect(dialog.getByRole('textbox')).toHaveValue(/^Oi, Carlos! O que você pediu já está no ar: Ajuste no cálculo de juros \(#4412\)\./);
    await expect(dialog.getByRole('textbox')).toHaveValue(/- O valor bate com a planilha do financeiro\./);
    await dialog.getByRole('button', { name: 'Copiar e marcar como avisado' }).click();
    await expect(page.getByText('Mensagem copiada. Cole na conversa com Carlos Lima.')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^Oi, Carlos!/);
    await expect(page.getByTestId('tell-requester')).toHaveCount(0);
  });
});

test.describe('wiki viva', () => {
  test('a IA propõe a página do sistema, a pessoa revisa o que muda e publica', async ({ page }) => {
    await clockAt(page);
    await page.goto('/#tarefa-4412');
    const panel = page.getByTestId('wiki-panel');
    await expect(panel).toContainText('Wiki do sistema');
    await expect(panel.getByLabel('Página na wiki')).toHaveValue('/Portal de Pagamentos MM');
    await panel.getByRole('button', { name: 'Propor atualização' }).click();
    await expect(panel).toContainText('Proposta pronta', { timeout: 15_000 });
    await panel.getByRole('button', { name: 'Revisar e publicar' }).click();
    const dialog = page.getByRole('dialog', { name: 'Wiki: /Portal de Pagamentos MM' });
    await expect(dialog).toContainText('Registra a entrega em "O que mudou".');
    await expect(dialog.getByRole('listitem').filter({ hasText: '#4412 Ajuste no cálculo de juros' }).first()).toBeVisible();
    await dialog.getByText('Texto da página', { exact: true }).click();
    await expect(dialog.getByRole('textbox', { name: 'Texto da página' })).toHaveValue(/## O que mudou/);
    await dialog.getByRole('button', { name: 'Publicar na wiki' }).click();
    await expect(page.getByText('Página publicada na wiki.')).toBeVisible();
    await expect(panel).toContainText('Publicada na wiki');
    await expect(panel.getByRole('link', { name: 'Abrir a página' })).toBeVisible();
  });
});

test.describe('roteiro da demo', () => {
  test('em Subidas, monta o roteiro do período com quem pediu e o que mostrar', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await clockAt(page);
    await page.goto('/#subidas');
    await page.getByRole('button', { name: 'Roteiro da demo' }).click();
    const dialog = page.getByRole('dialog', { name: 'Roteiro da demo da sprint' });
    await expect(dialog).toContainText('1 item subiu neste período.');
    await dialog.getByLabel(/Incluir o que está em homologação/).check();
    await expect(dialog).toContainText('3 itens subiram neste período.');
    await dialog.getByRole('button', { name: 'Montar roteiro' }).click();
    const steps = dialog.getByTestId('demo-step');
    await expect(steps).toHaveCount(3, { timeout: 15_000 });
    await expect(steps.first()).toContainText('#4412 Ajuste no cálculo de juros');
    await expect(steps.first()).toContainText('pedido por Carlos Lima');
    await expect(steps.first()).toContainText('Mostrar:');
    await expect(steps.last()).toContainText('em homologação');
    await dialog.getByRole('button', { name: 'Copiar roteiro' }).click();
    await expect(page.getByText('Roteiro copiado.')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^### Roteiro da demo: /);
  });
});

test.describe('pergunte ao histórico', () => {
  test('no Ctrl K, uma pergunta vira "Perguntar ao histórico" e a resposta vem com as fontes', async ({ page }) => {
    await clockAt(page);
    await page.goto('/');
    await page.keyboard.press('Control+k');
    const search = page.getByRole('dialog', { name: 'Buscar' });
    await search.getByRole('combobox').fill('quando mexemos no cálculo de juros?');
    await expect(search.getByRole('option', { name: /Perguntar ao histórico/ })).toBeVisible();
    await page.keyboard.press('Enter');
    const answer = search.getByTestId('history-answer');
    await expect(answer).toContainText('Pergunte ao histórico');
    await expect(answer).toContainText('Ajuste no cálculo de juros', { timeout: 15_000 });
    await answer.getByRole('button', { name: 'Abrir' }).first().click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/juros/i);
  });
});
