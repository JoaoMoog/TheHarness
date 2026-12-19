import { expect, test } from '@playwright/test';
import { openNow } from './tabs';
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
const box = (page: Page) => page.getByRole('dialog', { name: 'Caixa do Maestro' });
/** Quantas coisas o sino diz que esperam a pessoa. */
const bellCount = async (page: Page): Promise<number> => Number((await bell(page).getAttribute('aria-label'))!.match(/(\d+) coisas?/)?.[1] ?? 0);
const bellSays = (count: number): RegExp => (count === 0 ? /nada esperando você/ : new RegExp(`: ${count} coisas? precisa`));
/** Abre o sino e vai para a aba do histórico dos avisos. */
async function openAlerts(page: Page): Promise<void> {
  await bell(page).click();
  await box(page).getByRole('tab', { name: /^Avisos/ }).click();
}

test.beforeEach(async ({ page }) => {
  // Quarta, 10 de dezembro de 2026, 15:00 em São Paulo.
  await clockAt(page, '2026-12-10T18:00:00Z');
});

test('o sino diz quantas coisas esperam a pessoa; a aba Avisos abre nos não lidos', async ({ page }) => {
  await page.goto('/');
  await expect(bell(page)).toHaveAttribute('aria-label', /Caixa do Maestro: \d+ coisas? precisa/);
  const before = await bellCount(page);
  await openAlerts(page);
  await expect(box(page)).toBeVisible();
  await expect(box(page).getByRole('radio', { name: 'Não lidos' })).toBeChecked();
  // Os avisos do Windows também ficam aqui.
  await expect(box(page).getByRole('heading', { name: /Saúde de produção/ })).toBeVisible();
  await expect(box(page).getByText('Também saiu no Windows').first()).toBeVisible();

  await box(page).getByRole('button', { name: 'Marcar tudo como lido' }).click();
  await expect(box(page).getByText('Nada novo. Quando o Maestro avisar algo, aparece aqui.')).toBeVisible();
  // Os avisos lidos saem da conta; o que tem estado de verdade (aprovar, revisar, prazos) continua.
  expect(await bellCount(page)).toBeLessThan(before);
  // "Todos" mostra o histórico, com o que já foi lido.
  await box(page).getByText('Todos', { exact: true }).click();
  await expect(box(page).getByRole('heading', { name: /Saúde de produção/ })).toBeVisible();
});

test('marcar um como lido e de novo como não lido muda o número do sino', async ({ page }) => {
  await page.goto('/');
  const before = await bellCount(page);
  await openAlerts(page);
  const health = box(page).getByRole('region', { name: /Saúde de produção/ });
  await health.getByRole('button', { name: /^Marcar como lido: / }).click();
  await expect(bell(page)).toHaveAttribute('aria-label', bellSays(before - 1));
  await box(page).getByText('Todos', { exact: true }).click();
  await box(page).getByRole('region', { name: /Saúde de produção/ }).getByRole('button', { name: /^Marcar como não lido: / }).click();
  await expect(bell(page)).toHaveAttribute('aria-label', bellSays(before));
});

test('silenciar um grupo tira os avisos dele do sino, e dá para voltar a avisar', async ({ page }) => {
  await page.goto('/');
  await openAlerts(page);
  await box(page).getByText('Todos', { exact: true }).click();
  const before = await bellCount(page);
  const health = box(page).getByRole('region', { name: /Saúde de produção/ });
  await health.getByRole('button', { name: 'Silenciar: Saúde de produção' }).click();
  await expect(health.getByText('Silenciado', { exact: true })).toBeVisible();
  await expect(health.getByText(/continua guardado aqui, mas sem aviso do Windows/)).toBeVisible();
  await expect(bell(page)).toHaveAttribute('aria-label', bellSays(before - 1));
  await health.getByRole('button', { name: 'Voltar a avisar: Saúde de produção' }).click();
  await expect(health.getByText('Silenciado', { exact: true })).toHaveCount(0);
});

test('clicar num aviso abre o que ele diz e o marca como lido', async ({ page }) => {
  await page.goto('/');
  await openAlerts(page);
  const pipelines = box(page).getByRole('region', { name: /^Pipelines/ });
  await pipelines.getByRole('listitem').first().getByRole('button').first().click();
  // O detalhe da execução abre por cima, como na Sala.
  await expect(page.getByRole('dialog')).not.toHaveAccessibleName('Caixa do Maestro');
  await page.keyboard.press('Escape');
  await openAlerts(page);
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
  await box(page).getByRole('searchbox', { name: 'Buscar no que foi feito' }).fill('portal-web');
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

test('"Precisa de mim": tudo num lugar só, com um filtro para cada tipo', async ({ page }) => {
  await page.goto('/');
  // O Dashboard mostra o "Agora" em poucas linhas (0.127.0); o modal tem o mais importante, as próximas e "Ver tudo na caixa".
  expect(await page.locator('[data-now-card] [data-now-summary]').count()).toBeLessThanOrEqual(5);
  const block = await openNow(page);
  await expect(block.locator('[data-now-item]')).toHaveCount(1);
  expect(await block.locator('[data-now-next]').count()).toBeGreaterThanOrEqual(3);
  await block.getByRole('button', { name: /Ver tudo na caixa/ }).click();
  await expect(box(page).getByRole('tab', { name: /Precisa de mim/ })).toHaveAttribute('aria-selected', 'true');
  await expect(box(page).getByText(/^1–8 de \d+$/)).toBeVisible();
  // Cada filtro abre o bloco inteiro daquele tipo, com as ações dele.
  await box(page).locator('label').filter({ hasText: /^Aprovar \d+$/ }).click();
  await expect(box(page).locator('[data-approval-inbox]')).toBeVisible();
  await box(page).locator('label').filter({ hasText: /^Prazos \d+$/ }).click();
  await expect(box(page).getByTestId('follow-up').first()).toBeVisible();
  await box(page).locator('label').filter({ hasText: /^Novidades \d+$/ }).click();
  await expect(box(page).getByRole('heading', { name: 'Novidades' })).toBeVisible();
  await box(page).locator('label').filter({ hasText: /^Revisar PR \d+$/ }).click();
  await expect(box(page).getByRole('link', { name: /Abrir no Azure|Azure/ }).first()).toBeVisible();
});
