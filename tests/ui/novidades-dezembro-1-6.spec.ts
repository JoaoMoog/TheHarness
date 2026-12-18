import { expect, test } from '@playwright/test';
import { showMoreOptions } from './tabs';

/**
 * Novidades de dezembro, ideias 1 a 6: quem pega o card (com certeza),
 * comparar dois modelos, os agentes do VS Code no "Trabalhando agora" e no
 * "Para aprovar", o endereço do host nos Ajustes e o AGENTS.md do Cérebro.
 * O app de exemplo usa um Copilot e um VS Code de mentira.
 */

test.describe('novidades de dezembro, ideias 1 a 6', () => {
  test('o agente do VS Code espera um ok: aparece no "Trabalhando agora" e aprovar responde lá', async ({ page }) => {
    await page.goto('/#agentes');
    const live = page.getByRole('region', { name: 'Trabalhando agora' });
    const vscode = live.locator('[data-vscode-agents]');
    await expect(vscode).toContainText('GitHub Copilot');
    await expect(vscode).toContainText('#4521 Limite do PIX por horário');
    await expect(vscode).toContainText('Quer Rodar no terminal: npm test -- limite-noite');
    // O Claude sem número no título é ligado ao 4498 pela pasta.
    await expect(vscode).toContainText('#4498 Erro ao gerar segunda via de boleto');
    await vscode.getByRole('button', { name: 'Aprovar: Rodar no terminal: npm test -- limite-noite' }).click();
    await expect(page.getByText('Aprovado no VS Code.')).toBeVisible();
    await expect(vscode).not.toContainText('Quer Rodar no terminal');
  });

  test('o pedido do VS Code também está no sino, em "Para aprovar"', async ({ page }) => {
    await page.goto('/');
    await page.locator('[data-alerts-button]').click();
    const inbox = page.getByRole('dialog').filter({ hasText: 'Para aprovar' });
    await expect(inbox).toContainText('VS Code · Rodar no terminal: npm test -- limite-noite');
    await expect(inbox).toContainText('GitHub Copilot · #4521 Limite do PIX por horário');
  });

  test('comparar modelos: os dois leem o card e "Usar" troca o modelo do agente', async ({ page }) => {
    await page.goto('/#agentes');
    await page.getByRole('tab', { name: 'Equipe' }).click();
    await page.getByRole('button', { name: 'Comparar com outro modelo: Pré-validador' }).click();
    const modal = page.getByRole('dialog', { name: 'Comparar modelos · Pré-validador' });
    await expect(modal).toContainText('Só leitura');
    await modal.getByLabel('Comparar com').selectOption({ label: 'Claude Opus 5.5' });
    await modal.getByRole('button', { name: 'Comparar', exact: true }).click();
    await expect(modal.getByRole('region', { name: /^Comparar com/ })).toContainText(/nota \d/, { timeout: 20_000 });
    await expect(modal.getByRole('region', { name: /^Atual/ })).toContainText('US$');
    await modal.getByRole('button', { name: /^Usar .* neste agente$/ }).click();
    await expect(page.getByText(/Pré-validador agora usa/)).toBeVisible();
  });

  test('AGENTS.md: o Cérebro escreve, a pessoa edita e manda para aprovar', async ({ page }) => {
    await page.goto('/#cerebro');
    await page.getByRole('button', { name: 'Escrever AGENTS.md' }).click();
    const modal = page.getByRole('dialog', { name: /^AGENTS\.md proposto/ });
    const text = modal.getByLabel('AGENTS.md');
    await expect(text).toHaveValue(/portal/i, { timeout: 15_000 });
    await text.fill(`${await text.inputValue()}\nRegra do time: rodar os testes antes do PR.`);
    await modal.getByRole('button', { name: 'Mandar para aprovar' }).click();
    await expect(modal).toBeHidden();
    await page.locator('[data-alerts-button]').click();
    await expect(page.getByRole('dialog').filter({ hasText: 'Para aprovar' })).toContainText('PR com o AGENTS.md em');
  });

  test('Ajustes: o endereço do VS Code só aceita este computador', async ({ page }) => {
    await page.goto('/#ajustes');
    await showMoreOptions(page);
    const address = page.getByLabel('Endereço do host');
    await address.fill('ws://192.168.0.20:8123');
    await expect(page.getByText('Só endereço deste computador (127.0.0.1 ou localhost).')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Ligar' })).toBeDisabled();
    await address.fill('ws://127.0.0.1:8123/?tkn=abc');
    await expect(page.getByRole('button', { name: 'Ligar' })).toBeEnabled();
    await expect(page.locator('[data-vscode-host-state]')).toContainText('Ligado. 2 agentes abertos.');
  });

  test('no celular, o "Trabalhando agora" com o VS Code não rola para o lado', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/#agentes');
    await expect(page.locator('[data-vscode-agents]')).toBeVisible();
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(wide).toBeLessThanOrEqual(1);
  });
});
