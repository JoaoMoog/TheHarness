import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * A caixa de avisos (o sino no alto de toda tela) e "O que o Maestro fez por
 * você", na outra aba: lido e não lido, grupos silenciados, a linha do tempo
 * com filtros e páginas, e o "Desfazer" com confirmação.
 */

async function clockAt(page: Page, iso: string): Promise<void> {
  await page.clock.install({ time: new Date(iso) });
  await page.clock.resume();
}

const bell = (page: Page) => page.locator('[data-alerts-button]');
const box = (page: Page) => page.getByRole('dialog', { name: 'Avisos' });

test.beforeEach(async ({ page }) => {
  // Quarta, 10 de dezembro de 2026, 15:00 em São Paulo.
  await clockAt(page, '2026-12-10T18:00:00Z');
});

test('o sino diz quantos avisos novos há e abre a caixa nos não lidos', async ({ page }) => {
  await page.goto('/');
  await expect(bell(page)).toHaveAttribute('aria-label', /Avisos: \d+ novos?/);
  await bell(page).click();
  await expect(box(page)).toBeVisible();
  await expect(box(page).getByRole('radio', { name: 'Não lidos' })).toBeChecked();
  // Os avisos do Windows também ficam aqui.
  await expect(box(page).getByRole('heading', { name: /Saúde de produção/ })).toBeVisible();
  await expect(box(page).getByText('Também saiu no Windows').first()).toBeVisible();

  await box(page).getByRole('button', { name: 'Marcar tudo como lido' }).click();
  await expect(box(page).getByText('Nada novo. Quando o Maestro avisar algo, aparece aqui.')).toBeVisible();
  await expect(bell(page)).toHaveAttribute('aria-label', 'Avisos: nada novo');
  // "Todos" mostra o histórico, com o que já foi lido.
  await box(page).getByText('Todos', { exact: true }).click();
  await expect(box(page).getByRole('heading', { name: /Saúde de produção/ })).toBeVisible();
});

test('marcar um como lido e de novo como não lido muda o número do sino', async ({ page }) => {
  await page.goto('/');
  const before = Number((await bell(page).getAttribute('aria-label'))!.match(/(\d+)/)![1]);
  await bell(page).click();
  const health = box(page).getByRole('region', { name: /Saúde de produção/ });
  await health.getByRole('button', { name: /^Marcar como lido: / }).click();
  await expect(bell(page)).toHaveAttribute('aria-label', before - 1 === 0 ? 'Avisos: nada novo' : new RegExp(`Avisos: ${before - 1} novo`));
  await box(page).getByText('Todos', { exact: true }).click();
  await box(page).getByRole('region', { name: /Saúde de produção/ }).getByRole('button', { name: /^Marcar como não lido: / }).click();
  await expect(bell(page)).toHaveAttribute('aria-label', new RegExp(`Avisos: ${before} novo`));
});

test('silenciar um grupo tira os avisos dele do sino, e dá para voltar a avisar', async ({ page }) => {
  await page.goto('/');
  await bell(page).click();
  await box(page).getByText('Todos', { exact: true }).click();
  const before = Number((await bell(page).getAttribute('aria-label'))!.match(/(\d+)/)?.[1] ?? 0);
  const health = box(page).getByRole('region', { name: /Saúde de produção/ });
  await health.getByRole('button', { name: 'Silenciar: Saúde de produção' }).click();
  await expect(health.getByText('Silenciado', { exact: true })).toBeVisible();
  await expect(health.getByText(/continua guardado aqui, mas sem aviso do Windows/)).toBeVisible();
  await expect(bell(page)).toHaveAttribute('aria-label', before - 1 === 0 ? 'Avisos: nada novo' : new RegExp(`Avisos: ${before - 1} novo`));
  await health.getByRole('button', { name: 'Voltar a avisar: Saúde de produção' }).click();
  await expect(health.getByText('Silenciado', { exact: true })).toHaveCount(0);
});

test('clicar num aviso abre o que ele diz e o marca como lido', async ({ page }) => {
  await page.goto('/');
  await bell(page).click();
  const pipelines = box(page).getByRole('region', { name: /^Pipelines/ });
  await pipelines.getByRole('listitem').first().getByRole('button').first().click();
  // O detalhe da execução abre por cima, como na Sala.
  await expect(page.getByRole('dialog')).not.toHaveAccessibleName('Avisos');
  await page.keyboard.press('Escape');
  await bell(page).click();
  await box(page).getByText('Todos', { exact: true }).click();
  await expect(box(page).getByRole('region', { name: /^Pipelines/ }).getByRole('button', { name: /^Marcar como não lido: / }).first()).toBeVisible();
});

test('"O que o Maestro fez": filtros, páginas e "Desfazer" com confirmação', async ({ page }) => {
  await page.goto('/#agentes');
  await page.getByRole('button', { name: 'O que o Maestro fez por você' }).click();
  await expect(box(page).getByRole('tab', { name: 'O que o Maestro fez' })).toHaveAttribute('aria-selected', 'true');
  await expect(box(page).getByRole('heading', { name: 'Hoje' })).toBeVisible();
  // Mais do que cabe numa página: as setas levam ao resto.
  await expect(box(page).getByText(/^1–8 de \d+$/)).toBeVisible();
  await box(page).getByRole('button', { name: 'Próxima página' }).click();
  await expect(box(page).getByText(/^9–\d+ de \d+$/)).toBeVisible();

  // Só os cards.
  await box(page).locator('label').filter({ hasText: /^Cards$/ }).click();
  await expect(box(page).getByText('Moveu o card #4467 de "Active" para "Em homologação"')).toBeVisible();
  await expect(box(page).getByText(/Rodou de novo a pipeline/)).toHaveCount(0);

  // Desfazer pede confirmação e diz o que vai acontecer.
  await box(page).getByRole('button', { name: /^Desfazer: Moveu o card #4467/ }).click();
  await expect(box(page).getByText('O card volta para o estado de antes no Azure DevOps.')).toBeVisible();
  await box(page).getByRole('group', { name: 'Desfazer isto?' }).getByRole('button', { name: 'Desfazer' }).click();
  await expect(box(page).getByRole('listitem').filter({ hasText: 'Moveu o card #4467' }).getByText('Desfeito', { exact: true })).toBeVisible();

  // O que não tem volta diz isso; o que o Azure recusou diz por quê.
  await box(page).locator('label').filter({ hasText: /^Tudo$/ }).click();
  await box(page).getByRole('searchbox', { name: 'Buscar no que foi feito' }).fill('boleto');
  await expect(box(page).getByText('Não deu para desfazer: o PR já foi juntado na develop')).toBeVisible();
  await box(page).getByRole('searchbox', { name: 'Buscar no que foi feito' }).fill('');
  await box(page).getByLabel('Só o que dá para desfazer').check();
  await expect(box(page).getByText('Sem volta pelo app')).toHaveCount(0);
});

test('numa tela estreita, a caixa cabe e nada transborda', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/');
  await bell(page).click();
  await expect(box(page)).toBeVisible();
  const overflow = await box(page).evaluate((element) => element.scrollWidth - element.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await box(page).getByRole('tab', { name: 'O que o Maestro fez' }).click();
  const overflowDone = await box(page).evaluate((element) => element.scrollWidth - element.clientWidth);
  expect(overflowDone).toBeLessThanOrEqual(1);
});
