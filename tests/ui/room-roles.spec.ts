import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

/** Sala por perfil (Analista ou Líder) e o kit para o time. */

test('só há os perfis Analista e Líder; escolher Líder monta o Dashboard do líder, com o time', async ({ page }) => {
  await page.goto('/#ajustes-funcoes');
  const panel = page.getByRole('group', { name: 'Dashboard pronto por perfil' });
  await expect(panel.getByRole('radio')).toHaveCount(2);
  await expect(panel.getByRole('radio', { name: 'Analista' })).toBeVisible();
  await panel.getByRole('radio', { name: 'Líder' }).check();
  await expect(page.getByText('Dashboard do líder').first()).toBeVisible();

  // Mexer num bloco deixa a Sala "ajustada", sem perder o perfil.
  await page.goto('/#sala');
  await page.getByRole('button', { name: 'O que eu vejo' }).click();
  const dialog = page.getByRole('dialog', { name: 'O que eu vejo' });
  await expect(dialog.getByRole('radio', { name: 'Líder' })).toBeChecked();
  await dialog.getByRole('switch', { name: 'O time agora' }).click();
  await expect(dialog.getByText('Dashboard do líder, ajustada por você')).toBeVisible();
});

test('o kit para o time baixa um arquivo com o Dashboard do papel escolhido e sem segredos', async ({ page }) => {
  await page.goto('/#ajustes');
  const panel = page.getByRole('region', { name: 'Kit para o time' });
  await panel.getByText('Líder', { exact: true }).click();
  await expect(panel.getByRole('radio', { name: 'Líder' })).toBeChecked();
  await expect(panel.getByText(/Quem do time está em cada Feature/)).toBeVisible();
  const download = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Baixar o kit' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^maestro-kit-lider-\d{4}-\d{2}-\d{2}\.json$/);
  const bundle = JSON.parse(await readFile((await file.path())!, 'utf8')) as { parts: { room: { role: string; mode: string; hidden: string[] } } };
  expect(bundle.parts.room).toMatchObject({ role: 'lead', mode: 'custom' });
  // O líder vê todos os blocos que sobraram na 0.64.0; as tarefas nunca somem.
  expect(bundle.parts.room.hidden).not.toContain('tasks');
});
