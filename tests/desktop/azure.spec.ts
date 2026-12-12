import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
// @ts-expect-error: um substituto em JavaScript puro, compartilhado com os testes de unidade.
import { FAKE_ACCOUNT, FAKE_TENANT, startFakeAzure } from '../fixtures/fake-azure.mjs';
import { closeApp, keptState, launchApp } from './app';
import type { Launched } from './app';

/**
 * "Conectar" no Azure DevOps no app de verdade, contra serviços de mentira: um
 * Azure DevOps que responde como o de verdade e um Azure CLI que faz login quando
 * pedem. O que a pessoa vê, o que fica guardado e o que foi pedido a quem.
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

/** Uma pasta com um clone de um repositório que o Azure de mentira conhece. */
async function clones(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'clones-'));
  const git = join(folder, 'pagamentos-api', '.git');
  await mkdir(git, { recursive: true });
  await writeFile(join(git, 'config'), '[remote "origin"]\n\turl = https://dev.azure.com/empresa-exemplo/Pagamentos/_git/pagamentos-api\n');
  await writeFile(join(git, 'HEAD'), 'ref: refs/heads/develop\n');
  await writeFile(join(git, 'FETCH_HEAD'), '');
  return folder;
}

test('Conectar faz login pelo Azure CLI, acha os projetos e cada um dos escolhidos vira um sistema', async () => {
  fake = (await startFakeAzure()) as FakeAzure;
  const azDir = await mkdtemp(join(tmpdir(), 'fake-az-'));
  const folder = await clones();
  launched = await launchApp({ env: { HARNESS_AZ: FAKE_AZ, FAKE_AZ_DIR: azDir, FAKE_AZ_DELAY_MS: '600' } });
  const { dataDir } = launched;
  let window = launched.window;

  // Onde ficam os clones, dito uma vez em Administração.
  await go(window, '#ajustes');
  await window.getByRole('navigation', { name: 'Partes de Ajustes' }).getByRole('link', { name: 'Avançado' }).click();
  const folderBox = window.getByRole('textbox', { name: 'Pasta dos repositórios' });
  await folderBox.fill(folder);
  await folderBox.press('Enter');
  await expect(window.getByText('Pasta dos repositórios salvo.')).toBeVisible();

  await go(window, '#conexoes');
  const card = window.getByRole('listitem').filter({ has: window.getByRole('heading', { name: 'Azure DevOps' }) });
  await card.getByRole('textbox', { name: 'Endereço da organização' }).fill(fake.org);
  await card.getByRole('button', { name: 'Conectar' }).click();

  // O CLI não tinha login: abre o da Microsoft, e o card diz isso enquanto espera.
  await expect(card.getByText('Termine o login da Microsoft na janela que abriu, ou no navegador.')).toBeVisible();

  // Depois os projetos, com um quadro ou um repositório, para escolher.
  const choice = card.getByRole('group', { name: 'Em quais projetos você trabalha? Cada um vira um sistema.' });
  await expect(choice.getByRole('checkbox')).toHaveCount(2);
  await choice.getByRole('checkbox', { name: 'Pagamentos' }).check();
  await card.getByRole('button', { name: 'Continuar' }).click();

  await expect(card.getByText(`Conectado como ${FAKE_ACCOUNT} pelo Azure CLI`)).toBeVisible();
  // O sistema e o clone dele, achado onde a pessoa disse.
  await expect(window.getByRole('heading', { name: 'Pagamentos' }).first()).toBeVisible();
  await expect(window.getByText('1 repositório no computador').first()).toBeVisible();

  // O que ficou guardado: o endereço como a pessoa digitou, o diretório que "Conectar" achou, o sistema,
  // o clone. Nenhum token em lugar nenhum.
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

  // O CLI recebeu um pedido de token, abriu o login do diretório da organização e recebeu o pedido de novo.
  const calls = (await readFile(join(azDir, 'calls.log'), 'utf8'))
    .trim()
    .split('\n')
    .map((line) => (JSON.parse(line) as string[]).slice(0, 3).join(' '));
  expect(calls).toEqual(['account get-access-token --resource', `login --tenant ${FAKE_TENANT}`, 'account get-access-token --resource']);

  // "Testar" prova que continua funcionando, sem um login novo.
  await card.getByRole('button', { name: 'Testar' }).click();
  await expect(window.getByText('Azure DevOps: conexão funcionando.')).toBeVisible();

  // Os cards da pessoa chegam como tarefas; na primeira vez em silêncio, sem "Card novo".
  await go(window, '#hoje');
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
  // Perguntou com consultas enviadas por POST (os cards, depois os filhos deles) e depois leu: só leituras.
  expect(fake.calls.filter((call) => call.method !== 'GET').map((call) => [call.method, call.path.split('/').slice(2).join('/')])).toEqual([
    ['POST', 'Pagamentos/_apis/wit/wiql'],
    ['POST', 'Pagamentos/_apis/wit/wiql'],
  ]);

  // Na abertura seguinte, está tudo onde estava.
  await launched.app.close();
  launched = await launchApp({ dataDir, env: { HARNESS_AZ: FAKE_AZ, FAKE_AZ_DIR: azDir } });
  window = launched.window;
  await go(window, '#conexoes');
  await expect(window.getByRole('listitem').filter({ has: window.getByRole('heading', { name: 'Azure DevOps' }) }).getByText(`Conectado como ${FAKE_ACCOUNT} pelo Azure CLI`)).toBeVisible();
});

test('um login que o cliente bloqueia diz isso com palavras simples', async () => {
  fake = (await startFakeAzure()) as FakeAzure;
  const azDir = await mkdtemp(join(tmpdir(), 'fake-az-'));
  launched = await launchApp({ env: { HARNESS_AZ: FAKE_AZ, FAKE_AZ_DIR: azDir, FAKE_AZ_LOGIN: 'blocked' } });
  const { window } = launched;
  await go(window, '#conexoes');
  const card = window.getByRole('listitem').filter({ has: window.getByRole('heading', { name: 'Azure DevOps' }) });
  await card.getByRole('textbox', { name: 'Endereço da organização' }).fill(fake.org);
  await card.getByRole('button', { name: 'Conectar' }).click();
  await expect(card.getByText('As regras da empresa bloquearam este acesso.')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Conectar de novo' })).toBeVisible();

  // O diagnóstico diz o que o CLI respondeu, e nada pessoal.
  await card.getByRole('button', { name: 'Gerar diagnóstico' }).click();
  await expect(window.getByText('Diagnóstico guardado. A pasta abriu: envie o arquivo conexoes.json.')).toBeVisible();
  const folders = (await readdir(join(launched.dataDir, 'dados', 'diagnostico'))).filter((name) => name.startsWith('conexoes_'));
  expect(folders).toHaveLength(1);
  const text = await readFile(join(launched.dataDir, 'dados', 'diagnostico', folders[0]!, 'conexoes.json'), 'utf8');
  const report = JSON.parse(text) as { connections: Array<{ id: string; problem?: { kind: string } }>; journal: Array<{ what: string; said?: string; code?: number }> };
  expect(report.connections.find((connection) => connection.id === 'azure')?.problem?.kind).toBe('blocked-by-company');
  expect(report.journal.some((entry) => entry.what === 'azure cli' && entry.code === 1 && entry.said?.includes('AADSTS53003'))).toBe(true);
  expect(report.journal.some((entry) => entry.what === 'azure devops')).toBe(true);
  // O nome da organização e o diretório não estão nele.
  expect(text).not.toContain('empresa-exemplo');
  expect(text).not.toContain(FAKE_TENANT);
});

test('sem o Azure CLI, o card diz o que instalar', async () => {
  fake = (await startFakeAzure()) as FakeAzure;
  launched = await launchApp({ env: { HARNESS_AZ: join(tmpdir(), 'no-such-az') } });
  const { window } = launched;
  await go(window, '#conexoes');
  const card = window.getByRole('listitem').filter({ has: window.getByRole('heading', { name: 'Azure DevOps' }) });
  await card.getByRole('textbox', { name: 'Endereço da organização' }).fill(fake.org);
  await card.getByRole('button', { name: 'Conectar' }).click();
  await expect(card.getByText('Não encontrei o Azure CLI neste computador.')).toBeVisible();
});
