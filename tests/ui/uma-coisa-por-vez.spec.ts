import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { passSwitch } from './tabs';

/**
 * "Uma coisa por vez" (0.79.0, o 12º levantamento): a Sala mostra a tarefa em
 * que a pessoa está, o próximo passo pequeno e as de hoje; trocar de tarefa
 * guarda o fio, e a tarefa deixada volta quando a pessoa quiser.
 */

// Com "uma coisa por vez" escolhida (desde a 0.115.0 a Sala abre no painel inteiro).
test.use({
  storageState: {
    cookies: [],
    origins: [
      {
        origin: 'http://localhost:5184',
        localStorage: [
          { name: 'maestro-sala-do-meu-jeito', value: JSON.stringify({ mode: 'complete' }) },
          { name: 'maestro-lembrar:sala-inteira', value: '0' },
        ],
      },
    ],
  },
});

const room = (page: Page) => page.locator('[data-one-thing]');

async function openRoom(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  await expect(room(page)).toBeVisible();
}

test.describe('uma coisa por vez', () => {
  test('o Dashboard mostra só a tarefa atual; "Ver o Dashboard inteiro" mostra o resto e volta', async ({ page }) => {
    await openRoom(page);
    await expect(room(page).getByText('Limite do PIX por horário').first()).toBeVisible();
    await expect(room(page).getByText('Próximo passo').first()).toBeVisible();
    await expect(page.locator('[data-room-block]')).toHaveCount(0);

    await page.getByRole('button', { name: 'Ver o Dashboard inteiro' }).click();
    await expect(room(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Voltar para uma coisa por vez' }).click();
    await expect(room(page)).toBeVisible();
  });

  test('o próximo passo: escrever, guardar e marcar feito vai para o "Feito hoje"', async ({ page }) => {
    await openRoom(page);
    await room(page).getByRole('button', { name: 'Escrever' }).click();
    await room(page).getByPlaceholder('Ex.: Rodar os testes do limite e conferir o caso das 22h').fill('Rodar os testes do limite');
    await room(page).getByRole('button', { name: 'Guardar passo' }).click();
    await expect(room(page).getByText('Rodar os testes do limite')).toBeVisible();

    await room(page).getByRole('button', { name: 'Feito, qual o próximo?' }).click();
    await expect(room(page).getByText('Sem próximo passo ainda.')).toBeVisible();
    await expect(room(page).locator('[data-done-today]').or(room(page).getByText(/Feito hoje/)).first()).toBeVisible();
  });

  test('o Copilot sugere um passo pequeno', async ({ page }) => {
    await openRoom(page);
    await room(page).getByRole('button', { name: 'Sugerir' }).click();
    await expect(room(page).getByText('sugerido pelo Copilot')).toBeVisible();
  });

  test('anotar para depois sem sair da tarefa', async ({ page }) => {
    await openRoom(page);
    await room(page).getByRole('button', { name: 'Anotar para depois' }).click();
    await page.getByPlaceholder('Ex.: Ver aquele log do boleto').fill('Ver o log do boleto');
    await page.getByRole('button', { name: 'Anotar', exact: true }).click();
    await expect(room(page).getByText('1 anotação para depois')).toBeVisible();
    await room(page).getByRole('button', { name: 'Ver', exact: true }).last().click();
    const dialog = page.getByRole('dialog', { name: 'Para depois' });
    await expect(dialog.getByText('Ver o log do boleto')).toBeVisible();
    await dialog.getByRole('button', { name: 'Apagar "Ver o log do boleto"' }).click();
    await expect(dialog.getByText(/Nada anotado/)).toBeVisible();
  });

  test('as de hoje, trocar com o fio guardado e voltar para onde estava', async ({ page }) => {
    await openRoom(page);
    await room(page).getByRole('button', { name: 'Escolher as de hoje' }).click();
    const today = page.getByRole('dialog', { name: 'As de hoje' });
    await expect(today.getByText(/^3 de 3/)).toBeVisible();
    await today.getByRole('button', { name: 'Começar o dia com estas' }).click();
    await expect(today).toHaveCount(0);

    const list = room(page).locator('[data-today-list]');
    await expect(list).toBeVisible();
    await list.getByRole('button', { name: 'Trocar para esta' }).first().click();

    const ask = page.getByRole('dialog', { name: 'Antes de trocar de tarefa' });
    await expect(ask).toBeVisible();
    await ask.getByLabel('Próximo passo, quando voltar').fill('Conferir o caso das 22h');
    await ask.getByRole('radio', { name: 'Apareceu algo urgente' }).click();
    await ask.getByTestId('switch-thread-save').click();
    await expect(ask).toHaveCount(0);
    // Com a IA conectada, a troca ainda pergunta pelos agentes, como sempre.
    await page.getByRole('dialog', { name: 'Resolver com o agente?' }).getByRole('button', { name: 'Eu mesmo faço' }).click();

    await expect(room(page).getByText(/Você deixou .*Limite do PIX por horário/)).toBeVisible();
    await room(page).getByRole('button', { name: 'Voltar para Limite do PIX por horário' }).click();
    // Voltar também passa pelo modal, porque a outra tarefa está em andamento; trocar sem guardar segue.
    await passSwitch(page);
    await page.getByRole('dialog', { name: 'Resolver com o agente?' }).getByRole('button', { name: 'Eu mesmo faço' }).click();
    await expect(room(page).getByText('Conferir o caso das 22h')).toBeVisible();
  });

  test('o Copilot escolhe as de hoje pelo que você está fazendo, com o porquê de cada uma', async ({ page }) => {
    await openRoom(page);
    await room(page).getByRole('button', { name: 'Escolher as de hoje' }).click();
    const today = page.getByRole('dialog', { name: 'As de hoje' });
    await expect(today.getByText(/O Copilot escolheu pelo que você está fazendo/)).toBeVisible();
    await expect(today.getByText(/^Hoje: /)).toBeVisible();
    await expect(today.getByRole('checkbox', { checked: true })).toHaveCount(3);
    await today.getByRole('button', { name: 'Começar o dia com estas' }).click();
    const list = room(page).locator('[data-today-list]');
    await expect(list.getByText(/^Hoje: /)).toBeVisible();
    await expect(list.getByRole('listitem').first().locator('.text-caption').first()).not.toBeEmpty();
  });

  test('desligar em Ajustes traz o Dashboard de sempre', async ({ page }) => {
    await openRoom(page);
    await page.goto('/#ajustes');
    const toggle = page.getByRole('switch', { name: 'Uma coisa por vez' });
    await expect(toggle).toBeChecked();
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await page.getByRole('navigation', { name: 'Lugares do app' }).first().getByRole('link', { name: /^Dashboard/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    await expect(room(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Ver o Dashboard inteiro' })).toHaveCount(0);
  });

  test('no celular cabe sem rolar para o lado', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openRoom(page);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(wide).toBeLessThanOrEqual(1);
  });
});
