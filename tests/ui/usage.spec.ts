import { expect, test } from '@playwright/test';

/** Quanto o Maestro consulta: os pedidos por serviço, o nível de cada um e a chave da bateria. */

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-12T15:00:00Z') });
  await page.clock.resume();
});

test('Conexões mostra quanto o app consulta cada serviço, com o Azure DevOps perto do limite primeiro', async ({ page }) => {
  await page.goto('/#conexoes');
  const panel = page.getByRole('region', { name: /Quanto o Maestro consulta/ });
  await expect(panel).toBeVisible();
  const table = panel.getByRole('table');
  await expect(table.getByRole('rowheader').first()).toHaveText('Azure DevOps');
  await expect(table.getByRole('row', { name: /Azure DevOps/ }).getByText('Perto do limite')).toBeVisible();
  await expect(table.getByRole('row', { name: /Azure DevOps/ }).getByText('84% do limite usado')).toBeVisible();
  await expect(table.getByRole('row', { name: /Microsoft 365/ }).getByText(/mandou esperar nas últimas 24 horas/)).toBeVisible();
  await expect(table.getByRole('img').first()).toHaveAttribute('aria-label', /Últimas 24 horas/);

  const battery = panel.getByRole('switch', { name: 'Conferir menos vezes na bateria' });
  await expect(battery).toBeChecked();
  await battery.click();
  await expect(battery).not.toBeChecked();
});

test('em tela estreita, cada serviço vira um cartão', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/#conexoes');
  const panel = page.getByRole('region', { name: /Quanto o Maestro consulta/ });
  await expect(panel.getByRole('table')).toBeHidden();
  await expect(panel.getByRole('listitem').filter({ hasText: 'Azure DevOps' })).toBeVisible();
});
