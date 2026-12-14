import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { Connection, Variable } from '@shared/domain/model';
import type { CalendarService, DatadogService, Services, TeamsService } from '@shared/application/ports';
import { ConnectError } from '@shared/application/ports';
import { connectedActions } from '@shared/application/connections/connected';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { datadogConfig, mcpUrl, parseDatadogUrl } from '@shared/domain/delivery/datadog';
import { connectionsAsShown, microsoft365View } from '@shared/domain/connections/microsoft365';
import { createDatadogService } from '../../src/main/adapters/datadog/datadog';
import { companyAuthorize, createDatadogOAuth, defaultEndpoints } from '../../src/main/adapters/datadog/oauth';
// @ts-expect-error: o Datadog de mentira é JavaScript, sem tipos.
import { startFakeDatadog } from '../fixtures/fake-datadog.mjs';

const NOW = new Date('2026-12-14T12:00:00.000Z');
const variables = (values: Record<string, string>): Variable[] => Object.entries(values).map(([name, value]) => ({ name, value, set: true, source: 'you' as const }));

/* ------------------------------------------------------- o endereço do Datadog */

describe('o endereço do Datadog que a pessoa cola', () => {
  it('entende o site e o endereço próprio da empresa, com ou sem https e caminho', () => {
    expect(parseDatadogUrl('https://suaempresa.datadoghq.com/monitors/manage')).toEqual({ site: 'datadoghq.com', subdomain: 'suaempresa', app: 'https://suaempresa.datadoghq.com' });
    expect(parseDatadogUrl('app.datadoghq.eu')).toEqual({ site: 'datadoghq.eu', app: 'https://app.datadoghq.eu' });
    expect(parseDatadogUrl('https://us5.datadoghq.com')).toEqual({ site: 'us5.datadoghq.com', app: 'https://us5.datadoghq.com' });
    expect(parseDatadogUrl('https://acme.us3.datadoghq.com/')).toEqual({ site: 'us3.datadoghq.com', subdomain: 'acme', app: 'https://acme.us3.datadoghq.com' });
    expect(parseDatadogUrl('HTTPS://APP.DATADOGHQ.COM')).toEqual({ site: 'datadoghq.com', app: 'https://app.datadoghq.com' });
  });

  it('recusa o que não é do Datadog e diz quando é o do governo americano (sem MCP)', () => {
    expect(parseDatadogUrl('https://app.ddog-gov.com')).toEqual({ problem: 'gov' });
    expect(parseDatadogUrl('https://datadoghq.com.golpe.io')).toEqual({ problem: 'invalid' });
    expect(parseDatadogUrl('https://a.b.datadoghq.com')).toEqual({ problem: 'invalid' });
    expect(parseDatadogUrl('')).toEqual({ problem: 'invalid' });
    expect(parseDatadogUrl('não é endereço')).toEqual({ problem: 'invalid' });
  });

  it('o endereço colado manda no site; o MCP leva o endereço da empresa', () => {
    expect(datadogConfig(variables({ DATADOG_URL: 'https://suaempresa.datadoghq.eu', DATADOG_SITE: 'datadoghq.com' }))).toMatchObject({
      site: 'datadoghq.eu',
      subdomain: 'suaempresa',
      app: 'https://suaempresa.datadoghq.eu',
    });
    expect(mcpUrl('datadoghq.com', 'suaempresa')).toBe('https://mcp.datadoghq.com/v1/mcp?toolsets=core,alerting,apm,error-tracking&subdomain=suaempresa');
  });

  it('a página de autorização é a do endereço da empresa', () => {
    const address = { site: 'datadoghq.com' as const, subdomain: 'acme', app: 'https://acme.datadoghq.com' };
    expect(companyAuthorize('https://app.datadoghq.com/oauth2/v1/authorize', address)).toBe('https://acme.datadoghq.com/oauth2/v1/authorize');
    expect(companyAuthorize('https://outro.exemplo/oauth2/v1/authorize', address)).toBe('https://outro.exemplo/oauth2/v1/authorize');
    expect(defaultEndpoints(address)).toMatchObject({
      authorize: 'https://acme.datadoghq.com/oauth2/v1/authorize',
      token: 'https://api.datadoghq.com/oauth2/v1/token',
      register: 'https://api.datadoghq.com/api/v2/oauth2/register',
      resource: 'https://mcp.datadoghq.com/v1/mcp',
    });
  });
});

/* ------------------------------------------------- o login no navegador (OAuth) */

type Fake = Awaited<ReturnType<typeof startFakeDatadog>>;
const started: Fake[] = [];
afterEach(async () => {
  while (started.length) await started.pop()!.close();
});

/** O "navegador": abre a página de autorização e segue a volta até o app, como a pessoa clicando em Authorize. */
const browser = (opened: string[]) => (url: string) => {
  opened.push(url);
  void (async () => {
    const page = await fetch(url, { redirect: 'manual' });
    const back = page.headers.get('location');
    if (back) await fetch(back).catch(() => undefined);
  })();
};

async function loginAgainst(options: Record<string, unknown> = {}) {
  const fake: Fake = await startFakeDatadog({ oauth: options });
  started.push(fake);
  let kept: string | undefined;
  const opened: string[] = [];
  const urls = { api: fake.url, mcp: fake.mcp, app: fake.url };
  const oauth = createDatadogOAuth({
    fetch: (url, init) => fetch(url, init),
    openUrl: browser(opened),
    kept: {
      get: () => kept,
      async set(value) {
        kept = value ?? undefined;
      },
    },
    urls,
    loginTimeoutMs: 5_000,
  });
  const service = createDatadogService({
    settings: () => ({ site: 'datadoghq.com', subdomain: 'suaempresa', app: 'https://suaempresa.datadoghq.com' }),
    fetch: (url, init) => fetch(url, init),
    oauth,
    urls: { api: urls.api, mcp: urls.mcp },
  });
  return { fake, oauth, service, opened, kept: () => kept };
}

describe('o login do Datadog no navegador', () => {
  it('só com o endereço: cadastra o app, abre o Datadog, volta conectado e guarda só o login renovável', async () => {
    const { fake, service, opened, kept } = await loginAgainst();
    const steps: unknown[] = [];
    const signedIn = await service.signIn({ signal: new AbortController().signal, step: (step) => steps.push(step), login: 'browser' });
    expect(signedIn).toEqual({ account: 'suaempresa.datadoghq.com', method: 'datadog-oauth', tools: 2 });
    expect(steps[0]).toMatchObject({ kind: 'waiting-browser' });
    // A página aberta: o cliente cadastrado agora, PKCE S256, o recurso do MCP e as permissões que a Sala lê.
    const asked = fake.oauth.authorizations[0];
    expect(asked).toMatchObject({ response_type: 'code', code_challenge_method: 'S256', resource: fake.mcp });
    expect(asked.redirect_uri).toMatch(/^http:\/\/localhost:\d+\/oauth\/callback$/);
    expect(asked.scope.split(' ').sort()).toEqual(['logs_read_data', 'mcp_read', 'monitors_read']);
    expect(opened).toHaveLength(1);
    // O guardado: nada de chave, só o que renova.
    const saved = JSON.parse(kept()!);
    expect(saved).toMatchObject({ site: 'datadoghq.com', subdomain: 'suaempresa' });
    expect(saved.refresh).toMatch(/^ddrefresh_/);
    expect(JSON.stringify(saved)).not.toMatch(/ddoauth_/);
    // A Sala lê pela API com a chave do login.
    expect(await service.monitors({ query: '' })).toHaveLength(3);
  });

  it('uma chave recusada antes da hora é renovada uma vez; um login revogado pede para entrar de novo', async () => {
    const { fake, service, oauth } = await loginAgainst();
    await service.signIn({ signal: new AbortController().signal, login: 'browser' });
    fake.oauth.expireAccess();
    expect(await service.monitors({ query: '' })).toHaveLength(3);
    fake.oauth.revoke();
    await expect(service.monitors({ query: '' })).rejects.toMatchObject({ kind: 'datadog-credentials' });
    expect(oauth.has()).toBe(false);
  });

  it('sem os endereços em /.well-known, usa os de costume', async () => {
    const { service } = await loginAgainst({ metadata: false });
    await expect(service.signIn({ signal: new AbortController().signal, login: 'browser' })).resolves.toMatchObject({ method: 'datadog-oauth' });
  });

  it('diz quando o Datadog recusa o endereço de volta, e quando a pessoa recusa na página', async () => {
    const refused = await loginAgainst({ redirects: false });
    await expect(refused.service.signIn({ signal: new AbortController().signal, login: 'browser' })).rejects.toMatchObject({ kind: 'datadog-redirect' });
    const denied = await loginAgainst({ deny: true });
    await expect(denied.service.signIn({ signal: new AbortController().signal, login: 'browser' })).rejects.toMatchObject({ kind: 'datadog-login-failed' });
    expect(denied.oauth.has()).toBe(false);
  });

  it('desconectar esquece o login; entrar com o token troca o login do navegador', async () => {
    const { service, oauth } = await loginAgainst();
    await service.signIn({ signal: new AbortController().signal, login: 'browser' });
    await service.signOut();
    expect(oauth.has()).toBe(false);
    await service.signIn({ signal: new AbortController().signal, login: 'browser' });
    // Sem token guardado, o "token" nem tenta: o login do navegador já foi esquecido.
    await expect(service.signIn({ signal: new AbortController().signal, login: 'token' })).rejects.toMatchObject({ kind: 'datadog-credentials' });
    expect(oauth.has()).toBe(false);
  });
});

/* --------------------------------------------------------- no motor: Datadog */

function engineHost(services: Services, values: Record<string, string> = {}, patch: (connection: Connection) => Connection = (each) => each) {
  const sample = buildSampleSnapshot(NOW);
  let snapshot: Snapshot = { ...sample, variables: variables(values), connections: sample.connections.map(patch) };
  let id = 0;
  return {
    services,
    read: () => snapshot,
    write: (next: Snapshot) => {
      snapshot = next;
    },
    context: () => ({ now: NOW.toISOString(), newId: (prefix: string) => `${prefix}-${++id}` }),
  };
}

const datadogService = (extra: Partial<DatadogService> = {}): DatadogService => ({
  signIn: vi.fn(async () => ({ account: 'suaempresa.datadoghq.com', method: 'datadog-oauth' as const, tools: 30 })),
  monitors: vi.fn(async () => []),
  errorCounts: vi.fn(async () => ({})),
  errorLogs: vi.fn(async () => ({ count: 0, samples: [], more: false })),
  signOut: vi.fn(async () => undefined),
  ...extra,
});

describe('o Datadog no motor, pelo endereço', () => {
  it('"Entrar no Datadog" guarda o endereço e o site e entra pelo navegador', async () => {
    const datadog = datadogService();
    const h = engineHost({ datadog });
    await connectedActions(h).connect('datadog', { datadogUrl: 'suaempresa.datadoghq.eu/dashboard', datadogLogin: 'browser' });
    const value = (name: string) => h.read().variables.find((each) => each.name === name)?.value;
    expect(value('DATADOG_URL')).toBe('https://suaempresa.datadoghq.eu');
    expect(value('DATADOG_SITE')).toBe('datadoghq.eu');
    expect(datadog.signIn).toHaveBeenCalledWith(expect.objectContaining({ login: 'browser' }));
    expect(h.read().connections.find((each) => each.id === 'datadog')).toMatchObject({ status: 'connected', method: 'datadog-oauth', account: 'suaempresa.datadoghq.com' });
  });

  it('um endereço que não é do Datadog nem tenta, e diz o porquê', async () => {
    const datadog = datadogService();
    const h = engineHost({ datadog });
    await connectedActions(h).connect('datadog', { datadogUrl: 'https://app.ddog-gov.com', datadogLogin: 'browser' });
    expect(datadog.signIn).not.toHaveBeenCalled();
    expect(h.read().connections.find((each) => each.id === 'datadog')).toMatchObject({ status: 'attention', problem: { kind: 'datadog-url' } });
  });
});

/* ------------------------------------------------- no motor: Microsoft 365 */

function microsoft(reaches: { calendar: boolean; chats: boolean }) {
  const calendar: CalendarService = {
    signIn: vi.fn(async () => ({ account: 'voce@empresa.com.br', method: 'm365' as const, reaches })),
    meetings: vi.fn(async () => []),
    signOut: vi.fn(async () => undefined),
  };
  const teams = {
    signIn: vi.fn(async () => {
      throw new Error('o Teams não entra sozinho');
    }),
    messagesSince: vi.fn(async () => []),
    signOut: vi.fn(async () => undefined),
  } as unknown as TeamsService;
  return { calendar, teams };
}

const disconnectedM365 = (each: Connection): Connection => (each.id === 'calendar' || each.id === 'teams' ? { id: each.id, status: 'disconnected', detail: '' } : each);

describe('o Microsoft 365 com um login só', () => {
  it('um "Conectar" liga o calendário e o Teams juntos, com a mesma conta', async () => {
    const { calendar, teams } = microsoft({ calendar: true, chats: true });
    const h = engineHost({ calendar, teams }, {}, disconnectedM365);
    await connectedActions(h).connect('calendar', { clientId: '7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f' });
    expect(calendar.signIn).toHaveBeenCalledTimes(1);
    expect(teams.signIn).not.toHaveBeenCalled();
    const of = (id: string) => h.read().connections.find((each) => each.id === id);
    expect(of('calendar')).toMatchObject({ status: 'connected', account: 'voce@empresa.com.br' });
    expect(of('teams')).toMatchObject({ status: 'connected', account: 'voce@empresa.com.br' });
    // Conectar pelo "Teams" é o mesmo login.
    await connectedActions(h).connect('teams');
    expect(calendar.signIn).toHaveBeenCalledTimes(2);
  });

  it('o que o aplicativo não pode ler fica de fora, dito; desconectar desliga os dois', async () => {
    const { calendar, teams } = microsoft({ calendar: true, chats: false });
    const h = engineHost({ calendar, teams }, { M365_CLIENT_ID: '7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f' }, disconnectedM365);
    const actions = connectedActions(h);
    await actions.connect('calendar');
    const of = (id: string) => h.read().connections.find((each) => each.id === id);
    expect(of('calendar')).toMatchObject({ status: 'connected' });
    expect(of('teams')).toMatchObject({ status: 'disconnected', problem: { kind: 'teams-no-chat' } });
    // Na tela, um cartão só, conectado.
    expect(microsoft365View(h.read().connections)).toMatchObject({ id: 'calendar', status: 'connected', account: 'voce@empresa.com.br' });
    expect(connectionsAsShown(h.read().connections).some((each) => each.id === 'teams')).toBe(false);

    await actions.disconnect('teams');
    expect(of('calendar')).toMatchObject({ status: 'disconnected' });
    expect(of('teams')).toMatchObject({ status: 'disconnected' });
    expect(calendar.signOut).toHaveBeenCalled();
  });

  it('um login que venceu pede atenção nos dois', async () => {
    const calendar: CalendarService = {
      signIn: vi.fn(async () => Promise.reject(new ConnectError('m365-login-failed'))),
      meetings: vi.fn(async () => []),
      signOut: vi.fn(async () => undefined),
    };
    const { teams } = microsoft({ calendar: true, chats: true });
    const h = engineHost({ calendar, teams }, { M365_CLIENT_ID: '7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f' }, disconnectedM365);
    await connectedActions(h).connect('calendar');
    for (const id of ['calendar', 'teams']) expect(h.read().connections.find((each) => each.id === id)).toMatchObject({ status: 'attention', problem: { kind: 'm365-login-failed' } });
  });

  it('quem já tinha só o Teams conectado vê o Microsoft 365 conectado', () => {
    const connections: Connection[] = [
      { id: 'calendar', status: 'disconnected', detail: '' },
      { id: 'teams', status: 'connected', detail: '', account: 'voce@empresa.com.br', method: 'm365', checkedAt: NOW.toISOString() },
    ];
    expect(microsoft365View(connections)).toMatchObject({ id: 'calendar', status: 'connected', account: 'voce@empresa.com.br', method: 'm365' });
    // O Teams de copiar e colar (o protótipo) segue com o cartão dele.
    const manual: Connection[] = [connections[0]!, { id: 'teams', status: 'manual', detail: '' }];
    expect(connectionsAsShown(manual).map((each) => each.id)).toEqual(['calendar', 'teams']);
  });
});
