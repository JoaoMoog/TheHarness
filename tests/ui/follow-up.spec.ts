import { expect, test } from '@playwright/test';
import { openMoreActions, openNeeds, openSideTab, openTaskMore } from './tabs';
import type { Page } from '@playwright/test';

/**
 * Parado e prazos (o filtro Prazos da caixa "Precisa de mim", desde a 0.29.0) e o modo foco: a lista do que vence e
 * do que espera alguém, a cobrança pronta para colar, marcar que uma tarefa
 * espera o card de outro time, e o bloco de foco com o resumo do fim.
 */

/** Quinta-feira, 10 de dezembro de 2026, 10:00 em São Paulo. */
async function clockAt(page: Page, iso = '2026-12-10T13:00:00Z'): Promise<void> {
  await page.clock.install({ time: new Date(iso) });
  await page.clock.resume();
}

const panel = (page: Page) => page.getByRole('region', { name: 'Parado e prazos' });

test.describe('Parado e prazos', () => {
  test('junta o que espera alguém e o card de outro time que andou, com a cobrança pronta para copiar', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await clockAt(page);
    await page.goto('/');
    await openNeeds(page, 'Prazos');
    const rows = panel(page).getByTestId('follow-up');
    // O card que a tarefa espera andou: vem primeiro, com "Entendi".
    await expect(rows.first()).toContainText('#5120 Aprovação em lote');
    await expect(rows.first()).toContainText('#7310 andou: Active → Code Review');
    await expect(rows.first()).toContainText('travada por Paula Ribeiro há 2 dias');

    const waiting = rows.filter({ hasText: 'Arquivo de retorno processado duas vezes' });
    await expect(waiting).toContainText('travada por Rafael Souza há 3 dias, cobrado há 1 dia');
    await waiting.getByRole('button', { name: /Copiar cobrança para Rafael Souza/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Mensagem para Rafael Souza' });
    await expect(dialog.getByRole('textbox')).toHaveValue(/^Oi, Rafael! Passando de novo sobre a tarefa #4540 \(Arquivo de retorno processado duas vezes\): ela está esperando liberar a fila de retorno do banco em homologação há 3 dias\./);
    await dialog.getByRole('button', { name: 'Copiar' }).click();
    await expect(page.getByText('Cobrança para Rafael Souza copiada. Cole no Teams.')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^Oi, Rafael!/);
    // A mensagem abriu por cima da caixa; de volta a ela, a cobrança aparece.
    await openNeeds(page, 'Prazos');
    await expect(waiting).toContainText('cobrado hoje');

    // "Entendi": o card que andou sai da frente.
    await rows.first().getByRole('button', { name: /Entendi que o card de Aprovação em lote andou/ }).click();
    await expect(panel(page).getByText('#7310 andou')).toHaveCount(0);
  });

  test('o filtro mostra só o que espera alguém, e a tarefa travada ganha o selo na tela Tarefas', async ({ page }) => {
    await clockAt(page);
    await page.goto('/');
    await openNeeds(page, 'Prazos');
    await panel(page).getByText(/^Esperando/).click();
    await expect(panel(page).getByTestId('follow-up')).toHaveCount(2);
    await page.keyboard.press('Escape');
    await openSideTab(page, 'Minhas tarefas');
    await expect(page.getByRole('list', { name: 'Lista de tarefas' }).getByText('travada por Rafael Souza')).toBeVisible();
  });

  test('na tarefa, "Esperando alguém" lê o card de outro time e o mostra; "Destravar" tira', async ({ page }) => {
    await clockAt(page);
    await page.goto('/#tarefa-4521');
    await openTaskMore(page);
    await page.getByRole('button', { name: 'Marcar que Limite do PIX por horário está esperando alguém' }).click();
    const dialog = page.getByRole('dialog', { name: 'Esta tarefa está esperando alguém?' });
    await dialog.getByLabel('Card de outro time (opcional)').fill('https://dev.azure.com/empresa/Pagamentos/_workitems/edit/7120');
    await dialog.getByLabel('O que falta (opcional)').fill('a API de boletos em homologação');
    await dialog.getByRole('button', { name: 'Marcar como travada' }).click();
    await expect(page.getByText('Marcada como travada por Paula Ribeiro.')).toBeVisible();
    const waiting = page.getByTestId('waiting-panel');
    await expect(waiting).toContainText('Travada por Paula Ribeiro desde hoje.');
    await expect(waiting).toContainText('Card #7120 em Active, com Paula Ribeiro.');
    await expect(waiting).toContainText('Expor a API de boletos registrados em homologação');
    await waiting.getByRole('button', { name: 'Destravar Limite do PIX por horário' }).click();
    await expect(page.getByTestId('waiting-panel')).toHaveCount(0);
  });

  test('um número de card que não parece número é recusado com palavras simples', async ({ page }) => {
    await clockAt(page);
    await page.goto('/#tarefa-4521');
    await openTaskMore(page);
    await page.getByRole('button', { name: 'Marcar que Limite do PIX por horário está esperando alguém' }).click();
    const dialog = page.getByRole('dialog', { name: 'Esta tarefa está esperando alguém?' });
    await dialog.getByLabel('Card de outro time (opcional)').fill('abc');
    await dialog.getByRole('button', { name: 'Marcar como travada' }).click();
    await expect(dialog.getByRole('alert')).toHaveText(/não parece o número de um card/);
  });
});

test.describe('modo foco', () => {
  test('"Foco por 1h" deixa só o bloco e a tarefa atual; no fim, o resumo do que chegou até "Visto"', async ({ page }) => {
    await clockAt(page);
    await page.goto('/');
    await openMoreActions(page);
    await page.getByRole('button', { name: 'Foco por 1 h' }).click();
    const room = page.getByTestId('focus-room');
    await expect(room).toContainText('Modo foco até 11:00');
    await expect(room).toContainText('faltam 1 h');
    // Só o bloco: o resto da Sala espera.
    await expect(page.getByRole('heading', { name: 'Ambientes', exact: true })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Parado e prazos' })).toHaveCount(0);
    await expect(page.getByText('Foco até 11:00', { exact: true })).toBeVisible();
    await expect(page.getByText('Foco até 11:00. Os avisos esperam.')).toBeVisible();
    await expect(room.getByTestId('focus-held')).toHaveText('Nenhum aviso esperando ainda.');
    await expect(room).toContainText('Bloco marcado no seu calendário.');

    await room.getByRole('button', { name: 'Terminar foco' }).click();
    const summary = page.getByRole('region', { name: 'Enquanto você estava em foco' });
    await expect(summary).toBeVisible();
    await expect(page.getByRole('heading', { name: 'O que sobe', exact: true })).toBeVisible();
    await summary.getByRole('button', { name: 'Visto' }).click();
    await expect(summary).toHaveCount(0);
  });

  test('a duração pode ser escolhida antes de começar', async ({ page }) => {
    await clockAt(page);
    await page.goto('/');
    await openMoreActions(page);
    await page.getByLabel('Escolher a duração do foco').selectOption('30');
    await page.getByRole('button', { name: 'Foco por 30 min' }).click();
    await expect(page.getByTestId('focus-room')).toContainText('Modo foco até 10:30');
  });
});
