import { expect, test } from '@playwright/test';

/**
 * O filtro do alto é por sistema (19/12): marcar um sistema mostra só o que é
 * dele no app inteiro (cards do board dele, código, pipelines, Subidas, Datadog).
 */

test('no alto, "Só este" mostra só aquele sistema, e "Todos" volta', async ({ page }) => {
  await page.goto('/#tarefas');
  const button = page.getByTestId('systems-filter');
  await expect(button).toContainText('Todos os sistemas');
  await expect(page.getByText('Aprovação em lote', { exact: false }).filter({ visible: true }).first()).toBeVisible();

  await button.click();
  const panel = page.getByTestId('systems-filter-panel');
  await expect(panel).toContainText('Em quais sistemas você trabalha?');
  await expect(panel.locator('[data-system]')).toHaveCount(2);
  // Cada sistema diz o board dele.
  await expect(panel.locator('[data-system="Approver"]')).toContainText('Approver');
  await expect(panel.locator('[data-system="Portal de Pagamentos MM"]')).toContainText('Pagamentos');

  await panel.locator('[data-system="Portal de Pagamentos MM"]').getByTestId('systems-filter-only').click();
  await expect(page.getByRole('status').filter({ hasText: 'Mostrando Portal de Pagamentos MM.' })).toBeVisible();
  await expect(button).toHaveAttribute('data-chosen', '1');
  await expect(button).toContainText('Portal de Pagamentos MM');
  await expect(page.getByText('Aprovação em lote', { exact: false })).toHaveCount(0);

  // Conexões continua vendo todos os sistemas.
  await page.goto('/#conexoes');
  await expect(page.locator('[data-modal-row="system-approver"], [data-modal-row^="system-"]').filter({ hasText: 'Approver' }).first()).toBeVisible();

  await page.getByTestId('systems-filter').click();
  await expect(page.getByTestId('systems-filter-hidden')).toBeVisible();
  await page.getByTestId('systems-filter-all').click();
  await expect(page.getByTestId('systems-filter')).toContainText('Todos os sistemas');
});

test('marcar e desmarcar pela caixa; no celular o botão é só o ícone com o número', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#sala');
  const button = page.getByTestId('systems-filter');
  await button.click();
  await page.getByTestId('systems-filter-panel').locator('[data-system="Portal de Pagamentos MM"]').getByRole('checkbox').click();
  await page.keyboard.press('Escape');
  await expect(button).toHaveAttribute('data-chosen', '1');
  await expect(button).toHaveAccessibleName('Sistemas: Approver');
});
