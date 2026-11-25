import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
// @ts-expect-error: a plain JavaScript stand-in, shared with the unit tests.
import { FAKE_ACCOUNT, FAKE_TENANT, startFakeAzure } from '../fixtures/fake-azure.mjs';
import { closeApp, keptState, launchApp } from './app';
import type { Launched } from './app';

/**
 * "Conectar" on Azure DevOps in the real app, against stand-ins: an Azure
 * DevOps that answers like the real one, and an Azure CLI that signs in when
 * asked. What the person sees, what is kept, and what was asked of whom.
 */

interface FakeAzure {
  org: string;
  calls: Array<{ method: string; path: string; auth: string | null }>;
  close(): Promise<void>;
}

let launched: Launched | null = null;
let fake: FakeAzure | null = null;

test.afterEach(async () => {
  const closing = launched;
  launched = null;
  await closeApp(closing);
  await fake?.close();
  fake = null;
});

const FAKE_AZ = resolve(process.platform === 'win32' ? 'tests/fixtures/fake-az/az.cmd' : 'tests/fixtures/fake-az/az');

async function go(window: Page, hash: string): Promise<void> {
  await window.evaluate((to) => {
    location.hash = to;
  }, hash);
}

/** A folder with one clone of a repository the stand-in Azure knows. */
async function clones(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'clones-'));
  const git = join(folder, 'pagamentos-api', '.git');
  await mkdir(git, { recursive: true });
  await writeFile(join(git, 'config'), '[remote "origin"]\n\turl = https://dev.azure.com/empresa-exemplo/Pagamentos/_git/pagamentos-api\n');
  await writeFile(join(git, 'HEAD'), 'ref: refs/heads/develop\n');
  await writeFile(join(git, 'FETCH_HEAD'), '');
  return folder;
}

test('Conectar signs in through the Azure CLI, finds the projects and makes systems of the chosen ones', async () => {
  fake = (await startFakeAzure()) as FakeAzure;
  const azDir = await mkdtemp(join(tmpdir(), 'fake-az-'));
  const folder = await clones();
  launched = await launchApp('ok', { env: { HARNESS_AZ: FAKE_AZ, FAKE_AZ_DIR: azDir, FAKE_AZ_DELAY_MS: '600' } });
  const { dataDir } = launched;
  let window = launched.window;

  // Where the clones are, said once in Administração.
  await go(window, '#ajustes');
  await window.getByRole('tab', { name: 'Administração' }).click();
  const folderBox = window.getByRole('textbox', { name: 'Pasta dos repositórios' });
  await folderBox.fill(folder);
  await folderBox.press('Enter');
  await expect(window.getByText('Pasta dos repositórios salvo.')).toBeVisible();

  await go(window, '#conexoes');
  const card = window.getByRole('listitem').filter({ has: window.getByRole('heading', { name: 'Azure DevOps' }) });
  await card.getByRole('textbox', { name: 'Endereço da organização' }).fill(fake.org);
  await card.getByRole('button', { name: 'Conectar' }).click();

  // The CLI had no sign-in: the Microsoft one opens, and the card says so while it waits.
  await expect(card.getByText('Termine o login da Microsoft na janela que abriu, ou no navegador.')).toBeVisible();

  // Then the projects, with a board or a repository, to choose from.
  const choice = card.getByRole('group', { name: 'Em quais projetos você trabalha? Cada um vira um sistema.' });
  await expect(choice.getByRole('checkbox')).toHaveCount(2);
  await choice.getByRole('checkbox', { name: 'Pagamentos' }).check();
  await card.getByRole('button', { name: 'Continuar' }).click();

  await expect(card.getByText(`Conectado como ${FAKE_ACCOUNT} pelo Azure CLI`)).toBeVisible();
  // The system and its clone, found where the person said.
  await expect(window.getByRole('heading', { name: 'Pagamentos' }).first()).toBeVisible();
  await expect(window.getByText('1 repositório no computador').first()).toBeVisible();

  // What was kept: the address as the person typed it, the directory "Conectar" found, the system, the clone. No token anywhere.
  await expect
    .poll(async () => {
      const kept = await keptState(dataDir);
      return {
        org: kept.variables['AZURE_DEVOPS_ORG'],
        tenant: kept.variables['AZURE_TENANT_ID'],
        systems: kept.systems.map((system) => system.name),
        cloned: kept.repositories.filter((repository) => repository.localPath).map((repository) => [repository.name, repository.localBranch]),
      };
    })
    .toEqual({
      org: { value: fake.org, source: 'you' },
      tenant: { value: FAKE_TENANT, source: 'connect' },
      systems: ['Pagamentos'],
      cloned: [['pagamentos-api', 'develop']],
    });
  expect(await readFile(join(dataDir, 'dados', 'state.json'), 'utf8')).not.toContain('fake-az-token');

  // The CLI was asked for a token, opened the sign-in for the organization's directory, and was asked again.
  const calls = (await readFile(join(azDir, 'calls.log'), 'utf8'))
    .trim()
    .split('\n')
    .map((line) => (JSON.parse(line) as string[]).slice(0, 3).join(' '));
  expect(calls).toEqual(['account get-access-token --resource', `login --tenant ${FAKE_TENANT}`, 'account get-access-token --resource']);

  // "Testar" proves it still works, without a new sign-in.
  await card.getByRole('button', { name: 'Testar' }).click();
  await expect(window.getByText('Azure DevOps: conexão funcionando.')).toBeVisible();

  // The person's cards come in as tasks; the first time quietly, with no "Card novo".
  await go(window, '#tarefas');
  await window.getByRole('button', { name: 'Atualizar cards' }).click();
  await expect(window.getByRole('status')).toContainText('Cards atualizados.');
  await expect(window.getByRole('region', { name: 'Fazendo' }).getByRole('link', { name: /Boleto com juros errados/ })).toBeVisible();
  await expect(window.getByRole('region', { name: 'A fazer' }).getByRole('link', { name: /Tela de extrato lenta/ })).toBeVisible();
  await expect
    .poll(async () => (await keptState(dataDir)).tasks.map((task) => [task.cardId, task.stage, task.card?.category, task.card?.arrivedAt ?? null]))
    .toEqual([
      [102, 'todo', 'proposed', null],
      [101, 'doing', 'in-progress', null],
    ]);
  // Asked with a query sent by POST, then read: only reads.
  expect(fake.calls.filter((call) => call.method !== 'GET').map((call) => [call.method, call.path.split('/').slice(2).join('/')])).toEqual([['POST', 'Pagamentos/_apis/wit/wiql']]);

  // The next start finds it all where it was.
  await launched.app.close();
  launched = await launchApp('ok', { dataDir, env: { HARNESS_AZ: FAKE_AZ, FAKE_AZ_DIR: azDir } });
  window = launched.window;
  await go(window, '#conexoes');
  await expect(window.getByRole('listitem').filter({ has: window.getByRole('heading', { name: 'Azure DevOps' }) }).getByText(`Conectado como ${FAKE_ACCOUNT} pelo Azure CLI`)).toBeVisible();
});

test('a sign-in the client blocks says so in plain words', async () => {
  fake = (await startFakeAzure()) as FakeAzure;
  const azDir = await mkdtemp(join(tmpdir(), 'fake-az-'));
  launched = await launchApp('ok', { env: { HARNESS_AZ: FAKE_AZ, FAKE_AZ_DIR: azDir, FAKE_AZ_LOGIN: 'blocked' } });
  const { window } = launched;
  await go(window, '#conexoes');
  const card = window.getByRole('listitem').filter({ has: window.getByRole('heading', { name: 'Azure DevOps' }) });
  await card.getByRole('textbox', { name: 'Endereço da organização' }).fill(fake.org);
  await card.getByRole('button', { name: 'Conectar' }).click();
  await expect(card.getByText('As regras da empresa bloquearam este acesso.')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Conectar de novo' })).toBeVisible();

  // The diagnostics say what the CLI answered, and nothing personal.
  await card.getByRole('button', { name: 'Gerar diagnóstico' }).click();
  await expect(window.getByText('Diagnóstico guardado. A pasta abriu: envie o arquivo conexoes.json.')).toBeVisible();
  const folders = (await readdir(join(launched.dataDir, 'dados', 'diagnostico'))).filter((name) => name.startsWith('conexoes_'));
  expect(folders).toHaveLength(1);
  const text = await readFile(join(launched.dataDir, 'dados', 'diagnostico', folders[0]!, 'conexoes.json'), 'utf8');
  const report = JSON.parse(text) as { connections: Array<{ id: string; problem?: { kind: string } }>; journal: Array<{ what: string; said?: string; code?: number }> };
  expect(report.connections.find((connection) => connection.id === 'azure')?.problem?.kind).toBe('blocked-by-company');
  expect(report.journal.some((entry) => entry.what === 'azure cli' && entry.code === 1 && entry.said?.includes('AADSTS53003'))).toBe(true);
  expect(report.journal.some((entry) => entry.what === 'azure devops')).toBe(true);
  // The organization's name and the directory are not in it.
  expect(text).not.toContain('empresa-exemplo');
  expect(text).not.toContain(FAKE_TENANT);
});

test('without the Azure CLI, the card says what to install', async () => {
  fake = (await startFakeAzure()) as FakeAzure;
  launched = await launchApp('ok', { env: { HARNESS_AZ: join(tmpdir(), 'no-such-az') } });
  const { window } = launched;
  await go(window, '#conexoes');
  const card = window.getByRole('listitem').filter({ has: window.getByRole('heading', { name: 'Azure DevOps' }) });
  await card.getByRole('textbox', { name: 'Endereço da organização' }).fill(fake.org);
  await card.getByRole('button', { name: 'Conectar' }).click();
  await expect(card.getByText('Não encontrei o Azure CLI neste computador.')).toBeVisible();
});
