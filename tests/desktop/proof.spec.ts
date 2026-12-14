import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { emptyState } from '../../src/shared/application/persisted';
// @ts-expect-error: substitutos em JavaScript puro, compartilhados com os testes de unidade.
import { startFakeDatadog } from '../fixtures/fake-datadog.mjs';
// @ts-expect-error: idem.
import { FAKE_AWS_KEYS, startFakeAws } from '../fixtures/fake-aws.mjs';
// @ts-expect-error: idem.
import { startFakeDatabase } from '../fixtures/fake-database.mjs';
import { closeApp, keptState, launchApp } from './app';
import type { Launched } from './app';

/**
 * "Pôr à prova", no app de verdade: o Datadog, a AWS e um PostgreSQL de
 * mentira neste computador, com os adaptadores de verdade. A pessoa conecta o
 * Datadog pelo endereço (o login no navegador), clica em "Conferir de verdade" e vê, serviço por
 * serviço, o que funciona e o que falta, em português. Nada é escrito em
 * lugar nenhum.
 */

interface Closable {
  close(): Promise<void>;
}

let launched: Launched | null = null;
const fakes: Closable[] = [];

test.afterEach(async () => {
  const closing = launched;
  launched = null;
  await closeApp(closing);
  await Promise.all(fakes.splice(0).map((fake) => fake.close()));
});

test('"Conferir de verdade" lê o Datadog, a AWS e o banco de mentira, e diz o que falta em português', async () => {
  const datadog = (await startFakeDatadog({ logs: false })) as Closable & { url: string; requests: Array<{ method: string; path: string }> };
  const aws = (await startFakeAws({ deny: ['ce'] })) as Closable & { url: string; requests: Array<{ service: string }> };
  const database = (await startFakeDatabase()) as Closable & { host: string; port: number; user: string; database: string; count(table: string): Promise<number> };
  fakes.push(datadog, aws, database);

  const dataDir = await mkdtemp(join(tmpdir(), 'harness-test-'));
  await mkdir(join(dataDir, 'dados'), { recursive: true });
  const state = {
    ...emptyState(),
    variables: { AWS_CUSTO_TAG: { value: 'sistema', source: 'you' }, AWS_REGION: { value: 'sa-east-1', source: 'you' } },
    databases: [
      {
        id: 'pg1',
        name: 'Boletos — homologação',
        flavor: 'postgres',
        host: database.host,
        port: database.port,
        database: database.database,
        user: database.user,
        auth: 'password',
        ssl: 'off',
        environment: 'hml',
        agents: true,
        passwordKept: true,
        maxRows: 100,
        timeoutSeconds: 10,
      },
    ],
  };
  await writeFile(join(dataDir, 'dados', 'state.json'), JSON.stringify(state));

  launched = await launchApp({
    dataDir,
    env: { HARNESS_DATADOG_URL: datadog.url, HARNESS_AWS_URL: aws.url, HARNESS_AWS_KEYS: JSON.stringify(FAKE_AWS_KEYS) },
  });
  const { window } = launched;
  await window.evaluate(() => {
    location.hash = '#conexoes';
  });

  // Conectar o Datadog pelo endereço, como a pessoa faz: o app abre o login do Datadog no navegador. Aqui, o navegador é o teste.
  const card = window.getByRole('listitem').filter({ has: window.getByRole('heading', { name: 'Datadog' }) });
  await card.getByLabel('Endereço do Datadog').fill('https://suaempresa.datadoghq.com');
  await card.getByRole('button', { name: 'Entrar no Datadog' }).click();
  const opened = join(dataDir, 'dados', 'enderecos-abertos.log');
  await expect.poll(async () => (await readFile(opened, 'utf8').catch(() => '')).includes('/oauth2/v1/authorize?'), { timeout: 10_000 }).toBe(true);
  const authorize = (await readFile(opened, 'utf8')).trim().split('\n').at(-1) ?? '';
  // A pessoa clica em Authorize: o Datadog devolve o navegador ao app, neste computador, com um código que só vale uma vez.
  const back = (await fetch(authorize, { redirect: 'manual' })).headers.get('location') ?? '';
  expect(back).toMatch(/^http:\/\/localhost:\d+\/oauth\/callback\?/);
  expect(await (await fetch(back)).text()).toContain('Pronto');
  await expect(card.getByText(/Conectado como suaempresa\.datadoghq\.com pelo login do Datadog no navegador/)).toBeVisible({ timeout: 15_000 });
  // O login fica nos segredos cifrados, nunca no arquivo do estado.
  expect(await readFile(join(dataDir, 'dados', 'state.json'), 'utf8')).not.toMatch(/ddrefresh_|ddoauth_/);

  // A senha do banco, digitada como a pessoa faz: vai para o cofre, nunca para o arquivo.
  const row = window.getByRole('listitem').filter({ hasText: 'Boletos — homologação' }).first();
  await row.getByRole('button', { name: /Editar/ }).click();
  await window.getByLabel('Senha', { exact: true }).fill('qualquer');
  await window.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(row.getByText('Falta a senha')).toHaveCount(0);

  // Conferir de verdade.
  const panel = window.getByRole('region', { name: /Pôr à prova/ });
  await panel.getByRole('button', { name: 'Conferir de verdade' }).click();
  await expect(panel.getByRole('button', { name: 'Conferir de novo' })).toBeVisible({ timeout: 30_000 });

  await expect(panel.locator('[data-check="datadog-monitors"]')).toHaveAttribute('data-status', 'ok');
  await expect(panel.locator('[data-check="datadog-monitors"]')).toContainText('3 monitores');
  // Sem logs_read_data: amarelo, com o que fazer.
  await expect(panel.locator('[data-check="datadog-logs"]')).toHaveAttribute('data-status', 'warn');
  await expect(panel.locator('[data-check="aws-alarms"]')).toHaveAttribute('data-status', 'ok');
  // Sem a permissão do Cost Explorer: vermelho, dizendo qual permissão falta.
  const cost = panel.locator('[data-check="aws-cost"]');
  await expect(cost).toHaveAttribute('data-status', 'fail');
  await expect(cost).toContainText('Falta permissão: ce:GetCostAndUsage');
  // O banco, entrando com um usuário que só lê: verde.
  await expect(panel.locator('[data-check="database:pg1"]')).toHaveAttribute('data-status', 'ok');
  // O que não está conectado é pulado, com o porquê.
  await expect(panel.locator('[data-check="teams-messages"]')).toHaveAttribute('data-status', 'skipped');

  // Nenhum pedido de escrita saiu: só leituras.
  expect(datadog.requests.filter((request) => request.method === 'POST' && request.path.startsWith('/api/v1/'))).toEqual([]);
  expect(new Set(aws.requests.map((request) => request.service))).toEqual(new Set(['monitoring', 'ce']));
  expect(await database.count('boletos')).toBe(4);

  // O mapa do que já rodou de verdade guarda o que deu certo, só neste computador.
  await panel.getByText('Já rodou de verdade').click();
  await panel.getByText('Funcionaram', { exact: false }).first().click();
  await expect(panel.locator('[data-feature="datadog-monitors"]')).toHaveAttribute('data-status', 'ok');
  await expect(panel.locator('[data-feature="db-test"]')).toHaveAttribute('data-status', 'ok');
  await panel.getByText('Falharam', { exact: false }).first().click();
  await expect(panel.locator('[data-feature="aws-cost"]')).toHaveAttribute('data-status', 'failed');
  await expect.poll(async () => (await keptState(launched!.dataDir)).proof?.use?.['datadog-monitors']?.lastOkAt).toBeTruthy();
});
