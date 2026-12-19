import { expect, test } from '@playwright/test';
import { openAsk, taskDetail, toOneThing, openNow } from './tabs';
import type { Page } from '@playwright/test';

/**
 * A Sala mais simples (0.30.0): "Agora" no alto, blocos que só falam quando
 * têm algo a dizer, a Sala que acompanha o dia, o caminho de cada tarefa com
 * só o próximo passo, e "Peça ao Maestro".
 */

async function clockAt(page: Page, iso: string): Promise<void> {
  await page.clock.install({ time: new Date(iso) });
  await page.clock.resume();
}

const agora = (page: Page) => page.getByRole('region', { name: 'Agora' });

test.describe('o Dashboard mais simples', () => {
  test('"Agora" mostra uma coisa grande, com o botão que resolve; "Depois" passa para a próxima e dá para trazer de volta', async ({ page }) => {
    await page.goto('/');
    // O botão que resolve e o "Depois" ficam no modal "Agora" (0.127.0); no Dashboard, só o resumo.
    await expect(agora(page).locator('[data-now-summary][data-front]')).toHaveCount(1);
    const card = await openNow(page);
    await expect(card.locator('[data-now-item]')).toHaveCount(1);
    const first = await card.locator('[data-now-item] p').first().innerText();
    await card.getByRole('button', { name: new RegExp(`^Depois: `) }).click();
    await expect(card.locator('[data-now-item] p').first()).not.toHaveText(first);
    await card.getByRole('button', { name: 'Trazer de volta 1 deixado para depois' }).click();
    await expect(card.locator('[data-now-item] p').first()).toHaveText(first);
    // Os números da Sala saíram (0.64.0): o "Agora" é o resumo.
    await expect(page.locator('[data-tour="stats"]')).toHaveCount(0);
  });

  test('de manhã a daily não entra mais no "Agora" (0.86.0); o Dashboard não troca blocos de lugar pela hora (0.64.0)', async ({ page }) => {
    await clockAt(page, '2026-11-25T12:30:00Z'); // 9:30 em Brasília
    await page.goto('/');
    await expect(agora(page)).toBeVisible();
    await expect(agora(page)).not.toContainText('Sua daily está pronta');
    // O Meu dia saiu da Sala (0.86.0); não há linha "Para depois" nem a chave do momento.
    await expect(page.locator('#room-my-day')).toHaveCount(0);
    await clockAt(page, '2026-11-25T17:00:00Z'); // 14:00 em Brasília
    await page.reload();
    await expect(agora(page)).toBeVisible();
    await expect(page.getByText('Para depois', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'O que eu vejo' }).click();
    const seeing = page.getByRole('dialog', { name: 'O que eu vejo' });
    await expect(seeing.getByRole('switch', { name: 'Acompanhar o momento do dia' })).toHaveCount(0);
  });

  test('o painel que não tem nada a dizer some: sem pipeline quebrada, o painel delas não aparece (0.124.0)', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'O que sobe', exact: true })).toBeVisible();
    // O custo da AWS saiu do Dashboard: a linha "Tudo certo" e a chave de "Como o Dashboard se comporta" saíram junto.
    await expect(page.getByRole('region', { name: 'Blocos guardados' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Custo da AWS' })).toHaveCount(0);
    await page.getByRole('button', { name: 'O que eu vejo' }).click();
    await expect(page.getByRole('dialog', { name: 'O que eu vejo' }).getByRole('button', { name: 'Como o Dashboard se comporta' })).toHaveCount(0);
  });

  test('cada tarefa mostra o caminho até a produção e só o próximo passo; o resto fica em "Mais"', async ({ page }) => {
    await page.goto('/');
    await toOneThing(page);
    const current = page.getByRole('region', { name: /^Você está em: / });
    await expect(current.locator('[data-trail]')).toBeVisible();
    await expect(current.getByRole('list', { name: /^Caminho até produção: / })).toBeVisible();
    await expect(current.getByRole('button', { name: 'Abrir no VS Code' })).toHaveCount(0);
    await current.getByRole('button', { name: /^Mais ações de / }).click();
    const more = page.getByRole('dialog', { name: /^Mais ações de / });
    await expect(more.getByRole('button', { name: /^Concluir/ })).toBeVisible();
    await page.keyboard.press('Escape');
    // As outras tarefas em andamento mostram o caminho no detalhe da tela Tarefas.
    await expect((await taskDetail(page, 'Aprovação em lote')).locator('[data-trail]')).toBeVisible();
  });

  test('pedir ao Maestro é no campo da busca: o pedido aparece antes de fazer, e nada acontece sem confirmar', async ({ page }) => {
    await page.goto('/');
    // A Sala não tem mais um campo só para pedir (0.60.0): é o mesmo da busca, no alto.
    await expect(page.getByRole('textbox', { name: 'Peça ao Maestro' })).toHaveCount(0);
    const field = await openAsk(page);
    await field.fill('sobe o #4521 para homologação');
    const order = page.getByRole('dialog', { name: 'Buscar' }).getByRole('option', { name: /Subir #4521 para Homologação/ });
    await expect(order).toBeVisible();
    await order.click();
    await expect(page.getByRole('dialog').first()).toBeVisible();
  });
});
