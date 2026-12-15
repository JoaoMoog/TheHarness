import { expect, test } from '@playwright/test';

/**
 * A tela de Pipelines como um quadro: uma pipeline por linha, agrupadas por
 * projeto, com a etapa em que cada uma parou, sem clicar. O detalhe abre num
 * modal.
 */

test('cada pipeline numa linha, por projeto, dizendo onde parou', async ({ page }) => {
  await page.goto('/#pipelines');
  const projects = page.getByRole('heading', { level: 2 });
  await expect(projects.first()).toHaveText('Transferências');

  const payments = page.getByRole('region', { name: 'Pagamentos MM' });
  await expect(payments.getByRole('button', { name: /^portal-rotina-noturna.*Parada em “Aprovação”.*Esperando aprovação/ })).toBeVisible();
  await expect(payments.getByRole('button', { name: /^portal-notificacoes-lambda.*Parou em “H validado”.*Falhou/ })).toBeVisible();
  // As que nunca rodaram ficam juntas no fim do projeto.
  await payments.getByText('Nunca rodaram (1)').click();
  await expect(payments.getByRole('button', { name: 'portal-relatorios', exact: true })).toBeVisible();
});

test('a busca e o filtro deixam só o que pede atenção', async ({ page }) => {
  await page.goto('/#pipelines');
  await page.getByRole('group', { name: 'Mostrar' }).getByRole('button', { name: /^Falharam/ }).click();
  const lines = page.getByRole('main').getByRole('button', { name: /Falhou/ });
  await expect(lines).toHaveCount(3);
  await expect(page.getByRole('button', { name: /Terminou bem/ })).toHaveCount(0);

  await page.getByRole('group', { name: 'Mostrar' }).getByRole('button', { name: /^Todas/ }).click();
  await page.getByPlaceholder('Procurar pipeline ou branch').fill('feature/aviso');
  await expect(page.getByRole('button', { name: /^portal-notificacoes-lambda/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^transfer-motor-api/ })).toHaveCount(0);
});

test('o detalhe abre num modal com a última execução etapa por etapa', async ({ page }) => {
  await page.goto('/#pipelines');
  await page.getByRole('button', { name: /^portal-rotina-noturna/ }).click();
  const dialog = page.getByRole('dialog', { name: 'portal-rotina-noturna' });
  await expect(dialog.getByText('Última execução')).toBeVisible();
  await expect(dialog.getByText('Aprovação: esperando aprovação')).toBeAttached();
  await expect(dialog.getByRole('link', { name: 'Abrir no Azure DevOps' }).first()).toHaveAttribute('href', /buildId=30100/);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/#pipelines$/);
});
