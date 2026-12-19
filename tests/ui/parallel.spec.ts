import { expect, test } from '@playwright/test';
import { openTab, deskPart } from './tabs';

/**
 * Em paralelo: vários agentes ao mesmo tempo, ambiente de teste por PR,
 * fatiar o card grande, o plano da semana e o primeiro dia de quem chega.
 */

test.describe('vários agentes ao mesmo tempo', () => {
  test('a aba Agora mostra as vagas e o limite se escolhe ali mesmo', async ({ page }) => {
    await page.goto('/#agentes');
    await openTab(page, 'Agora');
    const panel = page.getByRole('region', { name: 'Agentes ao mesmo tempo' });
    await expect(panel).toContainText('0 de 3 vagas em uso');
    // 0.128.0: o selo das vagas abre o modal com a explicação e o limite.
    await page.locator('[data-agent-limit]').click();
    const limit = page.locator('[data-modal-row-body="agent-limit"]');
    await expect(limit).toContainText('cada um trabalha na sua cópia do repositório', { ignoreCase: true });
    await limit.getByLabel('Quantos ao mesmo tempo').selectOption('5');
    await expect(page.getByText('Agora até 5 agentes trabalham ao mesmo tempo.')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toContainText('0 de 5 vagas em uso');
  });
});

test.describe('fatiar o card grande', () => {
  test('propõe as partes, deixa rever e cria os cards no Azure', async ({ page }) => {
    await page.goto('/#tarefa-3260');
    const panel = page.getByTestId('slicing-panel');
    await expect(panel).toContainText('Fatiar o card grande');
    await panel.getByRole('button', { name: 'Propor as partes' }).click();
    await expect(panel).toContainText('3 partes propostas');
    await panel.getByRole('button', { name: 'Rever e criar os cards' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Parte 1');
    await dialog.getByRole('button', { name: 'Criar 3 cards no Azure' }).click();
    await expect(panel).toContainText('3 cards criados no Azure, filhos deste.');
  });
});

test.describe('plano da semana', () => {
  test('monta quem faz o quê com os cards do time', async ({ page }) => {
    await page.goto('/#planejar');
    await page.getByRole('button', { name: 'Montar o plano' }).first().click();
    const cards = page.getByRole('region', { name: 'Plano da semana' });
    await expect(cards).toContainText('Leva 1');
    await expect(cards).toContainText('#5141');
    await expect(page.getByRole('region', { name: 'Quem fica com quanto' })).toBeVisible();
  });
});

test.describe('primeiro dia', () => {
  test('monta o guia do sistema com uma primeira tarefa', async ({ page }) => {
    await page.goto('/#primeiro-dia');
    await page.getByLabel('Quem chega').fill('Ana');
    await page.getByRole('button', { name: 'Montar o guia' }).first().click();
    await expect(page.getByRole('region', { name: 'Primeira tarefa' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Boas-vindas, Ana' })).toBeVisible();
  });
});

test.describe('ambiente de teste por PR', () => {
  test('mostra o custo do mês, liga um ambiente e desliga', async ({ page }) => {
    await page.goto('/#ambientes');
    await deskPart(page, 'prEnvironments');
    const panel = page.getByTestId('pr-environments');
    await expect(panel.getByTestId('pr-env-month')).toContainText('de US$ 50,00');
    await expect(panel).toContainText('Extrato em PDF');
    await expect(panel).toContainText('Desligou sozinho: ninguém usando');
    const start = panel.getByRole('button', { name: /^Ligar ambiente: / }).first();
    await start.click();
    await expect(page.getByText(/^Ligando o ambiente /)).toBeVisible();
    const live = panel.getByRole('region', { name: /^Ligados agora/ });
    await expect(live.getByText('Ligado', { exact: true })).toHaveCount(2, { timeout: 10_000 });
    await live.getByRole('button', { name: 'Desligar' }).first().click();
    await expect(page.getByText(/^Desligando o ambiente /)).toBeVisible();
  });

  test('configura a pipeline, o custo por hora e o teto, com o modelo de YAML', async ({ page }) => {
    await page.goto('/#ambientes');
    await deskPart(page, 'prEnvironments');
    await page.getByTestId('pr-environments').getByRole('button', { name: 'Configurar' }).click();
    const dialog = page.getByRole('dialog', { name: 'Ambiente de teste por PR' });
    await expect(dialog.getByLabel('Ambiente por PR no portal-web')).toBeChecked();
    await dialog.getByText('Modelo da pipeline (YAML)').click();
    await expect(dialog).toContainText('values: [create, destroy]');
    await dialog.getByLabel('Teto do mês (US$)').fill('80');
    await dialog.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByTestId('pr-env-month')).toContainText('de US$ 80,00');
  });
});
