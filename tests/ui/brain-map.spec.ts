import { expect, test } from '@playwright/test';
import { passSwitch } from './tabs';

/**
 * O Cérebro como mapa (grafo): a visão principal da tela. Cada nota,
 * repositório e sistema é um ponto; clicar mostra o detalhe ao lado, e os
 * agentes aparecem por cima, acendendo o que estão lendo ou escrevendo.
 */

test.describe('o mapa do Cérebro', () => {
  test('abre como mapa, e clicar num ponto mostra só o que ele diz', async ({ page }) => {
    await page.goto('/#cerebro');
    const map = page.getByRole('group', { name: 'Mapa do Cérebro' });
    await expect(map).toBeVisible();
    await expect(page.getByText('9 notas · 5 repositórios')).toBeVisible();
    await expect(map.getByRole('button', { name: 'Sistema Portal de Pagamentos MM' })).toBeVisible();
    await expect(map.getByRole('button', { name: 'Sistema Approver' })).toBeVisible();
    await expect(map.getByRole('button', { name: 'Repositório portal-api' })).toBeVisible();
    // A legenda dá nome a cada cor.
    await expect(page.getByRole('list', { name: 'Legenda' })).toContainText('Cuidado');
    // Sem ninguém trabalhando, o Cérebro está quieto, e o que espera pela pessoa fica ao lado.
    await expect(page.getByRole('region', { name: 'Agora no Cérebro' })).toContainText('Nenhum agente mexendo no Cérebro agora.');
    await expect(page.getByRole('region', { name: 'Para conferir' })).toBeVisible();

    // Uma nota: o texto inteiro aparece ao lado, com Editar e Apagar.
    await map.getByRole('button', { name: /^Nota \(Onde fica\): A lista de centros de custo/ }).click();
    const detail = page.locator('[data-detail="note"]');
    await expect(detail).toContainText('A lista de centros de custo vem da API de cadastro do cliente');
    await expect(detail.getByRole('button', { name: /^Editar:/ })).toBeVisible();
    // Dela dá para ir ao repositório, que diz o que já foi lido dele.
    await detail.getByRole('button', { name: 'approver-api' }).click();
    const repository = page.locator('[data-detail="repository"]');
    await expect(repository).toContainText(/Lido .+ · \d+ notas?/);
    await repository.getByRole('button', { name: 'Fechar detalhe' }).click();
    await expect(page.getByRole('region', { name: 'Agora no Cérebro' })).toBeVisible();

    // A busca acende só o que combina.
    await page.getByRole('searchbox', { name: 'Procurar no mapa' }).fill('pdf');
    await expect(page.getByText(/\d+ pontos? encontrados?/)).toBeVisible();

    // A lista, com tudo por extenso, fica a um clique.
    await page.locator('label', { has: page.getByRole('radio', { name: 'Lista' }) }).click();
    await expect(page.getByRole('region', { name: 'O que já li dos seus projetos' })).toBeVisible();
    await expect(page.getByText('9 notas')).toBeVisible();
  });

  test('os agentes aparecem em cima do mapa, e o que eles leem ou escrevem acende', async ({ page }) => {
    // Um fluxo de agentes começa num bug: o agente da vez lê as notas que vão com o pedido.
    await page.goto('/#tarefa-4498');
    await page.getByRole('region', { name: 'Agora' }).getByRole('button', { name: 'Fazer agora: Erro ao gerar segunda via de boleto' }).click();
    await passSwitch(page);
    await page.getByRole('dialog', { name: 'Resolver com o agente?' }).getByRole('button', { name: 'Começar com o agente' }).click();
    await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: 'Inteligência' }).click();
    await page.getByRole('navigation', { name: 'Partes de Inteligência' }).getByRole('link', { name: 'Cérebro' }).click();
    const now = page.getByRole('region', { name: 'Agora no Cérebro' });
    await expect(now.getByRole('listitem').first()).toContainText(/lendo \d+ coisas para #4498/);
    await expect(page.locator('[data-lit="reading"]').first()).toBeAttached();
    await expect(page.locator('.brain-agent[data-action="reading"]').first()).toBeAttached();

    // O leitor dos projetos lendo um repositório, e depois o que foi escrito no Cérebro.
    const map = page.getByRole('group', { name: 'Mapa do Cérebro' });
    await map.getByRole('button', { name: 'Repositório portal-conciliacao' }).click();
    await page.getByRole('button', { name: 'Ler de novo: portal-conciliacao' }).click();
    await page.getByRole('button', { name: 'Fechar detalhe' }).click();
    await expect(now.locator('[data-worker="reader"]')).toContainText('lendo portal-conciliacao');
    await expect(now).toContainText(/escreveu \d+ notas?/, { timeout: 15_000 });
    await expect(page.locator('[data-lit="writing"]').first()).toBeAttached();
  });
});

test('com um board escolhido em "Meus boards", o Cérebro abre só com os sistemas dele (antes a tela ficava branca)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/#tarefas');
  await page.getByTestId('my-boards').click();
  const panel = page.getByTestId('my-boards-panel');
  await panel.locator('[data-board="Approver"]').getByRole('checkbox').click();
  await expect(page.getByTestId('my-boards')).toHaveAttribute('data-chosen', '1');
  await page.keyboard.press('Escape');

  await page.goto('/#cerebro');
  const map = page.getByRole('group', { name: 'Mapa do Cérebro' });
  await expect(map).toBeVisible();
  await expect(map.getByRole('button', { name: 'Sistema Portal de Pagamentos MM' })).toBeVisible();
  await expect(map.getByRole('button', { name: 'Sistema Approver' })).toHaveCount(0);
  await expect(page.locator('[data-screen-error]')).toHaveCount(0);
  expect(errors).toEqual([]);
});
