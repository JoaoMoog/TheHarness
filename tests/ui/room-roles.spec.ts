import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

/** Sala por papel e o kit para o time. */

test('escolher o papel de QA em "O que eu vejo" monta a Sala do QA, sem custos e com a saúde', async ({ page }) => {
  await page.goto('/#ajustes-funcoes');
  const panel = page.getByRole('group', { name: 'Sala pronta por papel' });
  await panel.getByRole('radio', { name: 'QA' }).check();
  await expect(page.getByText('Sala do QA').first()).toBeVisible();

  await page.goto('/#sala');
  await expect(page.getByRole('region', { name: /Saúde por/ }).first()).toBeVisible();
  await expect(page.getByRole('region', { name: /Custo da AWS/ })).toHaveCount(0);

  // Mexer num bloco deixa a Sala "ajustada", sem perder o papel.
  await page.getByRole('button', { name: 'O que eu vejo' }).click();
  const dialog = page.getByRole('dialog', { name: 'O que eu vejo' });
  await expect(dialog.getByRole('radio', { name: 'QA' })).toBeChecked();
  await dialog.getByRole('switch', { name: 'Saúde por repositório' }).click();
  await expect(dialog.getByText('Sala do QA, ajustada por você')).toBeVisible();
});

test('o kit para o time baixa um arquivo com a Sala do papel escolhido e sem segredos', async ({ page }) => {
  await page.goto('/#ajustes');
  const panel = page.getByRole('region', { name: 'Kit para o time' });
  await panel.getByText('Líder', { exact: true }).click();
  await expect(panel.getByRole('radio', { name: 'Líder' })).toBeChecked();
  await expect(panel.getByText(/O time agora, projetos/)).toBeVisible();
  const download = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Baixar o kit' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^maestro-kit-lider-\d{4}-\d{2}-\d{2}\.json$/);
  const bundle = JSON.parse(await readFile((await file.path())!, 'utf8')) as { parts: { room: { role: string; mode: string; hidden: string[] } } };
  expect(bundle.parts.room).toMatchObject({ role: 'lead', mode: 'custom' });
  // O líder vê todos os blocos que sobraram na 0.64.0; as tarefas nunca somem.
  expect(bundle.parts.room.hidden).not.toContain('tasks');
});
