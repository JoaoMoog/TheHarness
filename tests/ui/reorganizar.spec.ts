import { expect, test } from '@playwright/test';

/**
 * "Reorganizar o board" (0.71.0): o botão no "Mais" da tela Tarefas (antes ao lado de "Minhas tarefas", na Sala) abre uma
 * conversa com o Maestro como PO. Ele conta o panorama, pergunta card a card
 * e, no fim, mostra as mudanças propostas: nada vai para o Azure sem o
 * "Aprovar" da pessoa, ali ou em "Para aprovar". O exemplo "board" traz um
 * board desatualizado (IA e Azure de mentira).
 */

test.describe('reorganizar o board', () => {
  test('conversa como PO: responde com botões e por escrito, revisa e aplica no Azure', async ({ page }) => {
    await page.goto('/?cenario=board#tarefas');
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await page.locator('[data-tasks-more]').click();
    await page.getByTestId('reorganize-open').first().click();
    const dialog = page.getByRole('dialog', { name: 'Reorganizar o board' });
    await expect(dialog).toContainText('Olhei seus 9 cards', { timeout: 15_000 });
    await expect(dialog).toContainText('já está em produção, mas o card segue em “Active”');

    // Botões: concluir o bug que já está em produção.
    await dialog.getByRole('button', { name: 'Concluir (vai para “Resolved”)' }).click();
    await expect(dialog.locator('[data-reorganize-me]').last()).toHaveText('Concluir (vai para “Resolved”)');
    await expect(dialog).toContainText('Passo para em andamento?');

    // Por escrito: o Copilot (de mentira) entende e anota.
    await dialog.getByRole('textbox', { name: 'Sua resposta' }).fill('pode mover, comecei ontem');
    await dialog.getByRole('button', { name: 'Responder' }).click();
    await expect(dialog).toContainText('nada acontece nele há 22 dias');
    await dialog.getByRole('button', { name: 'Ainda estou fazendo' }).click();
    await dialog.getByRole('button', { name: /^Dentro de #3410/ }).click();
    await dialog.getByRole('button', { name: 'Usar a descrição nova' }).click();

    // O último ponto: os cards que faltam viram cards novos, no lugar certo.
    await expect(dialog).toContainText('ainda não tem card');
    await dialog.getByRole('textbox', { name: 'Sua resposta' }).fill('registra uma atividade de relatório de boletos pagos');
    await dialog.getByRole('button', { name: 'Responder' }).click();

    const review = page.getByRole('dialog', { name: /mudanças propostas/ });
    await expect(review).toBeVisible({ timeout: 15_000 });
    await expect(review.locator('[data-reorganize-change="state"]')).toHaveCount(1);
    await expect(review.locator('[data-reorganize-change="parent"]')).toHaveCount(1);
    await expect(review.locator('[data-reorganize-change="detail"]')).toContainText('Filtro por centro de custo.');
    await expect(review.locator('[data-reorganize-change="new"]')).toContainText('Relatório de boletos pagos');
    // Desmarcar tira da conta.
    const total = await review.locator('[data-reorganize-change]').count();
    await review.locator('[data-reorganize-change="new"]').getByRole('checkbox').click();
    await review.getByRole('button', { name: `Aprovar e aplicar ${total - 1}` }).click();
    const done = page.getByRole('dialog', { name: 'Pronto' });
    await expect(done).toContainText(`${total - 1} mudanças aplicadas no Azure.`, { timeout: 15_000 });
  });

  test('"Deixar para depois" guarda o lote em Para aprovar, no sino', async ({ page }) => {
    await page.goto('/?cenario=board#tarefas');
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await page.locator('[data-tasks-more]').click();
    await page.getByTestId('reorganize-open').first().click();
    const dialog = page.getByRole('dialog', { name: 'Reorganizar o board' });
    await dialog.getByRole('button', { name: 'Concluir (vai para “Resolved”)' }).click({ timeout: 15_000 });
    await dialog.getByRole('button', { name: 'Ver 1 mudança' }).click();
    const review = page.getByRole('dialog', { name: '1 mudança proposta' });
    await review.getByRole('button', { name: 'Deixar para depois' }).click();
    await expect(page.getByRole('dialog', { name: 'Pronto' })).toContainText('1 mudança ficou em Para aprovar');
    await page.keyboard.press('Escape');
    await page.locator('[data-alerts-button]').click();
    const inbox = page.getByRole('dialog').filter({ hasText: 'Para aprovar' });
    await expect(inbox.locator('[data-approval-batch]').first()).toContainText('Reorganizar o board');
    await expect(inbox).toContainText('Mudar #4540 Arquivo de retorno processado duas vezes para “Resolved”');
  });

  test('"Não sou responsável" fica lembrado: o card não volta na próxima conversa, e dá para esquecer', async ({ page }) => {
    await page.goto('/?cenario=board#tarefas');
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    const open = async () => {
      await page.locator('[data-tasks-more]').click();
      await page.getByTestId('reorganize-open').first().click();
      const dialog = page.getByRole('dialog', { name: 'Reorganizar o board' });
      await expect(dialog.locator('[data-reorganize-maestro]').nth(1)).toBeVisible({ timeout: 15_000 });
      return dialog;
    };
    let dialog = await open();
    await expect(dialog).toContainText('#4540');
    await dialog.getByRole('button', { name: 'Não sou responsável' }).click();
    await expect(dialog).toContainText('Não pergunto mais dele');
    await dialog.getByRole('button', { name: 'Fechar' }).first().click();
    await expect(dialog).toBeHidden();

    dialog = await open();
    await expect(dialog).toContainText('Deixei de fora 1 card que você disse não ser seu.');
    await expect(dialog).not.toContainText('#4540 “');
    await dialog.getByRole('button', { name: 'O que eu lembro (1)' }).click();
    const memory = dialog.getByTestId('reorganize-memory');
    await expect(memory).toContainText('Não é seu');
    await memory.getByRole('button', { name: /^Esquecer o que lembro de #4540/ }).click();
    await expect(dialog.getByRole('button', { name: 'O que eu lembro (0)' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Fechar' }).first().click();

    dialog = await open();
    await expect(dialog).toContainText('já está em produção, mas o card segue em “Active”');
  });
});
