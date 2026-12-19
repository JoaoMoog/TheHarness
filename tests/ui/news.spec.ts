import { expect, test } from '@playwright/test';
import { openNeeds, openTab, toOneThing } from './tabs';

test.describe('"novidades" e "o card mudou"', () => {
  test('as novidades ficam na caixa "Precisa de mim"; a IA resume sozinha e diz por onde começar', async ({ page }) => {
    await page.goto('/#sala');
    await openNeeds(page, 'Novidades');
    const news = page.getByRole('region', { name: 'Novidades' });
    await expect(news).toContainText('Desde');
    // Sem clicar em nada: o resumo da IA chega sozinho.
    await expect(news.getByText(/^Resumo da IA/)).toBeVisible({ timeout: 15_000 });
    await expect(news.getByRole('heading', { name: 'Comece por' })).toBeVisible();
    await expect(news.getByRole('link', { name: /Limite do PIX por horário/ }).first()).toBeVisible();
    // O resto fica num "Tudo o que mudou".
    await news.getByText(/^Tudo o que mudou/).click();
    await expect(news).toContainText('O card mudou: critérios, prazo');
    // "Visto": as novidades recomeçam a contar a partir de agora.
    await news.getByRole('button', { name: 'Visto: marcar as novidades como vistas' }).click();
    await expect(page.getByRole('region', { name: 'Novidades' })).toContainText('Nada de novo desde a última vez');
  });

  test('a tarefa mostra o que mudou no card, com a explicação da IA, até "Entendi"', async ({ page }) => {
    await page.goto('/#tarefa-4521');
    const change = page.getByRole('region', { name: 'O card mudou no Azure' });
    await expect(change).toContainText('Critérios novos');
    await expect(change).toContainText('O limite do dia continua funcionando como hoje.');
    await expect(change).toContainText('Prazo:');
    await expect(change).toContainText('Entrou um critério novo', { timeout: 15_000 });
    await expect(change).toContainText('O que fazer');
    await change.getByRole('button', { name: 'Entendi a mudança no card de "Limite do PIX por horário"' }).click();
    await expect(change).toHaveCount(0);
    await openTab(page, 'Detalhes');
    await expect(page.getByText('A mudança no card foi vista.')).toBeVisible();
  });

  test('no Dashboard, a tarefa cujo card mudou tem uma etiqueta', async ({ page }) => {
    await page.goto('/#sala');
    await toOneThing(page);
    const card = page.getByRole('region', { name: 'Você está em: Limite do PIX por horário' });
    await expect(card.getByText('Card mudou')).toBeVisible();
  });
});
