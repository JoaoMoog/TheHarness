import { expect, test } from '@playwright/test';

/**
 * A primeira vez no Maestro (0.46.0): menu na lateral, Sala no modo Simples e,
 * sem nada conectado, só os Primeiros passos e as tarefas.
 */

// Sem nada guardado: como quem acabou de instalar (os outros testes partem da Sala Completa).
test.use({ storageState: { cookies: [], origins: [] } });

const places = (page: import('@playwright/test').Page) => page.getByRole('navigation', { name: 'Lugares do app' }).first();

test.describe('a primeira vez', () => {
  test('sem conexão: menu na lateral, os Primeiros passos e a tarefa de agora, e nenhum bloco vazio', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1200 });
    await page.goto('/?dados=locais');
    await expect(page.getByRole('heading', { level: 1, name: 'Sala de controle' })).toBeVisible();

    // O menu fica à esquerda, com a Sala marcada; a faixa de abas do alto não existe mais.
    const sala = places(page).getByRole('link', { name: /^Sala/ });
    await expect(sala).toHaveAttribute('aria-current', 'page');
    const box = await places(page).boundingBox();
    expect(box!.x).toBeLessThan(40);

    const steps = page.getByTestId('setup-banner');
    await expect(steps).toContainText('Primeiros passos');
    await expect(steps.getByRole('listitem')).toHaveCount(3);
    // Sem o Azure, a Sala é a tarefa atual e as de hoje (0.115.0): o painel dos ambientes espera a conexão.
    await expect(page.locator('[data-one-thing]')).toBeVisible();
    await expect(page.locator('[data-environments]')).toHaveCount(0);
    // Os blocos que só diriam "conecte" ficam para depois de conectar.
    await expect(page.getByRole('list', { name: 'Os números de agora' })).toHaveCount(0);
    await expect(page.locator('[data-room-block="timeline"]')).toHaveCount(0);
    await expect(page.locator('[data-room-block="feed"]')).toHaveCount(0);
    // "Agendar Subida" não fica à vista.
    await expect(page.getByRole('group', { name: 'Ações rápidas' }).getByRole('button', { name: 'Agendar Subida' })).toHaveCount(0);

    // O terceiro passo abre o anotar pedido.
    await steps.getByRole('button', { name: /Anotar o primeiro pedido/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });

  test('com tudo conectado, começa no Simples: sem os números e sem o Fluxo ao vivo', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Sala de controle' })).toBeVisible();
    await expect(page.getByTestId('setup-banner')).toHaveCount(0);
    await expect(page.locator('[data-tour="stats"]')).toHaveCount(0);
  });

  test('o menu recolhe para os ícones e o app lembra; as partes do lugar aberto ficam embaixo dele', async ({ page }) => {
    await page.goto('/#subidas');
    const parts = page.getByRole('navigation', { name: 'Partes de Entregas' });
    await expect(parts.getByRole('link')).toHaveText(['Subidas', 'Ambientes', 'Pipelines']);
    await parts.getByRole('link', { name: 'Ambientes' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Ambientes' })).toBeVisible();

    await page.getByRole('button', { name: 'Recolher o menu' }).click();
    await expect(page.getByRole('navigation', { name: 'Partes de Entregas' })).toHaveCount(0);
    await expect(places(page).getByRole('link', { name: 'Entregas' })).toHaveAttribute('aria-current', 'page');
    await page.reload();
    await expect(page.getByRole('button', { name: 'Abrir o menu' })).toBeVisible();
    await page.getByRole('button', { name: 'Abrir o menu' }).click();
    await expect(page.getByRole('navigation', { name: 'Partes de Entregas' })).toBeVisible();
  });
});
