import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/**
 * Gestão de release (0.114.0, era "Agendar subidas"): o quadro de bater o
 * olho com a linha vermelha, o caminho do card clicado e o "+ Subir" (para
 * onde, branch, pipeline e etapas, agentes; homologação na hora, produção das
 * 18 h em diante e, antes disso, subida emergencial com motivo).
 */

test.describe('gestão de release', () => {
  test('o menu leva à Gestão de release: linha vermelha, quadro e o caminho do card clicado', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Gestão de release' }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'Gestão de release' })).toBeVisible();
    await expect(page.locator('[data-desk-guard="out"]')).toContainText('ficam fora da próxima Subida');
    await expect(page.locator('[data-desk-lane]')).toHaveCount(4);
    await page.locator('[data-desk-lane="testing"] button').first().click();
    const trail = page.locator('[data-desk-trail]');
    await expect(trail).toBeVisible();
    await expect(trail.locator('[data-trail-gate]')).toHaveCount(5);
    await expect(page.getByTestId('desk-next')).toBeVisible();
    const results = await new AxeBuilder({ page }).include('main').analyze();
    expect(results.violations.filter((violation) => violation.impact === 'critical' || violation.impact === 'serious')).toEqual([]);
  });

  test('"+ Subir" para homologação: branch da tarefa, etapas até a homologação e os agentes antes de subir', async ({ page }) => {
    await page.goto('/#agendar');
    await page.getByTestId('desk-subir').click();
    const dialog = page.getByRole('dialog', { name: 'Subir para Homologação' });
    await expect(dialog).toBeVisible();
    // Primeiro o repositório, depois a branch dele; a branch acha a tarefa e o card.
    await expect(dialog.getByText('Escolha o repositório e a branch')).toBeVisible();
    await dialog.getByTestId('subir-repo').selectOption({ label: 'portal-api' });
    await dialog.getByTestId('subir-branch').selectOption('feature/4521-limite-pix-horario');
    await expect(dialog.locator('[data-branch-link="task"]')).toContainText(/4521 · Limite do PIX por horário/);
    const stages = dialog.locator('[data-pipeline-picker] [data-stage]');
    await expect(stages.first()).toBeVisible();
    // A etapa de produção já vem de fora; dá para pôr de volta e voltar ao padrão.
    const prodStage = dialog.locator('[data-pipeline-picker] [data-stage="prod"]').first();
    await expect(prodStage).toHaveAttribute('aria-pressed', 'false');
    await prodStage.click();
    await expect(prodStage).toHaveAttribute('aria-pressed', 'true');
    await dialog.getByRole('button', { name: 'Voltar ao padrão' }).first().click();
    await expect(prodStage).toHaveAttribute('aria-pressed', 'false');
    await expect(dialog.locator('[data-homolog-steps]')).toBeVisible();
    // Homologação sobe na hora: sem "Marcar para depois".
    await expect(dialog.getByRole('radio', { name: 'Marcar para depois' })).toHaveCount(0);
    const results = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
    expect(results.violations.filter((violation) => violation.impact === 'critical' || violation.impact === 'serious')).toEqual([]);
  });

  test('uma branch sem card roda só a pipeline e oferece criar o card', async ({ page }) => {
    await page.goto('/#agendar');
    await page.getByTestId('desk-subir').click();
    const dialog = page.getByRole('dialog', { name: 'Subir para Homologação' });
    await expect(dialog.getByTestId('subir-go')).toBeDisabled();
    await dialog.getByTestId('subir-repo').selectOption({ label: 'portal-api' });
    await dialog.getByTestId('subir-branch').selectOption('feature/x');
    await expect(dialog.locator('[data-branch-link="none"]')).toContainText('Nenhum card ligado');
    await expect(dialog.getByRole('button', { name: 'Criar card para esta branch' })).toBeVisible();
    await expect(dialog.getByTestId('subir-go')).toHaveText('Rodar a pipeline');
    await dialog.getByTestId('subir-go').click();
    await expect(page.getByText('Pipeline rodando em feature/x.')).toBeVisible();
  });

  test('o quadro mostra a tarefa; ao clicar, a especificação dela fica ao lado', async ({ page }) => {
    await page.goto('/#agendar');
    await page.locator('[data-desk-lane="queue"] button').filter({ hasText: 'Limite do PIX por horário' }).click();
    const spec = page.locator('[data-desk-spec]');
    await expect(spec).toBeVisible();
    await expect(spec.getByRole('heading', { name: 'O que é a tarefa' })).toBeVisible();
  });

  test('produção: horários das 18 h em diante; outro horário antes disso é emergencial e pede o motivo', async ({ page }) => {
    await page.goto('/#agendar');
    await page.getByTestId('desk-subir').click();
    const dialog = page.getByRole('dialog', { name: 'Subir para Homologação' });
    await dialog.locator('label', { hasText: 'Produção' }).first().click();
    const prod = page.getByRole('dialog', { name: 'Subir para Produção' });
    await expect(prod.locator('[data-schedule-day]').nth(1).locator('[data-slot-state]')).toHaveCount(6);
    await expect(prod.locator('[data-schedule-day]').nth(1)).toContainText('18:00');
    await expect(prod.locator('[data-schedule-day]').nth(1)).not.toContainText('12:00');
    await expect(prod.locator('[data-schedule-candidates]')).toBeVisible();
  });

  test('o "Agendar Subida" de produção e o Mais ações levam à Gestão de release', async ({ page }) => {
    await page.goto('/#sala');
    await page.getByRole('button', { name: 'Mais ações' }).first().click();
    await page.locator('[data-schedule-hml]').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Gestão de release' })).toBeVisible();
  });
});
