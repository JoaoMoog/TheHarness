import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { STATE_VERSION, emptyState } from '../../src/shared/engine/persisted';
import { closeApp, launchApp } from './app';
import type { Launched } from './app';

/**
 * The person's own data in the installed app: kept in a file on the computer,
 * there again the next time the app opens, and never silently lost.
 */

let launched: Launched | null = null;

test.afterEach(async () => {
  const closing = launched;
  launched = null;
  await closeApp(closing);
});

test('what is noted is still there after the app is closed and opened again', async () => {
  launched = await launchApp('ok');
  const { dataDir } = launched;
  let window = launched.window;

  // The person's own app: empty, and nothing made up.
  await expect(window.getByRole('heading', { level: 1, name: 'Visão geral' })).toBeVisible();
  await expect(window.getByText('Dados de exemplo')).toHaveCount(0);
  await expect(window.getByText('Nada precisando de você agora.')).toBeVisible();

  // A message pasted from Teams (who asked comes with it), turned into a task with one click, started, with a note of where the person stopped.
  const box = window.getByRole('main').getByRole('textbox', { name: 'Anotar pedido' });
  await box.focus();
  await box.evaluate((element) => {
    const data = new DataTransfer();
    data.setData('text/plain', '[14:10] Marina Duarte\nNo extrato em PDF, o total precisa vir em negrito.');
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(box).toHaveValue('No extrato em PDF, o total precisa vir em negrito.');
  await box.press('Enter');
  await window.getByRole('main').getByRole('link', { name: '1 pedido esperando virar tarefa' }).click();
  await window.getByRole('button', { name: 'Virar tarefa' }).last().click();
  await expect(window.getByRole('heading', { level: 2, name: 'Nenhum pedido esperando' })).toBeVisible();
  await window.evaluate(() => {
    location.hash = '#tarefas';
  });
  await window.getByRole('button', { name: 'Começar: No extrato em PDF, o total precisa vir em negrito' }).click();
  await window.getByRole('article').getByRole('link').click();
  // The task's own "Anotar onde parei" (the top bar has one too, named after the task).
  await window.getByRole('button', { name: 'Anotar onde parei', exact: true }).click();
  await window.getByLabel('Onde parei', { exact: true }).fill('Falta conferir no PDF de três páginas.');
  await window.getByLabel('Onde parei', { exact: true }).press('Enter');
  await expect(window.getByText('“Falta conferir no PDF de três páginas.”')).toBeVisible();

  // Closing the app leaves it all in the file.
  await launched.app.close();
  const file = JSON.parse(await readFile(join(dataDir, 'dados', 'state.json'), 'utf8')) as ReturnType<typeof emptyState>;
  expect(file.version).toBe(STATE_VERSION);
  expect(file.tasks).toHaveLength(1);
  expect(file.tasks[0]).toMatchObject({ stage: 'doing', requestedBy: 'Marina Duarte', stoppedAt: { note: 'Falta conferir no PDF de três páginas.' } });

  // And the next start finds it.
  launched = await launchApp('ok', { dataDir });
  window = launched.window;
  const doing = window.locator('section').filter({ has: window.getByRole('heading', { level: 2, name: 'Fazendo' }) });
  await expect(doing.getByRole('heading', { level: 3 })).toHaveText(['No extrato em PDF, o total precisa vir em negrito']);
  await expect(doing).toContainText('“Falta conferir no PDF de três páginas.”');
});

test('a data file that cannot be read is set aside, and the app opens from the copy before it and says so', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'harness-test-'));
  const dir = join(dataDir, 'dados');
  await mkdir(dir, { recursive: true });
  const before = { ...emptyState(), inbox: [{ id: 'in-1', text: 'Pedido de antes do problema.', source: 'other', receivedAt: new Date().toISOString() }] };
  await writeFile(join(dir, 'state.json.bak'), JSON.stringify(before));
  await writeFile(join(dir, 'state.json'), '{"version": 1, "inbox": [{"id": "in-2", "te');

  launched = await launchApp('ok', { dataDir });
  const { window } = launched;
  const notice = window.getByRole('alert');
  await expect(notice).toContainText('Não consegui ler seus dados e abri a cópia mais recente que estava boa.');
  await expect(window.getByRole('main').getByRole('link', { name: '1 pedido esperando virar tarefa' })).toBeVisible();

  // The file that could not be read is still there, untouched, under another name.
  const aside = (await readdir(dir)).filter((name) => name.startsWith('state.unreadable-'));
  expect(aside).toHaveLength(1);
  expect(await readFile(join(dir, aside[0]!), 'utf8')).toBe('{"version": 1, "inbox": [{"id": "in-2", "te');

  await notice.getByRole('button', { name: 'Entendi' }).click();
  await expect(window.getByRole('alert')).toHaveCount(0);
});
