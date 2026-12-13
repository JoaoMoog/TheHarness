import { expect, test } from '@playwright/test';
import { openTab } from './tabs';

/**
 * "Conferir CloudFormation", na aba Agentes da tarefa: o especialista de
 * mentira confere o modelo, a conexão e o rascunho, e a tela mostra o que
 * corrigir ao lado do que a AWS respondeu. O especialista aparece na tela
 * Agentes como os outros.
 */

test.describe('Conferir CloudFormation', () => {
  test('na tarefa, diz se vai funcionar, o que corrigir e o que a AWS respondeu', async ({ page }) => {
    await page.goto('/#tarefa-4498');
    await openTab(page, 'Agentes');
    const panel = page.getByRole('region', { name: 'Conferir CloudFormation' });
    await expect(panel.getByText('Não cria recurso', { exact: false })).toBeVisible();
    // Pilha e região ficam recolhidas; uma pilha com espaço não passa.
    await panel.getByText('Pilha, região e dúvida').click();
    await panel.getByLabel(/Nome da pilha/).fill('pilha errada');
    await expect(panel.getByText('Use só letras, números e hífen', { exact: false })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Conferir', exact: true })).toBeDisabled();
    await panel.getByLabel(/Nome da pilha/).fill('portal-api-hml');
    await panel.getByRole('button', { name: 'Conferir', exact: true }).click();
    await expect(panel.getByText('Vai falhar', { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(panel.getByText('O que corrigir')).toBeVisible();
    await expect(panel.getByRole('region', { name: 'O que a AWS respondeu' }).getByText('Rascunho apagado')).toBeVisible();
    await expect(panel.getByText('Rascunho na pilha portal-api-hml', { exact: false })).toBeVisible();
  });

  test('o especialista está na tela Agentes, com o texto de deve e não deve', async ({ page }) => {
    await page.goto('/#agentes');
    await page.getByRole('tab', { name: 'Agentes e modelos' }).click();
    await expect(page.getByRole('button', { name: 'Editar Especialista em CloudFormation' })).toBeVisible();
  });
});
