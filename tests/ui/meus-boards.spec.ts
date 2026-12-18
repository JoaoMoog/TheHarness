import { expect, test } from '@playwright/test';

/**
 * Meus boards (18/12): no cabeçalho, a pessoa marca em quais boards do projeto
 * dos cards trabalha, e o app inteiro passa a mostrar só o que é deles.
 */

test('no cabeçalho, escolher um board separa as tarefas, e "Todos" volta', async ({ page }) => {
  await page.goto('/#tarefas');
  const button = page.getByTestId('my-boards');
  await expect(button).toContainText('Todos os boards');
  await expect(page.getByText('Aprovação em lote', { exact: false }).first()).toBeVisible();

  await button.click();
  const panel = page.getByTestId('my-boards-panel');
  await expect(panel).toContainText('Em quais boards você trabalha?');
  await expect(panel.locator('[data-board]')).toHaveCount(2);
  // O board sem sistema aparece para ligar em Conexões.
  await expect(panel).toContainText('1 board do projeto sem sistema');

  // Só Pagamentos: as tarefas do Approver saem.
  await panel.locator('[data-board="Approver"]').getByRole('checkbox').click();
  await expect(page.getByRole('status').filter({ hasText: 'Mostrando 1 board.' })).toBeVisible();
  await expect(button).toHaveAttribute('data-chosen', '1');
  await expect(panel.getByTestId('my-boards-hidden')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(button).toContainText('Pagamentos');
  await expect(page.getByText('Aprovação em lote', { exact: false })).toHaveCount(0);

  // O filtro de sistema só oferece os sistemas dos boards escolhidos.
  await expect(page.locator('#system-filter option', { hasText: 'Approver' })).toHaveCount(0);

  // Conexões continua vendo todos os sistemas.
  await page.goto('/#conexoes');
  await expect(page.getByRole('region', { name: 'Approver', exact: true })).toBeVisible();

  // A escolha segue em outra tela, e "Todos" volta a mostrar tudo.
  await expect(page.getByTestId('my-boards')).toHaveAttribute('data-chosen', '1');
  await page.getByTestId('my-boards').click();
  await page.getByTestId('my-boards-all').click();
  await expect(page.getByTestId('my-boards')).toContainText('Todos os boards');
});

test('no celular, o botão é só o ícone com o número, e diz o board na dica', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#sala');
  const button = page.getByTestId('my-boards');
  await expect(button).toBeVisible();
  await button.click();
  await page.getByTestId('my-boards-panel').locator('[data-board="Pagamentos"]').getByRole('checkbox').click();
  await page.keyboard.press('Escape');
  await expect(button).toHaveAttribute('data-chosen', '1');
  await expect(button).toHaveAccessibleName('Meus boards: Approver');
});
