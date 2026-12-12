import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { closeApp, keptState, launchApp } from './app';
import type { Launched } from './app';

/**
 * O Cérebro como uma pasta no computador: um arquivo Markdown por nota, que a
 * pessoa pode abrir e mudar num editor e que o app lê de volta. O arquivo de
 * dados guarda quantas vezes cada nota foi usada, nunca o que as notas dizem.
 */

let launched: Launched | null = null;

test.afterEach(async () => {
  const closing = launched;
  launched = null;
  await closeApp(closing);
});

const NOTE = 'Todo PDF do Portal é gerado no portal-api, na pasta Reports.';

test('as notas viram arquivos Markdown que a pessoa pode mudar e apagar, e o arquivo de dados não guarda nenhuma palavra delas', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'harness-test-'));
  await mkdir(join(dataDir, 'dados'), { recursive: true });
  const now = new Date().toISOString();
  // Um arquivo de dados da 0.8.x, com uma nota dentro, e o Copilot conectado (responde uma IA de mentira).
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
  launched = await launchApp({ dataDir, env: { HARNESS_FAKE_AI: '1' } });
  const { window } = launched;
  const brainDir = join(dataDir, 'dados', 'cerebro');
  const notesDir = join(brainDir, 'notas');

  // A nota foi para um arquivo só dela, que uma pessoa consegue ler.
  await expect.poll(async () => (await readdir(notesDir).catch(() => [] as string[])).length).toBe(1);
  const name = (await readdir(notesDir))[0]!;
  expect(name).toMatch(/^nt-1-todo-pdf-portal/);
  const written = await readFile(join(notesDir, name), 'utf8');
  expect(written).toContain('tipo: como-funciona\nsistema: portal\ncaminhos: [src/Reports]\nfonte: ensinada');
  expect(written).toContain(`---\n\n${NOTE}\n`);
  expect(await readFile(join(brainDir, 'LEIA-ME.md'), 'utf8')).toContain('### Portal de Pagamentos MM');
  // O arquivo de dados guarda as contagens, nunca as palavras; e há uma cópia do dia.
  await expect.poll(async () => (await keptState(dataDir)).version).toBe(5);
  const kept = await readFile(join(dataDir, 'dados', 'state.json'), 'utf8');
  expect(kept).not.toContain('Todo PDF');
  expect((JSON.parse(kept) as { brainStats: unknown }).brainStats).toEqual({ 'nt-1': { uses: 2 } });
  expect((await readdir(join(dataDir, 'dados', 'backups'))).some((each) => /^cerebro-\d{4}-\d{2}-\d{2}\.jsonl$/.test(each))).toBe(true);

  // A tela Cérebro mostra a nota; uma mudança feita num editor aparece lá.
  await window.evaluate(() => {
    location.hash = '#cerebro';
  });
  const screen = window.getByRole('main');
  await screen.locator('label', { has: screen.getByRole('radio', { name: 'Lista' }) }).click();
  await expect(screen.getByText(NOTE)).toBeVisible();
  // No app instalado a pasta abre na tela (isso não é testado aqui).
  await screen.getByRole('button', { name: 'Abrir pasta do Cérebro' }).click();
  await writeFile(join(notesDir, name), written.replace('na pasta Reports.', 'na pasta Reports/Extrato.'));
  await expect(screen.getByText('Todo PDF do Portal é gerado no portal-api, na pasta Reports/Extrato.')).toBeVisible({ timeout: 10_000 });

  // Ensinada no app: um arquivo só dela.
  await screen.getByRole('button', { name: 'Ensinar algo novo' }).click();
  const dialog = window.getByRole('dialog');
  await dialog.getByLabel('O que a IA precisa saber').fill('A homologação do Portal cai às 22h.');
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect.poll(async () => (await readdir(notesDir)).length).toBe(2);

  // Apagar o arquivo apaga a nota; o diário diz que isso aconteceu, e não diz mais o que a nota dizia.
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

test('a IA local cuida das notas enquanto o computador descansa: cada mudança é avisada, com o motivo, e pode ser desfeita', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'harness-test-'));
  await mkdir(join(dataDir, 'dados'), { recursive: true });
  const now = new Date().toISOString();
  const note = (id: string, text: string) => ({ id, text, systemId: 'portal', repositoryIds: [], paths: [], createdAt: now, updatedAt: now, uses: 0 });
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
      brain: [
        note('nt-1', 'A homologação do Portal cai às 22h para o backup.'),
        note('nt-2', 'A homologação do Portal fica fora do ar às 22h, para o backup do banco.'),
        note('nt-3', 'Os PDFs do extrato saem do portal-api.'),
        note('nt-4', 'Os PDFs do extrato agora saem do portal-web.'),
      ],
      azureProjects: [],
      connections: [{ id: 'copilot', connected: true, account: 'voce-empresa', method: 'github', detail: 'Plano Business', checkedAt: now }],
      aiUsage: { month: now.slice(0, 7), used: 0 },
    }),
  );
  // Uma IA local de mentira, com os dois modelos, e uma rodada assim que o app abre (sem esperar o computador descansar).
  launched = await launchApp({ dataDir, env: { HARNESS_FAKE_AI: '1', HARNESS_FAKE_LOCAL_AI: '1', HARNESS_LOCAL_AI_NOW: '1' } });
  const { window } = launched;
  await window.evaluate(() => {
    location.hash = '#cerebro';
  });
  const screen = window.getByRole('main');
  await screen.locator('label', { has: screen.getByRole('radio', { name: 'Lista' }) }).click();
  const learned = screen.getByRole('region', { name: 'Aprendi esta semana' });

  // Duas notas diziam o mesmo: uma cedeu o lugar, e quem diz isso é a IA local, com o motivo.
  const same = learned.getByRole('listitem').filter({ hasText: 'A IA local viu que esta nota dizia o mesmo que outra' });
  await expect(same).toBeVisible({ timeout: 15_000 });
  await expect(same.getByText('IA local', { exact: true })).toBeVisible();
  await expect(same.getByText('Motivo: As duas dizem o mesmo, com outras palavras.')).toBeVisible();

  // Duas discordavam: a pessoa decide, com o que a IA local viu.
  const review = screen.getByRole('region', { name: 'Para conferir' });
  await expect(review.getByText('Os PDFs do extrato agora saem do portal-web.')).toBeVisible();
  await expect(review.getByText('A IA local diz: Uma diz onde era; a outra diz onde ficou agora.')).toBeVisible();

  // O diário no computador diz que foi a IA local; o arquivo de dados não guarda nada disso.
  const brainDir = join(dataDir, 'dados', 'cerebro');
  const journal = async (): Promise<string> =>
    (await Promise.all((await readdir(join(brainDir, 'diario'))).map((month) => readFile(join(brainDir, 'diario', month), 'utf8')))).join('');
  await expect.poll(journal).toContain('"ai":true');
  expect(await journal()).toContain('As duas dizem o mesmo, com outras palavras.');
  await expect.poll(async () => (await keptState(dataDir)).version).toBe(5);
  const kept = await readFile(join(dataDir, 'dados', 'state.json'), 'utf8');
  expect(kept).not.toContain('homologação');
  expect(kept).not.toContain('Uma diz onde era');

  // Desfazer: as duas notas voltam a ser usadas, e a mudança não pode mais ser desfeita duas vezes.
  await same.getByRole('button', { name: /^Desfazer/ }).click();
  await expect(same.getByRole('button', { name: /^Desfazer/ })).toHaveCount(0);
  const inUse = screen.getByRole('region', { name: '4 notas' });
  await expect(inUse.getByText('A homologação do Portal cai às 22h para o backup.')).toBeVisible();
  await expect(inUse.getByText('A homologação do Portal fica fora do ar às 22h, para o backup do banco.')).toBeVisible();
  await expect.poll(journal).toContain('Você desfez esta mudança.');
});
