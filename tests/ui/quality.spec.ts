import { expect, test } from '@playwright/test';
import { openTab, editSettings } from './tabs';

test.describe('qualidade antes da homologação', () => {
  test('a aba Qualidade mede a mudança, acha quem é afetado e escreve os testes dos critérios', async ({ page }) => {
    await page.goto('/#tarefa-4521');
    await openTab(page, 'Agentes e qualidade');

    const done = page.getByRole('region', { name: 'Pronto para homologação?' });
    await expect(done).toBeVisible();
    await expect(done).toContainText('A lista só avisa');

    const size = page.getByRole('region', { name: 'Tamanho da mudança e revisão' });
    await size.getByRole('button', { name: 'Conferir a mudança' }).click();
    await expect(size).toContainText(/linhas? em/, { timeout: 15_000 });
    await expect(size).toContainText('Revisão pelo risco');

    const impact = page.getByRole('region', { name: 'Quem pode ser afetado' });
    await expect(impact.getByRole('list', { name: 'Quem pode ser afetado' })).toBeVisible();
    await impact.getByRole('button', { name: 'Conferi a lista' }).click();
    await expect(impact).toContainText('Conferida');

    const acceptance = page.getByRole('region', { name: 'Critérios viram testes' });
    await acceptance.getByRole('button', { name: /Escrever (os|de novo)/ }).click();
    await expect(acceptance).toContainText(/\d+ cenários?/, { timeout: 15_000 });
    await acceptance.getByRole('button', { name: 'Criar os arquivos na branch' }).click();
    await expect(acceptance).toContainText(/arquivos? criados?|já existia/);
  });

  test('Ajustes: a lista do que é pronto muda por tipo de card e aparece na tarefa', async ({ page }) => {
    await page.goto('/#ajustes');
    const panel = await editSettings(page, 'done-lists-title');
    await panel.getByText('Bug', { exact: true }).click();
    await panel.getByRole('button', { name: 'Acrescentar item' }).click();
    const label = panel.getByRole('textbox').last();
    await label.fill('O suporte foi avisado');
    await label.press('Enter');
    await expect(panel.getByText('mudada por você')).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Tirar: O suporte foi avisado' })).toBeVisible();

    await panel.getByRole('button', { name: 'Voltar à lista de fábrica' }).click();
    await expect(panel.getByRole('button', { name: 'Tirar: O suporte foi avisado' })).toHaveCount(0);
  });
});
