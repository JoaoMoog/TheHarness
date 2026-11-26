import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { closeApp, keptState, launchApp } from './app';
import type { Launched } from './app';

/**
 * The second brain as a folder on the computer: one Markdown file per note,
 * that the person can open and change in an editor, and that the app takes
 * back in. The data file keeps how many times each note was used, never
 * what the notes say.
 */

let launched: Launched | null = null;

test.afterEach(async () => {
  const closing = launched;
  launched = null;
  await closeApp(closing);
});

const NOTE = 'Todo PDF do Portal é gerado no portal-api, na pasta Reports.';

test('the notes become Markdown files the person can change and remove, and the data file keeps none of their words', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'harness-test-'));
  await mkdir(join(dataDir, 'dados'), { recursive: true });
  const now = new Date().toISOString();
  // A data file from 0.8.x, with a note inside it, and the Copilot connected (a pretend AI answers).
  await writeFile(
    join(dataDir, 'dados', 'state.json'),
    JSON.stringify({
      version: 4,
      tasks: [],
      inbox: [],
      pending: [],
      systems: [{ id: 'portal', name: 'Portal de Pagamentos MM', repositoryIds: [], aiAllowed: true }],
      repositories: [],
      settings: {},
      variables: {},
      brain: [{ id: 'nt-1', text: NOTE, systemId: 'portal', repositoryIds: [], paths: ['src/Reports'], createdAt: now, updatedAt: now, uses: 2 }],
      azureProjects: [],
      connections: [{ id: 'copilot', connected: true, account: 'voce-empresa', method: 'github', detail: 'Plano Business', checkedAt: now }],
      aiUsage: { month: now.slice(0, 7), used: 0 },
    }),
  );
  launched = await launchApp('ok', { dataDir, env: { HARNESS_FAKE_AI: '1' } });
  const { window } = launched;
  const brainDir = join(dataDir, 'dados', 'cerebro');
  const notesDir = join(brainDir, 'notas');

  // The note moved to a file of its own, that a person can read.
  await expect.poll(async () => (await readdir(notesDir).catch(() => [] as string[])).length).toBe(1);
  const name = (await readdir(notesDir))[0]!;
  expect(name).toMatch(/^nt-1-todo-pdf-portal/);
  const written = await readFile(join(notesDir, name), 'utf8');
  expect(written).toContain('tipo: como-funciona\nsistema: portal\ncaminhos: [src/Reports]\nfonte: ensinada');
  expect(written).toContain(`---\n\n${NOTE}\n`);
  expect(await readFile(join(brainDir, 'LEIA-ME.md'), 'utf8')).toContain('### Portal de Pagamentos MM');
  // The data file keeps the counts, never the words; and there is a copy of the day.
  await expect.poll(async () => (await keptState(dataDir)).version).toBe(5);
  const kept = await readFile(join(dataDir, 'dados', 'state.json'), 'utf8');
  expect(kept).not.toContain('Todo PDF');
  expect((JSON.parse(kept) as { brainStats: unknown }).brainStats).toEqual({ 'nt-1': { uses: 2 } });
  expect((await readdir(join(dataDir, 'dados', 'backups'))).some((each) => /^cerebro-\d{4}-\d{2}-\d{2}\.jsonl$/.test(each))).toBe(true);

  // The Cérebro screen shows it; a change made in an editor shows up there.
  await window.evaluate(() => {
    location.hash = '#cerebro';
  });
  const screen = window.getByRole('main');
  await expect(screen.getByText(NOTE)).toBeVisible();
  // In the installed app the folder opens on the screen (not under test).
  await screen.getByRole('button', { name: 'Abrir pasta do Cérebro' }).click();
  await writeFile(join(notesDir, name), written.replace('na pasta Reports.', 'na pasta Reports/Extrato.'));
  await expect(screen.getByText('Todo PDF do Portal é gerado no portal-api, na pasta Reports/Extrato.')).toBeVisible({ timeout: 10_000 });

  // Taught in the app: a file of its own.
  await screen.getByRole('button', { name: 'Ensinar algo novo' }).click();
  const dialog = window.getByRole('dialog');
  await dialog.getByLabel('O que a IA precisa saber').fill('A homologação do Portal cai às 22h.');
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect.poll(async () => (await readdir(notesDir)).length).toBe(2);

  // Removing the file removes the note; the journal says it happened, and no longer what the note said.
  await rm(join(notesDir, name));
  await expect(screen.getByText(/Todo PDF do Portal/)).toHaveCount(0, { timeout: 10_000 });
  await expect(screen.getByText('A homologação do Portal cai às 22h.')).toBeVisible();
  await expect
    .poll(async () => {
      const months = await readdir(join(brainDir, 'diario'));
      return (await Promise.all(months.map((month) => readFile(join(brainDir, 'diario', month), 'utf8')))).join('');
    })
    .toContain('Você apagou o arquivo da nota.');
  const journal = (await Promise.all((await readdir(join(brainDir, 'diario'))).map((month) => readFile(join(brainDir, 'diario', month), 'utf8')))).join('');
  expect(journal).toContain('Você ensinou.');
  expect(journal).not.toContain('Reports/Extrato');
});
