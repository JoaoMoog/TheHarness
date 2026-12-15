import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { openTab } from './tabs';

/**
 * Novidades de dezembro, ideias 7 a 12: dossiê da tarefa, segredo no log da
 * pipeline, alertas de segurança do Azure, teste de tela que se conserta, os
 * 4 números de entrega e as vozes novas do Polly.
 */

async function clockAt(page: Page, iso = '2026-12-15T13:00:00Z'): Promise<void> {
  await page.clock.install({ time: new Date(iso) });
  await page.clock.resume();
}

test('os 4 números de entrega aparecem no alto da Qualidade e mostram as Subidas que contam', async ({ page }) => {
  await clockAt(page);
  await page.goto('/?cenario=entregas#aprender');
  const numbers = page.getByRole('region', { name: 'Os 4 números de entrega' });
  await expect(numbers).toBeVisible();
  await expect(numbers.getByRole('button', { name: /^Ver as Subidas de/ })).toHaveCount(4);
  await numbers.getByRole('button', { name: /^Ver as Subidas de/ }).first().click();
  const modal = page.getByRole('dialog', { name: /^Subidas que contam em/ });
  await expect(modal).toBeVisible();
  await expect(modal.getByRole('listitem').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();
});

test('segredo no log da pipeline: aviso vermelho com o trecho escondido e "Já resolvi"', async ({ page }) => {
  await clockAt(page);
  await page.goto('/#sala');
  await page.getByRole('list', { name: 'As outras' }).getByRole('listitem').filter({ hasText: 'Aprovação em lote' }).getByRole('link', { name: 'Ver por que quebrou' }).click();
  const leak = page.getByRole('region', { name: 'Senha ou chave no log da pipeline' });
  await expect(leak).toContainText('db-hml.approver.interno');
  await expect(leak).not.toContainText('Xk123');
  await leak.getByRole('button', { name: 'Já resolvi' }).click();
  await expect(leak).toBeHidden();
});

test('dossiê da tarefa: ver e pedir para anexar ao card', async ({ page }) => {
  await clockAt(page);
  await page.goto('/#tarefa-5120');
  await openTab(page, 'Detalhes');
  const dossier = page.getByRole('region', { name: 'Dossiê da tarefa' });
  await expect(dossier).toBeVisible();
  await dossier.getByRole('button', { name: /Ver o dossiê|Ver/ }).first().click();
  const modal = page.getByRole('dialog', { name: /^Dossiê da tarefa · / });
  await expect(modal).toBeVisible();
  await modal.getByRole('button', { name: 'Anexar ao card (v1)' }).click();
  await expect(page.getByText('dossie-5120-v1.html anexado ao card.').first()).toBeVisible();
});

test('alertas de segurança do Azure na aba Qualidade, com "Pedir correção"', async ({ page }) => {
  await clockAt(page);
  await page.goto('/#tarefa-5120');
  await openTab(page, 'Qualidade');
  const security = page.getByRole('region', { name: 'Alertas de segurança do Azure' });
  await expect(security).toContainText('Ainda não conferido nesta tarefa.');
  await security.getByRole('button', { name: 'Conferir alertas' }).click();
  await expect(security.getByRole('listitem').first()).toBeVisible();
  await expect(security).toContainText('Copilot Autofix do Azure fica de fora');
});

test('teste de tela que quebrou ganha "Consertar o teste de tela"', async ({ page }) => {
  await clockAt(page);
  await page.goto('/?cenario=entregas#sala');
  await page.getByRole('list', { name: 'As outras' }).getByRole('listitem').filter({ hasText: 'Aprovação em lote' }).getByRole('link', { name: 'Ver por que quebrou' }).click();
  await expect(page.getByText('Quebrou um teste de tela: tests/aprovacao.spec.ts').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^Consertar o teste de tela da tarefa/ }).first()).toBeVisible();
});
