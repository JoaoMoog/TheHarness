import { afterEach, describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { DatabaseConnection } from '@shared/domain/databases/model';
import type { Variable } from '@shared/domain/model';
import { ConnectError } from '@shared/application/ports';
import type { Services } from '@shared/application/ports';
import { proofActions } from '@shared/application/proof/proof';
import { RehearsalError, watchServices } from '@shared/application/proof/watched-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { reasonOf, useStatus } from '@shared/domain/proof/proof-state';
import { t } from '@shared/presentation/textos';
import { createCloudWatchService } from '../../src/main/adapters/aws/cloudwatch';
import { createDatadogService } from '../../src/main/adapters/datadog/datadog';
import { createDatabaseService } from '../../src/main/adapters/databases/databases';
import { createTeamsService } from '../../src/main/adapters/microsoft365/teams';
// @ts-expect-error: substitutos em JavaScript puro, compartilhados com os testes do app de verdade.
import { FAKE_DATADOG_TOKEN, startFakeDatadog } from '../fixtures/fake-datadog.mjs';
// @ts-expect-error: idem.
import { FAKE_AWS_KEYS, startFakeAws } from '../fixtures/fake-aws.mjs';
// @ts-expect-error: idem.
import { FAKE_CLIENT_ID, startFakeM365 } from '../fixtures/fake-m365.mjs';
// @ts-expect-error: idem.
import { startFakeDatabase } from '../fixtures/fake-database.mjs';

/**
 * Os serviços de mentira (Datadog, AWS, Teams e um PostgreSQL de verdade em
 * WebAssembly) com os adaptadores de verdade do app: o mesmo código que fala
 * com a empresa, pela rede deste computador. É aqui que "Conferir de verdade",
 * o modo ensaio e as travas de só leitura do banco são postos à prova sem uma
 * conta em lugar nenhum.
 */

interface Closable {
  close(): Promise<void>;
}
const open: Closable[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((fake) => fake.close()));
});
async function started<T extends Closable>(fake: Promise<T>): Promise<T> {
  const value = await fake;
  open.push(value);
  return value;
}

const kindOf = async (work: Promise<unknown>): Promise<string> => {
  try {
    await work;
  } catch (error) {
    return error instanceof ConnectError ? error.kind : `${(error as Error).name}: ${(error as Error).message}`;
  }
  return 'no problem';
};

interface FakeDatadog extends Closable {
  url: string;
  mcp: string;
  requests: Array<{ method: string; path: string; auth: string }>;
}

function datadogOn(fake: FakeDatadog, token = FAKE_DATADOG_TOKEN as string) {
  return createDatadogService({ settings: () => ({ site: 'datadoghq.com', token }), fetch: (url, init) => fetch(url, init), urls: { api: fake.url, mcp: fake.mcp } });
}

describe('o Datadog de mentira', () => {
  it('entra pelo MCP, lê monitores e conta erros, só com o token no Authorization', async () => {
    const fake = (await started(startFakeDatadog())) as FakeDatadog;
    const datadog = datadogOn(fake);
    const signedIn = await datadog.signIn({ signal: new AbortController().signal } as never);
    // Duas ferramentas de leitura; a que cria notebook fica de fora.
    expect(signedIn).toMatchObject({ method: 'datadog-token', tools: 2 });
    const monitors = await datadog.monitors({ query: '' });
    expect(monitors.map((monitor) => monitor.state)).toEqual(['alert', 'ok', 'warn']);
    expect(await datadog.errorCounts({ query: 'status:error', from: 'now-1h', to: 'now' })).toEqual({ pagamentos: 37, portal: 2 });
    expect((await datadog.agentTools()).map((tool) => tool.name)).toEqual(['search_datadog_monitors', 'get_datadog_logs']);
    expect(fake.requests.every((request) => request.auth === `Bearer ${FAKE_DATADOG_TOKEN}`)).toBe(true);
  });

  it('diz o problema certo: token errado, sem logs, sem MCP', async () => {
    const fake = (await started(startFakeDatadog({ logs: false }))) as FakeDatadog;
    expect(await kindOf(datadogOn(fake, 'outro').monitors({ query: '' }))).toBe('datadog-credentials');
    // Sem logs_read_data, os monitores seguem e os erros ficam de fora (null, que a conferência mostra em amarelo).
    expect(await datadogOn(fake).errorCounts({ query: '', from: 'now-1h', to: 'now' })).toBeNull();
    const noMcp = (await started(startFakeDatadog({ mcp: false }))) as FakeDatadog;
    expect(await kindOf(datadogOn(noMcp).signIn({ signal: new AbortController().signal } as never))).toBe('datadog-no-mcp');
  });
});

interface FakeAws extends Closable {
  url: string;
  requests: Array<{ service: string; region: string; target: string; key: string }>;
}

function awsOn(fake: FakeAws) {
  return createCloudWatchService({
    settings: () => ({ region: 'sa-east-1', ...FAKE_AWS_KEYS }),
    connected: () => true,
    fetch: (url, init) => fetch(url, init),
    endpoint: () => fake.url,
  });
}

describe('a AWS de mentira', () => {
  it('lê alarmes, erros dos logs e o custo, com pedidos assinados', async () => {
    const fake = (await started(startFakeAws())) as FakeAws;
    const aws = awsOn(fake);
    const alarms = await aws.alarms([]);
    expect(alarms.map((alarm) => `${alarm.name}:${alarm.state}`)).toEqual(['pagamentos-5xx:ALARM', 'portal-latencia:OK']);
    expect(await aws.logErrors({ group: '/ecs/pagamentos', pattern: 'ERROR', from: '2026-12-12T10:00:00Z', to: '2026-12-12T11:00:00Z' })).toMatchObject({ count: 2 });
    const cost = await aws.costs!({ tagKey: 'sistema', start: '2026-12-11', end: '2026-12-12' });
    expect(cost.results[0]?.groups).toEqual([
      { key: 'sistema$portal', amount: 12.34 },
      { key: 'sistema$pagamentos', amount: 40.5 },
    ]);
    // Cada serviço assinado para si; o Cost Explorer sempre em us-east-1.
    expect(fake.requests.map((request) => `${request.service}@${request.region}`)).toEqual(['monitoring@sa-east-1', 'logs@sa-east-1', 'ce@us-east-1']);
    expect(fake.requests.every((request) => request.key === FAKE_AWS_KEYS.accessKeyId)).toBe(true);
  });

  it('sem a permissão do Cost Explorer, a conferência diz qual falta', async () => {
    const fake = (await started(startFakeAws({ deny: ['ce'] }))) as FakeAws;
    const error = await awsOn(fake)
      .costs!({ tagKey: 'sistema', start: '2026-12-11', end: '2026-12-12' })
      .catch((caught: unknown) => caught);
    expect(String((error as Error).message)).toContain('AccessDeniedException');
    expect(reasonOf(error, t.proof.check.permission['aws-cost'], 20)).toBe(t.proof.check.reason.permission(t.proof.check.permission['aws-cost']));
  });
});

interface FakeM365 extends Closable {
  authority: string;
  graph: string;
  posted: Array<{ chatId: string; html: string; attachments: unknown[] }>;
  uploads: Array<{ name: string }>;
}

async function teamsOn(fake: FakeM365) {
  const kept: { value?: string } = {};
  const teams = createTeamsService({
    fetch: (url, init) => fetch(url, init),
    authority: fake.authority,
    graph: fake.graph,
    clientId: () => FAKE_CLIENT_ID,
    tenant: () => undefined,
    openUrl: () => undefined,
    kept: { get: () => kept.value, set: async (value) => void (kept.value = value ?? undefined) },
    sleep: async () => undefined,
  });
  await teams.signIn({ step: () => undefined, signal: new AbortController().signal, deviceCode: true });
  return teams;
}

const TEAMS_SCOPES = 'User.Read Chat.Read ChatMessage.Send Files.ReadWrite';

describe('o Teams de mentira', () => {
  it('lê as conversas, acha o grupo de homologação, sobe a planilha e posta', async () => {
    const fake = (await started(startFakeM365({ pending: 0, scopes: TEAMS_SCOPES }))) as FakeM365;
    const teams = await teamsOn(fake);
    const messages = await teams.messagesSince({ since: new Date(Date.now() - 86_400_000).toISOString() });
    expect(messages.map((message) => `${message.from}: ${message.text}`)).toEqual(['Ana Souza: Consegue ver por que o boleto não gera no portal?']);
    const groups = await teams.groupChats!();
    expect(groups).toMatchObject([{ id: '19:homologacao-portal@thread.v2', name: 'Homologação Portal', members: 3 }]);
    const file = await teams.shareFile!({ name: 'roteiro-4812.xlsx', bytes: new Uint8Array([1, 2, 3]) });
    expect(file.url).toMatch(/^https:\/\/empresa\.sharepoint\.example\//);
    const sent = await teams.postToChat!({ chatId: groups[0]!.id, html: '<p>Pode testar o #4812</p>', file: { id: file.itemId, name: file.name, url: file.url } });
    expect(sent.messageId).toBe('fake-post-1');
    expect(fake.posted).toMatchObject([{ chatId: '19:homologacao-portal@thread.v2', html: '<p>Pode testar o #4812</p>' }]);
    expect(fake.uploads).toMatchObject([{ name: 'roteiro-4812.xlsx' }]);
  });

  it('sem ChatMessage.Send, o post é recusado com o problema do Teams', async () => {
    const fake = (await started(startFakeM365({ pending: 0, scopes: 'User.Read Chat.Read' }))) as FakeM365;
    const teams = await teamsOn(fake);
    expect(await kindOf(teams.postToChat!({ chatId: '19:homologacao-portal@thread.v2', html: '<p>oi</p>' }))).toBe('teams-no-send');
    expect(fake.posted).toEqual([]);
  });
});

interface FakeDatabase extends Closable {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  count(table: string): Promise<number>;
}

function databaseOf(fake: FakeDatabase): DatabaseConnection {
  return {
    id: 'pg1',
    name: 'Boletos — homologação',
    flavor: 'postgres',
    host: fake.host,
    port: fake.port,
    database: fake.database,
    user: fake.user,
    auth: 'password',
    ssl: 'off',
    environment: 'hml',
    agents: true,
    passwordKept: true,
    maxRows: 100,
    timeoutSeconds: 10,
  } as DatabaseConnection;
}

function databasesOn(fake: FakeDatabase) {
  return createDatabaseService({ secret: () => fake.password, keepSecret: async () => undefined });
}

describe('o banco de mentira (um PostgreSQL de verdade)', () => {
  it('entra, lê, e nunca escreve: nem pelo app, nem passando pela conferência do SQL', async () => {
    const fake = (await started(startFakeDatabase())) as FakeDatabase;
    const databases = databasesOn(fake);
    const database = databaseOf(fake);
    // Entrou com um usuário que só lê: verde.
    expect(await databases.test({ database })).toMatchObject({ tables: 2, canWrite: false });
    const result = await databases.query({ database, sql: "SELECT c.nome, count(*) AS erros FROM boletos b JOIN clientes c ON c.id = b.cliente_id WHERE b.status = 'erro' GROUP BY c.nome ORDER BY c.nome" });
    expect(result.rows).toEqual([
      ['Mercado Sol', '1'],
      ['Padaria Boa Massa', '1'],
    ]);
    // A conferência do SQL barra a escrita antes de sair do app.
    for (const sql of ['DELETE FROM boletos', "UPDATE clientes SET nome = 'x'", 'SELECT 1; DROP TABLE clientes', 'WITH x AS (DELETE FROM boletos RETURNING *) SELECT * FROM x']) {
      expect(await kindOf(databases.query({ database, sql }))).toMatch(/refused|Error/);
    }
    // E a transação só de leitura barra o que passasse dela: nextval escreve numa sequência.
    const sneaky = await databases.query({ database, sql: "SELECT nextval('clientes_id_seq')" }).catch((error: unknown) => error);
    expect(String((sneaky as Error).message)).toMatch(/read-only|somente leitura|não|refused/i);
    expect(await fake.count('boletos')).toBe(4);
    expect(await fake.count('clientes')).toBe(3);
  });

  it('com um usuário que pode escrever, a conferência avisa (as travas do app seguem valendo)', async () => {
    const fake = (await started(startFakeDatabase({ writer: true }))) as FakeDatabase;
    const databases = databasesOn(fake);
    const database = databaseOf(fake);
    expect(await databases.test({ database })).toMatchObject({ canWrite: true });
    expect(await kindOf(databases.query({ database, sql: "INSERT INTO clientes (nome, cidade) VALUES ('x', 'y')" }))).toMatch(/refused|Error/);
    const sneaky = await databases.query({ database, sql: "SELECT nextval('clientes_id_seq')" }).catch((error: unknown) => error);
    expect(String((sneaky as Error).message)).toMatch(/read-only|refused|não/i);
    expect(await fake.count('clientes')).toBe(3);
  });
});

/* ------------------------------------------- "Conferir de verdade" contra todos */

const variables = (values: Record<string, string>): Variable[] => Object.entries(values).map(([name, value]) => ({ name, value, set: true, source: 'you' as const }));

describe('"Conferir de verdade" e o modo ensaio contra os serviços de mentira', () => {
  it('fica verde onde dá, diz o que falta onde não dá, e o ensaio segura o post', async () => {
    const datadogFake = (await started(startFakeDatadog({ logs: false }))) as FakeDatadog;
    const awsFake = (await started(startFakeAws({ deny: ['ce'] }))) as FakeAws;
    const m365 = (await started(startFakeM365({ pending: 0, scopes: TEAMS_SCOPES }))) as FakeM365;
    const pg = (await started(startFakeDatabase())) as FakeDatabase;

    const given: Services = {
      datadog: datadogOn(datadogFake),
      health: awsOn(awsFake),
      teams: await teamsOn(m365),
      databases: databasesOn(pg),
    } as Services;
    const sample = buildSampleSnapshot(new Date());
    let current: Snapshot = {
      ...sample,
      proof: undefined,
      alerts: [],
      connections: sample.connections.map((connection) => ({ ...connection, status: ['datadog', 'teams'].includes(connection.id) ? 'connected' : 'disconnected' })),
      variables: variables({ AWS_CUSTO_TAG: 'sistema', TEAMS_HOMOLOGACAO_GRUPO: '19:homologacao-portal@thread.v2', TEAMS_HOMOLOGACAO_NOME: 'Homologação Portal' }),
      databases: [databaseOf(pg)],
    };
    let clock = 0;
    const proof = proofActions({
      read: () => current,
      write: (next) => (current = next),
      context: () => ({ now: new Date().toISOString(), newId: (prefix: string) => `${prefix}-${++clock}` }),
      services: () => services,
    });
    const services = watchServices(given, proof.hooks);

    await proof.checkForReal();
    const byId = Object.fromEntries((current.proof?.check?.items ?? []).map((item) => [item.id, item]));
    expect(byId['datadog-monitors']).toMatchObject({ status: 'ok' });
    expect(byId['datadog-logs']?.status).toBe('warn');
    expect(byId['aws-alarms']).toMatchObject({ status: 'ok' });
    expect(byId['aws-cost']).toMatchObject({ status: 'fail', reason: t.proof.check.reason.permission(t.proof.check.permission['aws-cost']) });
    expect(byId['teams-messages']).toMatchObject({ status: 'ok' });
    expect(byId['teams-approval']).toMatchObject({ status: 'ok' });
    expect(byId['database:pg1']).toMatchObject({ status: 'ok', label: 'Boletos — homologação' });
    // A conferência só leu: nada foi postado, nenhum boleto mudou.
    expect(m365.posted).toEqual([]);
    expect(await pg.count('boletos')).toBe(4);
    expect(useStatus(current.proof?.use['datadog-monitors'])).toBe('ok');

    // Com o ensaio do Teams ligado, o post não sai: fica na lista do que o ensaio segurou.
    await proof.setRehearsal('teams', true);
    const held = await services.teams!.postToChat!({ chatId: '19:homologacao-portal@thread.v2', html: '<p>Pode testar o #4812</p>' }).catch((error: unknown) => error);
    expect(held).toBeInstanceOf(RehearsalError);
    expect(m365.posted).toEqual([]);
    expect(current.proof?.rehearsed?.[0]).toMatchObject({ target: 'teams', feature: 'teams-post', title: 'postar no grupo Homologação Portal' });
    // Desligado, sai de verdade e conta como uso real.
    await proof.setRehearsal('teams', false);
    await services.teams!.postToChat!({ chatId: '19:homologacao-portal@thread.v2', html: '<p>Pode testar o #4812</p>' });
    expect(m365.posted).toHaveLength(1);
    expect(useStatus(current.proof?.use['teams-post'])).toBe('ok');
  }, 30_000);
});
