import { expect, test } from '@playwright/test';
import { openAsk, openMoreActions, openTab, showMoreOptions, showQuietBlocks } from './tabs';

/**
 * A arrumação das telas: a Sala equilibrada (abas na esquerda, blocos que
 * recolhem), o "Mais ações", os atalhos de teclado, o compacto e o "voltar
 * onde estava".
 */

test.describe('Dashboard equilibrado', () => {
  test('a coluna da esquerda é o painel dos ambientes e o time, sem Minhas tarefas; os serviços do Datadog são um número no alto', async ({ page }) => {
    await page.goto('/#sala');
    // Desde a 0.115.0, sem abas: os ambientes, as próximas subidas e o time numa linha por pessoa.
    const left = page.locator('[data-room-left]');
    await expect(left.getByRole('heading', { name: 'Ambientes' })).toBeVisible();
    await expect(left.getByRole('heading', { name: 'Próximas subidas' })).toBeVisible();
    await expect(left.getByRole('heading', { name: 'O time' })).toBeVisible();
    await expect(page.getByRole('tablist', { name: 'Partes da coluna da esquerda' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Minhas tarefas' })).toHaveCount(0);
    // Os serviços do Datadog viraram um indicador no alto (0.119.0); o Meu dia saiu na 0.86.0 e a Saúde por repositório na 0.109.0.
    await showQuietBlocks(page);
    await expect(page.locator('[data-kpi="datadog"]')).toContainText('Serviços no Datadog');
    await expect(page.getByRole('heading', { name: 'Serviços no Datadog' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Saúde por repositório' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Meu dia' })).toHaveCount(0);
  });

  test('um bloco recolhe com um clique, e o app lembra', async ({ page }) => {
    await page.goto('/#sala');
    await showQuietBlocks(page);
    await page.getByRole('button', { name: 'Recolher Custo da AWS' }).click();
    await expect(page.locator('[data-room-block="awsCost"]')).toHaveCount(0);
    const collapsed = page.getByRole('region', { name: 'Custo da AWS' });
    await expect(collapsed).toContainText('Recolhido');

    await page.reload();
    await showQuietBlocks(page);
    await expect(page.getByRole('button', { name: 'Mostrar Custo da AWS' })).toBeVisible();
    await page.getByRole('button', { name: 'Mostrar Custo da AWS' }).click();
    await expect(page.locator('[data-room-block="awsCost"]')).toBeVisible();
    // O "Agora" e os erros em produção nunca recolhem.
    await expect(page.getByRole('button', { name: /^Recolher Agora/ })).toHaveCount(0);
  });

  test('o alto do Dashboard tem três ações e o resto em "Mais ações"', async ({ page }) => {
    await page.goto('/#sala');
    await openMoreActions(page);
    const more = page.getByRole('dialog', { name: 'Mais ações' });
    await more.getByRole('button', { name: 'Ver atalhos de teclado' }).click();
    await expect(page.getByRole('dialog', { name: 'Atalhos de teclado' })).toBeVisible();
  });
});

test.describe('atalhos de teclado', () => {
  test('N anota um pedido, ? mostra a lista, e nada acontece enquanto se digita', async ({ page }) => {
    await page.goto('/#sala');
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    await page.keyboard.press('n');
    await expect(page.getByRole('dialog', { name: 'Novo pedido ou card' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.keyboard.press('?');
    const keys = page.getByRole('dialog', { name: 'Atalhos de teclado' });
    await expect(keys).toContainText('Próxima tarefa');
    await page.keyboard.press('Escape');
    await expect(keys).toHaveCount(0);

    // Digitando num campo, a letra vai para o campo.
    const note = await openAsk(page);
    await note.press('n');
    await expect(note).toHaveValue('n');
    await expect(page.getByRole('dialog', { name: 'Novo pedido ou card' })).toHaveCount(0);
  });

  test('J e K andam pelas tarefas da tela Tarefas, e Enter abre a escolhida', async ({ page }) => {
    await page.goto('/#tarefas');
    await expect(page.getByRole('heading', { level: 1, name: 'Tarefas' })).toBeVisible();
    await page.keyboard.press('j');
    const first = page.locator('[data-shortcut-task]').first();
    await expect(first).toBeFocused();
    await page.keyboard.press('j');
    await expect(page.locator('[data-shortcut-task]').nth(1)).toBeFocused();
    await page.keyboard.press('k');
    await expect(first).toBeFocused();
    const title = ((await first.getAttribute('aria-label')) ?? '').replace(/^Abrir a tarefa: (#\d+ )?/, '');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  });

  test('o Ctrl K lista as ações com a tecla de cada uma', async ({ page }) => {
    await page.goto('/#sala');
    await page.keyboard.press('Control+k');
    const search = page.getByRole('dialog', { name: 'Buscar' });
    const capture = search.getByRole('option', { name: /Novo pedido ou card/ });
    await expect(capture).toContainText('N');
    await expect(search.getByRole('option', { name: /Rodar uma pipeline/ })).toBeVisible();
    await capture.click();
    await expect(page.getByRole('dialog', { name: 'Novo pedido ou card' })).toBeVisible();
  });
});

test.describe('o jeito da tela', () => {
  test('compacto e letra maior mudam a tela na hora, e ficam guardados', async ({ page }) => {
    await page.goto('/#ajustes');
    await page.getByRole('group', { name: 'Densidade' }).getByText('Compacto', { exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-density', 'compact');
    await page.getByRole('group', { name: 'Tamanho da letra' }).getByText('Maior', { exact: true }).click();
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe('17.8125px');

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-density', 'compact');
    await page.getByRole('group', { name: 'Densidade' }).getByText('Confortável', { exact: true }).click();
    await page.getByRole('group', { name: 'Tamanho da letra' }).getByText('Normal', { exact: true }).click();
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe('16px');
  });

  test('ao abrir de novo, o app volta à tela e à aba onde estava', async ({ page }) => {
    await page.goto('/#agentes');
    await openTab(page, 'Equipe');

    // Abrir sem endereço é o app abrindo de novo.
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Agentes' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Equipe' })).toHaveAttribute('aria-selected', 'true');

    // Quem preferir começa sempre pela Sala.
    await page.goto('/#ajustes');
    await showMoreOptions(page);
    await page.getByRole('group', { name: 'Ao abrir o app' }).getByText('Abrir no Dashboard', { exact: true }).click();
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  });
});
