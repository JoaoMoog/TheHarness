import { expect, test } from '@playwright/test';
import { openConnection, openSystem } from './tabs';
import type { Page } from '@playwright/test';

/**
 * O projeto do Azure que só guarda os cards dos outros: escolhido em Sistemas
 * (ou ao conectar), ele não vira sistema e os cards de todos moram nele.
 */

const card = (page: Page, name: string) => openConnection(page, name);
const system = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const panel = (page: Page) => page.getByRole('region', { name: 'Algum projeto só guarda os cards dos outros?' });

test('em Sistemas, o projeto dos cards vale para todos e fica fora do código', async ({ page }) => {
  await page.goto('/#conexoes');
  const cards = panel(page);
  await expect(cards.getByLabel('Projeto que guarda os cards')).toHaveValue('Gestão de Demandas');
  await expect(cards).toContainText('Os cards de todos os sistemas ficam em Gestão de Demandas.');

  await openSystem(page, 'Portal de Pagamentos MM');
  const portal = system(page, 'Portal de Pagamentos MM');
  await expect(portal).toContainText('Cards: Gestão de Demandas › Pagamentos');
  await portal.getByRole('button', { name: 'Mudar onde fica cada coisa' }).click();
  // Vem do projeto escolhido acima; o time é de cada sistema.
  await expect(portal).toContainText('O mesmo de todos os sistemas, escolhido acima em "Projeto que guarda os cards".');
  await expect(portal.getByLabel('Time (quadro)')).toHaveValue('Pagamentos');
  // Todos os projetos da organização aparecem para os cards, mesmo os sem time seu nem código.
  await expect(portal.locator('#cards-project-portal option', { hasText: 'Arquitetura de Referência' })).toHaveCount(1);
  // E ele não aparece como lugar do código nem das pipelines.
  await expect(portal.locator('#code-project-portal option', { hasText: 'Gestão de Demandas' })).toHaveCount(0);

  // Com o modal fechado, o resto da tela volta a valer (o modal esconde o fundo dos leitores de tela).
  await page.keyboard.press('Escape');
  await expect(cards.locator('option', { hasText: 'Arquitetura de Referência' })).toHaveCount(1);
  await expect(cards.locator('option', { hasText: 'Pagamentos MM' })).toHaveCount(1);

  // Sem projeto de cards: cada sistema volta a guardar os seus.
  await cards.getByLabel('Projeto que guarda os cards').selectOption('');
  await cards.getByRole('button', { name: 'Usar este projeto' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Cada projeto volta a guardar os próprios cards.' })).toBeVisible();
  await openSystem(page, 'Portal de Pagamentos MM');
  await expect(system(page, 'Portal de Pagamentos MM')).toContainText('Cards: Pagamentos MM › Pagamentos MM');

  // Um projeto sem time conhecido fica com o time padrão dele.
  const again = system(page, 'Portal de Pagamentos MM');
  await again.getByRole('button', { name: 'Mudar onde fica cada coisa' }).click();
  await again.locator('#cards-project-portal').selectOption('Arquitetura de Referência');
  await expect(again.locator('#cards-board-portal')).toHaveValue('');
  await expect(again.locator('#cards-board-portal option')).toHaveText(['Time padrão do projeto']);
  await again.getByRole('button', { name: 'Salvar' }).first().click();
  await expect(system(page, 'Portal de Pagamentos MM')).toContainText('Cards: Arquitetura de Referência');
  await page.keyboard.press('Escape');

  // E de volta.
  await panel(page).getByLabel('Projeto que guarda os cards').selectOption('Gestão de Demandas');
  await panel(page).getByRole('button', { name: 'Usar este projeto' }).click();
  await openSystem(page, 'Portal de Pagamentos MM');
  await expect(system(page, 'Portal de Pagamentos MM')).toContainText('Cards: Gestão de Demandas › Pagamentos');
  await page.keyboard.press('Escape');
  await openSystem(page, 'Approver');
  await expect(system(page, 'Approver')).toContainText('Cards: Gestão de Demandas › Approver');
});

test('ao conectar, o projeto dos cards fica marcado como "só guarda os cards" e não vira sistema', async ({ page }) => {
  await page.goto('/#conexoes');
  const azure = await card(page, 'Azure DevOps');
  await azure.getByRole('button', { name: 'Desconectar' }).click();
  await azure.getByRole('button', { name: 'Conectar' }).click();

  const question = azure.getByLabel('Algum projeto só guarda os cards dos outros?');
  await expect(question).toHaveValue('Gestão de Demandas');
  const projects = azure.getByRole('group', { name: 'Em quais projetos você trabalha? Cada um vira um sistema.' });
  await expect(projects).toContainText('só guarda os cards');
  await expect(projects.getByRole('checkbox')).toHaveCount(5);

  await azure.getByRole('button', { name: 'Continuar' }).click();
  await expect(azure.getByText('Conectado', { exact: true })).toBeVisible();
  await expect(system(page, 'Gestão de Demandas')).toHaveCount(0);
});
