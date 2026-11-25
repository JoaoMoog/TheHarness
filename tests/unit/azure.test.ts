import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ConnectionStep } from '@shared/domain';
import { NeedsLoginError, azProblem, createAzCli, findAz, runAz } from '../../src/main/connect/az';
import type { AzCli, AzCommand, Ran, Runner } from '../../src/main/connect/az';
import { createAzureService } from '../../src/main/connect/azure';
import { createHttp } from '../../src/main/connect/http';
// @ts-expect-error: a plain JavaScript stand-in, shared with the desktop tests.
import { FAKE_ACCOUNT, FAKE_PAT, FAKE_TENANT, startFakeAzure } from '../fixtures/fake-azure.mjs';

interface FakeAzure {
  org: string;
  origin: string;
  calls: Array<{ method: string; path: string; query: string; auth: string | null; body?: string }>;
  close(): Promise<void>;
}

const running: FakeAzure[] = [];
afterEach(async () => {
  await Promise.all(running.splice(0).map((fake) => fake.close()));
});

async function fakeAzure(options: Record<string, unknown> = {}): Promise<FakeAzure> {
  const fake = (await startFakeAzure(options)) as FakeAzure;
  running.push(fake);
  return fake;
}

const http = createHttp({ fetch: (url, init) => fetch(url, init), sleep: async () => undefined });

/** A CLI that is signed in already, or that asks for a sign-in first. */
function scriptedCli(state: { signedIn: boolean; token?: string }): AzCli & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    async token(tenant) {
      asked.push(`token ${tenant ?? '-'}`);
      if (!state.signedIn) throw new NeedsLoginError("Please run 'az login' to setup account.");
      return { token: state.token ?? 'fake-az-token-1', expiresAt: Date.now() + 3600_000, tenant };
    },
    async login(tenant) {
      asked.push(`login ${tenant ?? '-'}`);
      state.signedIn = true;
    },
  };
}

const never = new AbortController().signal;

describe('Azure DevOps, read only', () => {
  it('signs in with a personal token, and finds projects, boards and repositories', async () => {
    const fake = await fakeAzure({ busyOnce: ['_apis/git/repositories'] });
    const azure = createAzureService({ http, az: () => null, pat: () => FAKE_PAT });
    const steps: ConnectionStep[] = [];

    const signedIn = await azure.signIn({ org: fake.org, step: (step) => steps.push(step), signal: never });
    expect(signedIn).toEqual({ account: FAKE_ACCOUNT, method: 'pat', org: fake.org });
    expect(steps).toEqual([]);

    const { projects, repositories } = await azure.discover(fake.org);
    // Sorted, without the project being deleted; a board is a team the person is in.
    expect(projects).toEqual([
      { name: 'Aprovações', boards: ['Aprovações Team'], repositories: ['aprovacoes'], pipelines: [] },
      { name: 'Legado', boards: [], repositories: [], pipelines: [] },
      { name: 'Pagamentos', boards: ['Pagamentos Team', 'Squad Boletos'], repositories: ['pagamentos-api', 'pagamentos-web'], pipelines: [] },
    ]);
    // A disabled repository is left out; the branch loses "refs/heads/".
    expect(repositories.map((repository) => [repository.name, repository.project, repository.defaultBranch])).toEqual([
      ['pagamentos-api', 'Pagamentos', 'main'],
      ['pagamentos-web', 'Pagamentos', 'develop'],
      ['aprovacoes', 'Aprovações', 'main'],
    ]);
    expect(repositories[0]!.remoteUrl).toBe('https://empresa-exemplo@dev.azure.com/empresa-exemplo/Pagamentos/_git/pagamentos-api');

    // The projects came in two pages, and the busy server was given the moment it asked for.
    expect(fake.calls.filter((call) => call.path.endsWith('/_apis/projects')).map((call) => new URLSearchParams(call.query).get('continuationToken'))).toEqual([null, '2']);
    expect(fake.calls.filter((call) => call.path.endsWith('/_apis/git/repositories'))).toHaveLength(2);
  });

  it('says plainly when the personal token is not accepted', async () => {
    const fake = await fakeAzure();
    const azure = createAzureService({ http, az: () => null, pat: () => 'not-the-token-not-the-token-not-the-token-not-the-t' });
    await expect(azure.signIn({ org: fake.org, step: () => undefined, signal: never })).rejects.toMatchObject({ kind: 'token-invalid' });
  });

  it('uses the sign-in the Azure CLI already has, for the directory the organization belongs to', async () => {
    const fake = await fakeAzure();
    const cli = scriptedCli({ signedIn: true });
    const azure = createAzureService({ http, az: () => cli, pat: () => undefined });
    const steps: ConnectionStep[] = [];

    const signedIn = await azure.signIn({ org: fake.org, step: (step) => steps.push(step), signal: never });
    expect(signedIn).toEqual({ account: FAKE_ACCOUNT, method: 'az', org: fake.org, tenantId: FAKE_TENANT });
    // Nothing for the person to do: no sign-in window.
    expect(steps).toEqual([]);
    expect(cli.asked).toEqual([`token ${FAKE_TENANT}`]);
    // The directory was asked for without a token, and nothing else was.
    expect(fake.calls[0]).toMatchObject({ path: '/empresa-exemplo/_apis/connectionData', auth: null });
    expect(fake.calls.slice(1).every((call) => call.auth === 'Bearer')).toBe(true);
  });

  it('opens the Microsoft sign-in only when the Azure CLI needs it', async () => {
    const fake = await fakeAzure();
    const cli = scriptedCli({ signedIn: false });
    const azure = createAzureService({ http, az: () => cli, pat: () => undefined });
    const steps: ConnectionStep[] = [];

    await azure.signIn({ org: fake.org, tenantId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', step: (step) => steps.push(step), signal: never });
    expect(steps).toEqual([{ kind: 'waiting-login' }]);
    // A directory the person typed wins over the one the organization says.
    expect(cli.asked).toEqual(['token aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', 'login aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', 'token aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee']);
  });

  it('tells apart a computer without the Azure CLI, an account outside the organization and a wrong address', async () => {
    const fake = await fakeAzure({ acceptedTokens: ['the-right-one'] });
    const missing = createAzureService({ http, az: () => null, pat: () => undefined });
    await expect(missing.signIn({ org: fake.org, step: () => undefined, signal: never })).rejects.toMatchObject({ kind: 'az-missing' });

    const outsider = createAzureService({ http, az: () => scriptedCli({ signedIn: true, token: 'someone-else' }), pat: () => undefined });
    await expect(outsider.signIn({ org: fake.org, step: () => undefined, signal: never })).rejects.toMatchObject({ kind: 'no-access' });

    const wrong = createAzureService({ http, az: () => scriptedCli({ signedIn: true, token: 'the-right-one' }), pat: () => undefined });
    await expect(wrong.signIn({ org: `${fake.origin}/outra-empresa`, step: () => undefined, signal: never })).rejects.toMatchObject({ kind: 'no-access' });
  });

  it('reads the cards assigned to the person: a query per project, then the cards, with where each state is', async () => {
    const fake = await fakeAzure();
    const azure = createAzureService({ http, az: () => null, pat: () => FAKE_PAT });
    const cards = await azure.myCards(fake.org, ['Pagamentos', 'Aprovações']);
    // 103 was deleted after the query found it: it is simply not there.
    expect(cards.map((card) => [card.id, card.title, card.state, card.category])).toEqual([
      [101, 'Boleto com juros errados', 'Active', 'in-progress'],
      [102, 'Tela de extrato lenta', 'New', 'proposed'],
    ]);
    expect(cards[0]).toMatchObject({ project: 'Pagamentos', area: 'Pagamentos\\Squad Boletos', type: 'User Story', priority: 1, dueOn: '2026-11-27', rev: 3 });
    expect(cards[0]!.description).toContain('<b>errado</b>');
    expect(cards[0]!.url).toBe(`${fake.org}/Pagamentos/_workitems/edit/101`);
    expect(cards[1]).not.toHaveProperty('dueOn');

    const queries = fake.calls.filter((call) => call.path.endsWith('/_apis/wit/wiql'));
    expect(queries.map((call) => [call.method, call.path.split('/')[2]])).toEqual([
      ['POST', 'Pagamentos'],
      ['POST', 'Aprovações'],
    ]);
    expect(JSON.parse(queries[0]!.body!).query).toMatch(/\[System\.AssignedTo\] = @Me/);
    // What a state means is read once per type of card.
    expect(fake.calls.filter((call) => call.path.endsWith('/states'))).toHaveLength(2);
    await azure.myCards(fake.org, ['Pagamentos']);
    expect(fake.calls.filter((call) => call.path.endsWith('/states'))).toHaveLength(2);
  });

  it('says "offline" when nothing answers', async () => {
    const azure = createAzureService({ http, az: () => null, pat: () => FAKE_PAT });
    // A port nothing listens on.
    await expect(azure.signIn({ org: 'http://127.0.0.1:9/empresa-exemplo', step: () => undefined, signal: never })).rejects.toMatchObject({ kind: 'offline' });
  });
});

describe('the Azure CLI', () => {
  it('reads what its errors mean', () => {
    expect(azProblem("ERROR: Please run 'az login' to setup account.")).toBe('needs-login');
    expect(azProblem('AADSTS50076: Due to a configuration change made by your administrator, you must use multi-factor authentication.')).toBe('needs-login');
    expect(azProblem('AADSTS700082: The refresh token has expired due to inactivity.')).toBe('needs-login');
    expect(azProblem('AADSTS53003: Access has been blocked by Conditional Access policies.')).toBe('blocked-by-company');
    expect(azProblem("AADSTS50020: User account 'x' from identity provider 'live.com' does not exist in tenant 'Banco'.")).toBe('no-access');
    expect(azProblem('HTTPSConnectionPool: Max retries exceeded with url (Caused by ProxyError)')).toBe('offline');
    expect(azProblem('User canceled the authentication.')).toBe('az-login-failed');
  });

  it('turns the token answer into a token and when it runs out', async () => {
    const answers: Ran[] = [
      { code: 0, stdout: JSON.stringify({ accessToken: 'abc', expires_on: 2000000000, tenant: FAKE_TENANT, tokenType: 'Bearer' }), stderr: '' },
      { code: 1, stdout: '', stderr: "ERROR: Please run 'az login' to setup account." },
      { code: 1, stdout: '', stderr: 'ERROR: AADSTS53003: Access has been blocked by Conditional Access policies.' },
    ];
    const seen: string[][] = [];
    const run: Runner = async (_command, args) => {
      seen.push([...args]);
      return answers.shift()!;
    };
    const cli = createAzCli({ command: { kind: 'direct', path: 'az' }, run });
    await expect(cli.token(FAKE_TENANT)).resolves.toEqual({ token: 'abc', expiresAt: 2000000000 * 1000, tenant: FAKE_TENANT });
    expect(seen[0]).toEqual(['account', 'get-access-token', '--resource', '499b84ac-1321-427f-aa17-267ca6975798', '--tenant', FAKE_TENANT, '--output', 'json']);
    await expect(cli.token(undefined)).rejects.toBeInstanceOf(NeedsLoginError);
    expect(seen[1]).not.toContain('--tenant');
    await expect(cli.token(undefined)).rejects.toMatchObject({ kind: 'blocked-by-company' });
  });

  it('is found where HARNESS_AZ says, and a .cmd runs through its own Python when there is one', () => {
    expect(findAz({ HARNESS_AZ: '/opt/az/bin/az' })).toEqual({ kind: 'direct', path: '/opt/az/bin/az' });
    const withPython = findAz({ HARNESS_AZ: 'C:\\CLI2\\wbin\\az.cmd' }, (path) => path.endsWith('python.exe'));
    expect(withPython?.kind).toBe('python');
    expect(findAz({ HARNESS_AZ: 'C:\\x\\az.cmd' }, () => false)).toEqual({ kind: 'cmd', path: 'C:\\x\\az.cmd' });
    expect(findAz({ PATH: '/nowhere' }, () => false)).toBeNull();
  });

  it.skipIf(process.platform === 'win32')('runs the real program: signs in, hands out a token, and stops when asked', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'fake-az-'));
    process.env['FAKE_AZ_DIR'] = dir;
    try {
      const command: AzCommand = { kind: 'direct', path: join(process.cwd(), 'tests/fixtures/fake-az/az') };
      const cli = createAzCli({ command });
      await expect(cli.token(undefined)).rejects.toBeInstanceOf(NeedsLoginError);
      await cli.login(FAKE_TENANT);
      const token = await cli.token(FAKE_TENANT);
      expect(token.token).toMatch(/^fake-az-token-/);
      const calls = (await readFile(join(dir, 'calls.log'), 'utf8')).trim().split('\n').map((line) => JSON.parse(line) as string[]);
      expect(calls.map((call) => call.slice(0, 2).join(' '))).toEqual(['account get-access-token', 'login --tenant', 'account get-access-token']);

      // A sign-in the person gives up on is stopped, and says so.
      process.env['FAKE_AZ_DELAY_MS'] = '5000';
      await writeFile(join(dir, 'signed-in'), '').catch(() => undefined);
      const controller = new AbortController();
      const login = cli.login(undefined, controller.signal);
      setTimeout(() => controller.abort(), 100);
      await expect(login).rejects.toMatchObject({ name: 'AbortError' });

      // Only plain words go to the program.
      await expect(runAz(command, ['login', '&& echo oops'], { timeoutMs: 1000 })).rejects.toThrow('refused');
    } finally {
      delete process.env['FAKE_AZ_DIR'];
      delete process.env['FAKE_AZ_DELAY_MS'];
    }
  });
});

describe('asking Azure again when it is busy', () => {
  /** A fetch that answers these statuses in turn, and notes what it was asked. */
  function scripted(statuses: number[]) {
    const seen: Array<{ method: string; type: string | null; body: string | null }> = [];
    let next = 0;
    const fetch = async (_url: string, init?: RequestInit): Promise<Response> => {
      const headers = new Headers(init?.headers);
      seen.push({ method: init?.method ?? 'GET', type: headers.get('content-type'), body: typeof init?.body === 'string' ? init.body : null });
      const status = statuses[Math.min(next++, statuses.length - 1)]!;
      return new Response(JSON.stringify(status === 200 ? { ok: true } : { message: 'busy' }), { status, headers: { 'content-type': 'application/json' } });
    };
    return { seen, http: createHttp({ fetch, sleep: async () => undefined }) };
  }

  it('asks a read again on 429 and 503, whether it is a GET or a query sent by POST', async () => {
    const get = scripted([503, 429, 200]);
    expect((await get.http.json<{ ok: boolean }>('https://x/_apis/a')).data.ok).toBe(true);
    expect(get.seen).toHaveLength(3);

    const query = scripted([503, 200]);
    await query.http.json('https://x/_apis/wit/wiql', { method: 'POST', body: { query: 'SELECT [System.Id] FROM WorkItems' }, repeat: 'read' });
    expect(query.seen.map((call) => call.method)).toEqual(['POST', 'POST']);
    expect(query.seen[0]).toMatchObject({ type: 'application/json', body: '{"query":"SELECT [System.Id] FROM WorkItems"}' });
  });

  it('never sends a change twice after a 503: it may have been done', async () => {
    const card = scripted([503, 200]);
    await expect(
      card.http.json('https://x/_apis/wit/workitems/$User%20Story', { method: 'POST', body: [{ op: 'add', path: '/fields/System.Title', value: 'T' }], contentType: 'application/json-patch+json' }),
    ).rejects.toMatchObject({ kind: 'offline' });
    expect(card.seen).toHaveLength(1);
    expect(card.seen[0]?.type).toBe('application/json-patch+json');

    // 429 says it was not done: that one is asked again.
    const busy = scripted([429, 200]);
    await busy.http.json('https://x/_apis/wit/workitems/$Bug', { method: 'POST', body: [] });
    expect(busy.seen).toHaveLength(2);
  });
});

describe('creating a card in Azure', () => {
  it('goes to the team’s area, only after Azure said it would take it; one it made is found by its title', async () => {
    const fake = await fakeAzure();
    const azure = createAzureService({ http, az: () => null, pat: () => FAKE_PAT });
    const target = await azure.cardTarget(fake.org, 'Pagamentos', 'Squad Boletos');
    expect(target).toEqual({ type: 'User Story', areaPath: 'Pagamentos\\Squad Boletos' });
    // Read once per team.
    await azure.cardTarget(fake.org, 'Pagamentos', 'Squad Boletos');
    expect(fake.calls.filter((call) => call.path.endsWith('/teamfieldvalues'))).toHaveLength(1);

    const fields = [
      { op: 'add' as const, path: '/fields/System.Title', value: 'Juros do boleto' },
      { op: 'add' as const, path: '/fields/System.AreaPath', value: target.areaPath },
    ];
    await azure.createCard(fake.org, 'Pagamentos', target.type, fields, { validateOnly: true });
    const created = await azure.createCard(fake.org, 'Pagamentos', target.type, fields);
    expect(created).toMatchObject({ id: 201, rev: 1, state: 'New', category: 'proposed', url: `${fake.org}/Pagamentos/_workitems/edit/201` });
    const sent = fake.calls.filter((call) => call.method === 'POST' && call.path.includes('/_apis/wit/workitems/'));
    expect(sent.map((call) => [call.path.split('/').at(-1), call.query.includes('validateOnly=true')])).toEqual([
      ['$User Story', true],
      ['$User Story', false],
    ]);

    expect(await azure.findCreated(fake.org, 'Pagamentos', 'Juros do boleto')).toEqual([201]);
    expect(await azure.findCreated(fake.org, 'Pagamentos', "D'Ávila")).toEqual([]);
    expect(await azure.card(fake.org, 201)).toMatchObject({ id: 201, title: 'Juros do boleto', area: 'Pagamentos\\Squad Boletos' });
  });

  it('says in Azure’s own words what its rules refused', async () => {
    const fake = await fakeAzure();
    const azure = createAzureService({ http, az: () => null, pat: () => FAKE_PAT });
    await expect(azure.createCard(fake.org, 'Pagamentos', 'User Story', [{ op: 'add', path: '/fields/System.Title', value: 'RECUSAR' }])).rejects.toMatchObject({
      name: 'CardRefusedError',
      reason: 'TF401320: Rule Error for field Area Path. Error code: Required, InvalidEmpty.',
    });
  });
});

describe('changing the person’s own card', () => {
  it('knows each type’s states in order, and which types have hours', async () => {
    const fake = await fakeAzure();
    const azure = createAzureService({ http, az: () => null, pat: () => FAKE_PAT });
    expect((await azure.statesOf(fake.org, 'Pagamentos', 'User Story')).map((state) => `${state.name}:${state.category}`)).toEqual([
      'New:proposed',
      'Active:in-progress',
      'Resolved:resolved',
      'Closed:completed',
      'Removed:removed',
    ]);
    expect(await azure.hasHours(fake.org, 'Pagamentos', 'Bug')).toBe(true);
    expect(await azure.hasHours(fake.org, 'Pagamentos', 'User Story')).toBe(false);
    // Read once per type.
    await azure.hasHours(fake.org, 'Pagamentos', 'Bug');
    expect(fake.calls.filter((call) => call.path.endsWith('/fields'))).toHaveLength(2);
  });

  it('changes a card only if it is still as it was read, and never sends a change twice', async () => {
    const fake = await fakeAzure();
    const azure = createAzureService({ http, az: () => null, pat: () => FAKE_PAT });
    expect(await azure.cardNow(fake.org, 102)).toEqual({ rev: 1, state: 'New', category: 'proposed', done: 1, left: 4 });

    const after = await azure.changeCard(fake.org, 102, [{ op: 'add', path: '/fields/System.State', value: 'Active' }], 1);
    expect(after).toMatchObject({ rev: 2, state: 'Active', category: 'in-progress' });
    const sent = fake.calls.find((call) => call.method === 'PATCH');
    expect(sent?.path).toBe('/empresa-exemplo/_apis/wit/workitems/102');
    expect(JSON.parse(sent?.body ?? '[]')).toEqual([
      { op: 'test', path: '/rev', value: 1 },
      { op: 'add', path: '/fields/System.State', value: 'Active' },
    ]);

    // Someone changed it in the meantime: nothing is overwritten.
    await expect(azure.changeCard(fake.org, 102, [{ op: 'add', path: '/fields/System.State', value: 'Closed' }], 1)).rejects.toMatchObject({ name: 'CardChangedError' });
    // A state the type does not have is Azure's rule saying no, in its words.
    await expect(azure.changeCard(fake.org, 102, [{ op: 'add', path: '/fields/System.State', value: 'Resolved' }], 2)).rejects.toMatchObject({
      name: 'CardRefusedError',
      reason: expect.stringContaining('TF401347'),
    });
  });

  it('writes a comment, and changes the one it wrote', async () => {
    const fake = await fakeAzure();
    const azure = createAzureService({ http, az: () => null, pat: () => FAKE_PAT });
    const id = await azure.saveComment(fake.org, 'Pagamentos', 101, '<p>Primeira</p>');
    await azure.saveComment(fake.org, 'Pagamentos', 101, '<p>Outra</p>');
    expect(await azure.saveComment(fake.org, 'Pagamentos', 101, '<p>Primeira, mudada</p>', id)).toBe(id);
    expect((await azure.comments(fake.org, 'Pagamentos', 101)).map((comment) => comment.text)).toEqual(['<p>Outra</p>', '<p>Primeira, mudada</p>']);
    const posts = fake.calls.filter((call) => call.path.endsWith('/comments') && call.method === 'POST');
    expect(posts).toHaveLength(2);
    expect(posts[0]?.query).toContain('api-version=7.1-preview.4');
  });
});
