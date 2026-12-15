import { expect, test } from '@playwright/test';
import { openAsk } from './tabs';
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

test.describe('a Sala mais simples', () => {
  test('"Agora" mostra uma coisa grande, com o botão que resolve; "Depois" passa para a próxima e dá para trazer de volta', async ({ page }) => {
    await page.goto('/');
    const card = agora(page);
    await expect(card.locator('[data-now-item]')).toHaveCount(1);
    await expect(card.getByText(/^1 de \d+$/)).toBeVisible();
    const first = await card.locator('[data-now-item] p').first().innerText();
    await card.getByRole('button', { name: new RegExp(`^Depois: `) }).click();
    await expect(card.locator('[data-now-item] p').first()).not.toHaveText(first);
    await card.getByRole('button', { name: 'Trazer de volta 1 deixado para depois' }).click();
    await expect(card.locator('[data-now-item] p').first()).toHaveText(first);
    // "Agora" vem antes dos números.
    const order = await page.evaluate(() => {
      const now = document.querySelector('[data-tour="needsMe"]')!;
      const stats = document.querySelector('[data-tour="stats"]')!;
      return now.compareDocumentPosition(stats) & Node.DOCUMENT_POSITION_FOLLOWING;
    });
    expect(order).toBeTruthy();
  });

  test('de manhã a Sala diz por quê: a daily entra no "Agora" e o Meu dia sobe', async ({ page }) => {
    await clockAt(page, '2026-11-25T12:30:00Z'); // 9:30 em Brasília
    await page.goto('/');
    await expect(page.locator('[data-moment="morning"]')).toContainText('Manhã');
    await expect(agora(page)).toContainText('Sua daily está pronta');
    await expect(page.locator('#room-my-day')).toBeVisible();
  });

  test('durante o dia o Meu dia espera o fim do dia, e volta ao desligar o momento', async ({ page }) => {
    await clockAt(page, '2026-11-25T17:00:00Z'); // 14:00 em Brasília
    await page.goto('/');
    const later = page.getByRole('region', { name: 'Blocos guardados' });
    await expect(later.getByRole('button', { name: 'Mostrar Meu dia' })).toContainText('volta no fim do dia');
    await expect(page.locator('#room-my-day')).toHaveCount(0);

    // O momento fica num selo ao lado do relógio; desligar fica em "O que eu vejo" (0.46.0).
    await page.getByRole('button', { name: 'O que eu vejo' }).click();
    const seeing = page.getByRole('dialog', { name: 'O que eu vejo' });
    await seeing.getByRole('button', { name: 'Como a Sala se comporta' }).click();
    await seeing.getByRole('switch', { name: 'Acompanhar o momento do dia' }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-moment]')).toHaveCount(0);
    await expect(page.locator('#room-my-day')).toBeVisible();
  });

  test('o que não tem nada a dizer vira um nome em "Tudo certo", e um clique abre o bloco', async ({ page }) => {
    await page.goto('/');
    const lines = page.getByRole('region', { name: 'Blocos guardados' });
    await expect(lines.getByText('Tudo certo')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Custo da AWS' })).toHaveCount(0);
    await lines.getByRole('button', { name: 'Mostrar Custo da AWS' }).click();
    await expect(page.getByRole('region', { name: 'Custo da AWS' })).toBeVisible();

    // Em "O que eu vejo" (Como a Sala se comporta), dá para mostrar sempre todos os blocos.
    await page.getByRole('button', { name: 'O que eu vejo' }).click();
    const dialog = page.getByRole('dialog', { name: 'O que eu vejo' });
    await dialog.getByRole('button', { name: 'Como a Sala se comporta' }).click();
    await dialog.getByRole('switch', { name: 'Esconder o que não tem nada a dizer' }).click();
    await dialog.getByRole('button', { name: 'Pronto' }).click();
    await page.reload();
    await expect(page.getByRole('region', { name: 'Custo da AWS' })).toBeVisible();
  });

  test('cada tarefa mostra o caminho até a produção e só o próximo passo; o resto fica em "Mais"', async ({ page }) => {
    await page.goto('/');
    const current = page.getByRole('region', { name: /^Você está em: / });
    await expect(current.locator('[data-trail]')).toBeVisible();
    await expect(current.getByRole('list', { name: /^Caminho até produção: / })).toBeVisible();
    await expect(current.getByRole('button', { name: 'Abrir no VS Code' })).toHaveCount(0);
    await current.getByRole('button', { name: /^Mais ações de / }).click();
    const more = page.getByRole('dialog', { name: /^Mais ações de / });
    await expect(more.getByRole('button', { name: /^Concluir/ })).toBeVisible();
    await page.keyboard.press('Escape');
    // As tarefas em andamento da lista também mostram o caminho.
    await expect(page.locator('[data-trail]').nth(1)).toBeVisible();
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
