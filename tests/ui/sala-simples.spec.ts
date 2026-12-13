import { expect, test } from '@playwright/test';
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

  test('de manhã a Sala diz por quê: a daily entra no "Agora", o Meu dia sobe e o Check-in espera o fim do dia', async ({ page }) => {
    await clockAt(page, '2026-11-25T12:30:00Z'); // 9:30 em Brasília
    await page.goto('/');
    await expect(page.locator('[data-moment="morning"]')).toContainText('Manhã · No alto: a daily e por onde começar.');
    await expect(agora(page)).toContainText('Sua daily está pronta');
    const later = page.getByRole('region', { name: 'Blocos guardados' });
    await expect(later.getByRole('button', { name: 'Mostrar Check-in com o Maestro' })).toContainText('volta no fim do dia');
    await expect(page.locator('#room-checkin')).toHaveCount(0);

    // Espiar o fim do dia: o Check-in sobe, e a linha diz que é só para ver.
    await page.getByRole('group', { name: 'Momento do dia' }).getByRole('button', { name: 'Fim do dia' }).click();
    await expect(page.locator('[data-moment="evening"]')).toContainText('Vendo como a Sala fica: Fim do dia.');
    await expect(page.locator('#room-checkin')).toBeVisible();
    await expect(agora(page)).toContainText('Registrar o dia');
    await page.getByRole('button', { name: 'Voltar para agora' }).click();
    await expect(page.locator('[data-moment="morning"]')).toBeVisible();

    // Desligar: a Sala fica igual o dia todo, e o Check-in volta ao lugar de sempre.
    await page.getByRole('button', { name: 'Deixar a Sala sempre igual' }).click();
    await expect(page.locator('[data-moment]')).toHaveCount(0);
    await expect(page.locator('#room-checkin')).toBeVisible();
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

  test('"Peça ao Maestro" mostra o que vai fazer antes de fazer, e o que não é pedido vira busca', async ({ page }) => {
    await page.goto('/');
    const field = page.getByRole('textbox', { name: 'Peça ao Maestro' });
    await field.click();
    const preview = page.locator('[data-ask-preview]');
    await expect(preview).toContainText('Dá para pedir');
    await preview.getByRole('button', { name: 'foco 30 min' }).click();
    await expect(field).toHaveValue('foco 30 min');
    await expect(preview).toContainText('O Maestro vai');
    await expect(preview).toContainText('Ligar o modo foco por 30 min');
    await expect(preview).toContainText('Começa agora. Dá para parar quando quiser.');

    await field.fill('sobe o #4521 para homologação');
    await expect(preview).toContainText('Subir #4521 para Homologação');
    await expect(preview).toContainText('Nada acontece até você confirmar lá.');
    await preview.getByRole('button', { name: 'Fazer' }).click();
    await expect(page.getByRole('dialog').first()).toBeVisible();
    await page.keyboard.press('Escape');

    await field.fill('boletos');
    await expect(preview).toContainText('Não reconheci um pedido.');
    await field.press('Enter');
    const search = page.getByRole('dialog', { name: 'Buscar' });
    await expect(search.getByRole('combobox')).toHaveValue('boletos');
  });
});
