import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ConnectionStep } from '@shared/domain/model';
import { NeedsLoginError, azProblem, createAzCli, findAz, runAz } from '../../src/main/adapters/azure-devops/az';
import type { AzCli, AzCommand, Ran, Runner } from '../../src/main/adapters/azure-devops/az';
import { createAzureService } from '../../src/main/adapters/azure-devops/azure';
import { createHttp } from '../../src/main/adapters/http';
// @ts-expect-error: um substituto em JavaScript puro, compartilhado com os testes do app de verdade.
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

/** Um CLI com o login já feito, ou que pede o login primeiro. */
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

describe('Azure DevOps, só leitura', () => {
  it('entra com um token pessoal e encontra projetos, quadros e repositórios', async () => {
    const fake = await fakeAzure({ busyOnce: ['_apis/git/repositories'] });
    const azure = createAzureService({ http, az: () => null, pat: () => FAKE_PAT });
    const steps: ConnectionStep[] = [];

    const signedIn = await azure.signIn({ org: fake.org, step: (step) => steps.push(step), signal: never });
    expect(signedIn).toEqual({ account: FAKE_ACCOUNT, method: 'pat', org: fake.org });
    expect(steps).toEqual([]);

    const { projects, repositories } = await azure.discover(fake.org);
    // Em ordem, sem o projeto que está sendo apagado; um quadro é um time, também dos que a pessoa não faz parte.
    expect(projects).toEqual([
      { name: 'Aprovações', boards: ['Aprovações Team'], repositories: ['aprovacoes'], pipelines: [] },
      { name: 'Legado', boards: ['Legado Team'], repositories: [], pipelines: [] },
      { name: 'Pagamentos', boards: ['Pagamentos Team', 'Squad Boletos'], repositories: ['pagamentos-api', 'pagamentos-web'], pipelines: [] },
    ]);
    // Um repositório desativado fica de fora; a branch perde o "refs/heads/".
    expect(repositories.map((repository) => [repository.name, repository.project, repository.defaultBranch])).toEqual([
      ['pagamentos-api', 'Pagamentos', 'main'],
      ['pagamentos-web', 'Pagamentos', 'develop'],
      ['aprovacoes', 'Aprovações', 'main'],
    ]);
    expect(repositories[0]!.remoteUrl).toBe('https://empresa-exemplo@dev.azure.com/empresa-exemplo/Pagamentos/_git/pagamentos-api');

    // Os projetos vieram em duas páginas, e o servidor ocupado ganhou o tempo que pediu.
    expect(fake.calls.filter((call) => call.path.endsWith('/_apis/projects')).map((call) => new URLSearchParams(call.query).get('continuationToken'))).toEqual([null, '2']);
    expect(fake.calls.filter((call) => call.path.endsWith('/_apis/git/repositories'))).toHaveLength(2);
  });

  it('diz com clareza quando o token pessoal não é aceito', async () => {
    const fake = await fakeAzure();
    const azure = createAzureService({ http, az: () => null, pat: () => 'not-the-token-not-the-token-not-the-token-not-the-t' });
    await expect(azure.signIn({ org: fake.org, step: () => undefined, signal: never })).rejects.toMatchObject({ kind: 'token-invalid' });
  });

  it('usa o login que o Azure CLI já tem, no diretório a que a organização pertence', async () => {
    const fake = await fakeAzure();
    const cli = scriptedCli({ signedIn: true });
    const azure = createAzureService({ http, az: () => cli, pat: () => undefined });
    const steps: ConnectionStep[] = [];

    const signedIn = await azure.signIn({ org: fake.org, step: (step) => steps.push(step), signal: never });
    expect(signedIn).toEqual({ account: FAKE_ACCOUNT, method: 'az', org: fake.org, tenantId: FAKE_TENANT });
    // Nada para a pessoa fazer: nenhuma janela de login.
    expect(steps).toEqual([]);
    expect(cli.asked).toEqual([`token ${FAKE_TENANT}`]);
    // O diretório foi pedido sem token, e nada mais foi.
    expect(fake.calls[0]).toMatchObject({ path: '/empresa-exemplo/_apis/connectionData', auth: null });
    expect(fake.calls.slice(1).every((call) => call.auth === 'Bearer')).toBe(true);
  });

  it('abre o login da Microsoft só quando o Azure CLI precisa', async () => {
    const fake = await fakeAzure();
    const cli = scriptedCli({ signedIn: false });
    const azure = createAzureService({ http, az: () => cli, pat: () => undefined });
    const steps: ConnectionStep[] = [];

    await azure.signIn({ org: fake.org, tenantId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', step: (step) => steps.push(step), signal: never });
    expect(steps).toEqual([{ kind: 'waiting-login' }]);
    // Um diretório que a pessoa digitou vale mais que o que a organização diz.
    expect(cli.asked).toEqual(['token aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', 'login aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', 'token aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee']);
  });

  it('distingue um computador sem o Azure CLI, uma conta de fora da organização e um endereço errado', async () => {
    const fake = await fakeAzure({ acceptedTokens: ['the-right-one'] });
    const missing = createAzureService({ http, az: () => null, pat: () => undefined });
    await expect(missing.signIn({ org: fake.org, step: () => undefined, signal: never })).rejects.toMatchObject({ kind: 'az-missing' });

    const outsider = createAzureService({ http, az: () => scriptedCli({ signedIn: true, token: 'someone-else' }), pat: () => undefined });
    await expect(outsider.signIn({ org: fake.org, step: () => undefined, signal: never })).rejects.toMatchObject({ kind: 'no-access' });

    const wrong = createAzureService({ http, az: () => scriptedCli({ signedIn: true, token: 'the-right-one' }), pat: () => undefined });
    await expect(wrong.signIn({ org: `${fake.origin}/outra-empresa`, step: () => undefined, signal: never })).rejects.toMatchObject({ kind: 'no-access' });
  });

  it('lê os cards atribuídos à pessoa: uma consulta por projeto, depois os cards, com onde fica cada estado', async () => {
    const fake = await fakeAzure();
    const azure = createAzureService({ http, az: () => null, pat: () => FAKE_PAT });
    const cards = await azure.myCards(fake.org, ['Pagamentos', 'Aprovações']);
    // O 103 foi apagado depois que a consulta o encontrou: ele simplesmente não está lá.
    expect(cards.map((card) => [card.id, card.title, card.state, card.category])).toEqual([
      [101, 'Boleto com juros errados', 'Active', 'in-progress'],
      [102, 'Tela de extrato lenta', 'New', 'proposed'],
    ]);
    expect(cards[0]).toMatchObject({ project: 'Pagamentos', area: 'Pagamentos\\Squad Boletos', type: 'User Story', priority: 1, dueOn: '2026-11-27', rev: 3 });
    expect(cards[0]!.description).toContain('<b>errado</b>');
    expect(cards[0]!.url).toBe(`${fake.org}/Pagamentos/_workitems/edit/101`);
    expect(cards[1]).not.toHaveProperty('dueOn');
    // A árvore acima do card, da Iniciativa (noutro projeto) até a Feature; um card sem pai tem a árvore vazia.
    expect(cards[0]!.parentId).toBe(20);
    expect(cards[0]!.path).toEqual([
      { id: 1, type: 'Initiative', title: 'Receitas 2027', url: `${fake.org}/Portf%C3%B3lio/_workitems/edit/1` },
      { id: 10, type: 'Epic', title: 'Cobrança', url: `${fake.org}/Pagamentos/_workitems/edit/10` },
      { id: 20, type: 'Feature', title: 'Juros e multas', url: `${fake.org}/Pagamentos/_workitems/edit/20` },
    ]);
    expect(cards[1]!.path).toEqual([]);
    // Os filhos ainda abertos, de qualquer pessoa: o 101 tem um aberto e um fechado; o 102 não tem filhos.
    expect(cards.map((card) => [card.id, card.openChildren])).toEqual([
      [101, 1],
      [102, 0],
    ]);

    const queries = fake.calls.filter((call) => call.path.endsWith('/_apis/wit/wiql'));
    expect(queries.map((call) => [call.method, call.path.split('/')[2]])).toEqual([
      ['POST', 'Pagamentos'],
      ['POST', 'Aprovações'],
      ['POST', 'Pagamentos'],
    ]);
    expect(JSON.parse(queries[2]!.body!).query).toMatch(/FROM WorkItemLinks .*\[Source\]\.\[System\.Id\] IN \(101,102\).*Hierarchy-Forward/);
    expect(JSON.parse(queries[0]!.body!).query).toMatch(/\[System\.AssignedTo\] = @Me/);
    // Os abertos vêm todos, por mais velhos que sejam; o limite de 90 dias vale só para os fechados.
    expect(JSON.parse(queries[0]!.body!).query).toMatch(/\(\[System\.ChangedDate\] >= @Today - 90 OR \[System\.State\] NOT IN \('Closed'/);
    // O que um estado significa é lido uma vez por tipo de card.
    expect(fake.calls.filter((call) => call.path.endsWith('/states'))).toHaveLength(2);
    await azure.myCards(fake.org, ['Pagamentos']);
    expect(fake.calls.filter((call) => call.path.endsWith('/states'))).toHaveLength(2);
  });

  it('diz "offline" quando nada responde', async () => {
    const azure = createAzureService({ http, az: () => null, pat: () => FAKE_PAT });
    // Uma porta em que nada escuta.
    await expect(azure.signIn({ org: 'http://127.0.0.1:9/empresa-exemplo', step: () => undefined, signal: never })).rejects.toMatchObject({ kind: 'offline' });
  });
});

describe('o Azure CLI', () => {
  it('entende o que os erros dele querem dizer', () => {
    expect(azProblem("ERROR: Please run 'az login' to setup account.")).toBe('needs-login');
    expect(azProblem('AADSTS50076: Due to a configuration change made by your administrator, you must use multi-factor authentication.')).toBe('needs-login');
    expect(azProblem('AADSTS700082: The refresh token has expired due to inactivity.')).toBe('needs-login');
    expect(azProblem('AADSTS53003: Access has been blocked by Conditional Access policies.')).toBe('blocked-by-company');
    expect(azProblem("AADSTS50020: User account 'x' from identity provider 'live.com' does not exist in tenant 'Banco'.")).toBe('no-access');
    expect(azProblem('HTTPSConnectionPool: Max retries exceeded with url (Caused by ProxyError)')).toBe('offline');
    expect(azProblem('User canceled the authentication.')).toBe('az-login-failed');
  });

  it('transforma a resposta do token num token e na hora em que ele vence', async () => {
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

  it('é encontrado onde o HARNESS_AZ diz, e um .cmd roda pelo próprio Python quando há um', () => {
    expect(findAz({ HARNESS_AZ: '/opt/az/bin/az' })).toEqual({ kind: 'direct', path: '/opt/az/bin/az' });
    const withPython = findAz({ HARNESS_AZ: 'C:\\CLI2\\wbin\\az.cmd' }, (path) => path.endsWith('python.exe'));
    expect(withPython?.kind).toBe('python');
    expect(findAz({ HARNESS_AZ: 'C:\\x\\az.cmd' }, () => false)).toEqual({ kind: 'cmd', path: 'C:\\x\\az.cmd' });
    expect(findAz({ PATH: '/nowhere' }, () => false)).toBeNull();
  });

  it.skipIf(process.platform === 'win32')('roda o programa de verdade: faz login, entrega um token e para quando pedem', async () => {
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

      // Um login de que a pessoa desiste é interrompido, e diz isso.
      process.env['FAKE_AZ_DELAY_MS'] = '5000';
      await writeFile(join(dir, 'signed-in'), '').catch(() => undefined);
      const controller = new AbortController();
      const login = cli.login(undefined, controller.signal);
      setTimeout(() => controller.abort(), 100);
      await expect(login).rejects.toMatchObject({ name: 'AbortError' });

      // Só palavras simples vão para o programa.
      await expect(runAz(command, ['login', '&& echo oops'], { timeoutMs: 1000 })).rejects.toThrow('refused');
    } finally {
      delete process.env['FAKE_AZ_DIR'];
      delete process.env['FAKE_AZ_DELAY_MS'];
    }
  });
});

describe('pedir de novo ao Azure quando ele está ocupado', () => {
  /** Um fetch que responde estes status um de cada vez e anota o que lhe pediram. */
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

  it('repete uma leitura em 429 e 503, seja um GET ou uma consulta enviada por POST', async () => {
    const get = scripted([503, 429, 200]);
    expect((await get.http.json<{ ok: boolean }>('https://x/_apis/a')).data.ok).toBe(true);
    expect(get.seen).toHaveLength(3);

    const query = scripted([503, 200]);
    await query.http.json('https://x/_apis/wit/wiql', { method: 'POST', body: { query: 'SELECT [System.Id] FROM WorkItems' }, repeat: 'read' });
    expect(query.seen.map((call) => call.method)).toEqual(['POST', 'POST']);
    expect(query.seen[0]).toMatchObject({ type: 'application/json', body: '{"query":"SELECT [System.Id] FROM WorkItems"}' });
  });

  it('nunca envia uma mudança duas vezes depois de um 503: ela pode ter sido feita', async () => {
    const card = scripted([503, 200]);
    await expect(
      card.http.json('https://x/_apis/wit/workitems/$User%20Story', { method: 'POST', body: [{ op: 'add', path: '/fields/System.Title', value: 'T' }], contentType: 'application/json-patch+json' }),
    ).rejects.toMatchObject({ kind: 'offline' });
    expect(card.seen).toHaveLength(1);
    expect(card.seen[0]?.type).toBe('application/json-patch+json');

    // O 429 diz que ela não foi feita: essa é pedida de novo.
    const busy = scripted([429, 200]);
    await busy.http.json('https://x/_apis/wit/workitems/$Bug', { method: 'POST', body: [] });
    expect(busy.seen).toHaveLength(2);
  });
});

describe('criando um card no Azure', () => {
  it('vai para a área do time, só depois que o Azure disse que aceitaria; um card que ele criou é encontrado pelo título', async () => {
    const fake = await fakeAzure();
    const azure = createAzureService({ http, az: () => null, pat: () => FAKE_PAT });
    const target = await azure.cardTarget(fake.org, 'Pagamentos', 'Squad Boletos');
    expect(target).toEqual({ type: 'User Story', areaPath: 'Pagamentos\\Squad Boletos' });
    // Lido uma vez por time.
    await azure.cardTarget(fake.org, 'Pagamentos', 'Squad Boletos');
    expect(fake.calls.filter((call) => call.path.endsWith('/teamfieldvalues'))).toHaveLength(1);
    // Sem time escolhido (o projeto dos cards antes de se saber os times dele): o time padrão do projeto.
    expect(await azure.cardTarget(fake.org, 'Legado', '')).toEqual({ type: 'User Story', areaPath: 'Legado\\Legado Team' });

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

  it('diz com as palavras do próprio Azure o que as regras dele recusaram', async () => {
    const fake = await fakeAzure();
    const azure = createAzureService({ http, az: () => null, pat: () => FAKE_PAT });
    await expect(azure.createCard(fake.org, 'Pagamentos', 'User Story', [{ op: 'add', path: '/fields/System.Title', value: 'RECUSAR' }])).rejects.toMatchObject({
      name: 'CardRefusedError',
      reason: 'TF401320: Rule Error for field Area Path. Error code: Required, InvalidEmpty.',
    });
  });
});

describe('mudando o card da própria pessoa', () => {
  it('sabe os estados de cada tipo, em ordem', async () => {
    const fake = await fakeAzure();
    const azure = createAzureService({ http, az: () => null, pat: () => FAKE_PAT });
    expect((await azure.statesOf(fake.org, 'Pagamentos', 'User Story')).map((state) => `${state.name}:${state.category}`)).toEqual([
      'New:proposed',
      'Active:in-progress',
      'Resolved:resolved',
      'Closed:completed',
      'Removed:removed',
    ]);
  });

  it('muda um card só se ele ainda estiver como foi lido, e nunca envia uma mudança duas vezes', async () => {
    const fake = await fakeAzure();
    const azure = createAzureService({ http, az: () => null, pat: () => FAKE_PAT });
    expect(await azure.cardNow(fake.org, 102)).toEqual({ rev: 1, state: 'New', category: 'proposed' });

    const after = await azure.changeCard(fake.org, 102, [{ op: 'add', path: '/fields/System.State', value: 'Active' }], 1);
    expect(after).toMatchObject({ rev: 2, state: 'Active', category: 'in-progress' });
    const sent = fake.calls.find((call) => call.method === 'PATCH');
    expect(sent?.path).toBe('/empresa-exemplo/_apis/wit/workitems/102');
    expect(JSON.parse(sent?.body ?? '[]')).toEqual([
      { op: 'test', path: '/rev', value: 1 },
      { op: 'add', path: '/fields/System.State', value: 'Active' },
    ]);

    // Alguém mudou o card nesse meio-tempo: nada é sobrescrito.
    await expect(azure.changeCard(fake.org, 102, [{ op: 'add', path: '/fields/System.State', value: 'Closed' }], 1)).rejects.toMatchObject({ name: 'CardChangedError' });
    // Um estado que o tipo não tem é a regra do Azure dizendo não, com as palavras dele.
    await expect(azure.changeCard(fake.org, 102, [{ op: 'add', path: '/fields/System.State', value: 'Resolved' }], 2)).rejects.toMatchObject({
      name: 'CardRefusedError',
      reason: expect.stringContaining('TF401347'),
    });
  });

  it('lê o estado de um card, para onde o processo deixa ir agora e os filhos com o estado de cada um', async () => {
    const fake = await fakeAzure();
    const azure = createAzureService({ http, az: () => null, pat: () => FAKE_PAT });
    const story = await azure.cardStatus!(fake.org, 101);
    expect(story).toMatchObject({ id: 101, rev: 3, type: 'User Story', title: 'Boleto com juros errados', state: 'Active', category: 'in-progress', parentId: 20 });
    // Uma história sem regras de transição: qualquer outro estado do tipo, na ordem do Azure.
    expect(story.moves.map((move) => move.name)).toEqual(['New', 'Resolved', 'Closed', 'Removed']);
    // Os filhos, de outras pessoas: o aberto primeiro.
    expect(story.children.map((child) => `${child.id}:${child.state}:${child.category}`)).toEqual(['201:Active:in-progress', '202:Closed:completed']);
    expect(story.children[0]?.url).toBe(`${fake.org}/Pagamentos/_workitems/edit/201`);
    expect(fake.calls.some((call) => call.path.endsWith('/_apis/wit/workitems/101') && call.query.includes('expand=relations'))).toBe(true);

    // Um bug com regras: de "New" só vai para "Active".
    const bug = await azure.cardStatus!(fake.org, 102);
    expect(bug.moves.map((move) => move.name)).toEqual(['Active']);
    expect(bug.children).toEqual([]);
  });

  it('muda o pai de um card na árvore: tira a ligação de antes, põe a nova, só na revisão lida', async () => {
    const fake = await fakeAzure();
    const azure = createAzureService({ http, az: () => null, pat: () => FAKE_PAT });
    const before = await azure.cardStatus!(fake.org, 101);
    await azure.setCardParent!(fake.org, 101, 30, before.rev);
    const sent = fake.calls.filter((call) => call.method === 'PATCH').at(-1);
    const body = JSON.parse(sent?.body ?? '[]') as Array<{ op: string; path: string; value?: { rel?: string; url?: string } }>;
    expect(body[0]).toEqual({ op: 'test', path: '/rev', value: before.rev });
    expect(body.at(-1)).toMatchObject({ op: 'add', path: '/relations/-', value: { rel: 'System.LinkTypes.Hierarchy-Reverse' } });
    expect(body.at(-1)?.value?.url).toMatch(/\/_apis\/wit\/workItems\/30$/);
    expect((await azure.cardStatus!(fake.org, 101)).parentId).toBe(30);
    // Lido numa revisão que não é mais a de agora: nada muda.
    await expect(azure.setCardParent!(fake.org, 101, 20, before.rev)).rejects.toMatchObject({ name: 'CardChangedError' });
  });

  it('escreve um comentário, e muda o que escreveu', async () => {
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

describe('Azure DevOps: pull requests e pipelines', () => {
  it('abre o pull request ligado ao card, liga o "juntar sozinho" e nunca abre dois', async () => {
    const fake = await fakeAzure();
    const azure = createAzureService({ http, az: () => null, pat: () => FAKE_PAT });
    const input = { source: 'fix/101-20261125', target: 'develop', title: '#101 Boleto', description: 'Corrige.', workItemId: 101, autoComplete: true };
    const pr = await azure.createPullRequest!(fake.org, 'Pagamentos', 'pagamentos-api', input);
    expect(pr.url).toMatch(new RegExp(`/Pagamentos/_git/pagamentos-api/pullrequest/${pr.id}$`));
    const opened = fake.calls.find((call) => call.method === 'POST' && call.path.endsWith('/pullrequests'));
    expect(JSON.parse(opened!.body!)).toMatchObject({ sourceRefName: 'refs/heads/fix/101-20261125', targetRefName: 'refs/heads/develop', workItemRefs: [{ id: '101' }] });
    const auto = fake.calls.find((call) => call.method === 'PATCH' && call.path.endsWith(`/pullrequests/${pr.id}`));
    expect(JSON.parse(auto!.body!)).toMatchObject({ autoCompleteSetBy: { id: 'u-1' }, completionOptions: { deleteSourceBranch: false } });
    // De novo: o mesmo.
    expect((await azure.createPullRequest!(fake.org, 'Pagamentos', 'pagamentos-api', input)).id).toBe(pr.id);
    expect(fake.calls.filter((call) => call.method === 'POST' && call.path.endsWith('/pullrequests'))).toHaveLength(1);
    // Com o "juntar sozinho", ele entra.
    expect(await azure.pullRequestStatus!(fake.org, 'Pagamentos', 'pagamentos-api', pr.id)).toBe('completed');
  });

  it('vota num pull request como o botão do Azure, mantém o "obrigatório" e devolve a recusa nas palavras dele', async () => {
    const fake = await fakeAzure();
    const azure = createAzureService({ http, az: () => null, pat: () => FAKE_PAT });
    const pr = await azure.createPullRequest!(fake.org, 'Pagamentos', 'pagamentos-api', { source: 'feature/x', target: 'develop', title: 'X', description: 'x', autoComplete: false });
    await azure.voteOnPullRequest!(fake.org, { project: 'Pagamentos', repository: 'pagamentos-api', pullRequestId: pr.id, vote: 10, required: true });
    const vote = fake.calls.find((call) => call.method === 'PUT');
    expect(vote!.path).toBe(`/empresa-exemplo/Pagamentos/_apis/git/repositories/pagamentos-api/pullrequests/${pr.id}/reviewers/u-1`);
    expect(JSON.parse(vote!.body!)).toEqual({ vote: 10, isRequired: true });
    // Tirar o voto, sem ser obrigatório: só o voto vai.
    await azure.voteOnPullRequest!(fake.org, { project: 'Pagamentos', repository: 'pagamentos-api', pullRequestId: pr.id, vote: 0 });
    expect(JSON.parse(fake.calls.filter((call) => call.method === 'PUT')[1]!.body!)).toEqual({ vote: 0 });

    // Um pull request que já foi juntado: o Azure diz não, e o que ele disse chega.
    const merged = await azure.createPullRequest!(fake.org, 'Pagamentos', 'pagamentos-api', { source: 'feature/y', target: 'develop', title: 'Y', description: 'y', autoComplete: true });
    await azure.pullRequestStatus!(fake.org, 'Pagamentos', 'pagamentos-api', merged.id);
    await expect(azure.voteOnPullRequest!(fake.org, { project: 'Pagamentos', repository: 'pagamentos-api', pullRequestId: merged.id, vote: 10 })).rejects.toMatchObject({
      name: 'VoteRefusedError',
      reason: 'TF401181: The pull request cannot be edited due to its state.',
      gone: false,
    });
    // Um que não existe: sumiu.
    await expect(azure.voteOnPullRequest!(fake.org, { project: 'Pagamentos', repository: 'pagamentos-api', pullRequestId: 9999, vote: 10 })).rejects.toMatchObject({ name: 'VoteRefusedError', gone: true });
  });

  it('abre sem juntar sozinho para a revisão da IA, comenta numa conversa do pull request e liga o "juntar sozinho" depois', async () => {
    const fake = await fakeAzure();
    const azure = createAzureService({ http, az: () => null, pat: () => FAKE_PAT });
    const pr = await azure.createPullRequest!(fake.org, 'Pagamentos', 'pagamentos-api', { source: 'fix/7', target: 'develop', title: '#7', description: 'x', autoComplete: false });
    expect(fake.calls.some((call) => call.method === 'PATCH' && call.path.endsWith(`/pullrequests/${pr.id}`))).toBe(false);
    expect(await azure.pullRequestStatus!(fake.org, 'Pagamentos', 'pagamentos-api', pr.id)).toBe('active');

    const threadId = await azure.pullRequestThread!(fake.org, 'Pagamentos', 'pagamentos-api', pr.id, { text: '### ⛔ Revisão da IA', status: 'active' });
    const opened = fake.calls.find((call) => call.method === 'POST' && call.path.endsWith(`/pullrequests/${pr.id}/threads`));
    expect(JSON.parse(opened!.body!)).toEqual({ comments: [{ parentCommentId: 0, content: '### ⛔ Revisão da IA', commentType: 1 }], status: 'active' });

    expect(await azure.pullRequestThread!(fake.org, 'Pagamentos', 'pagamentos-api', pr.id, { threadId, text: 'Sobe mesmo assim.', status: 'wontFix' })).toBe(threadId);
    const reply = fake.calls.find((call) => call.method === 'POST' && call.path.endsWith(`/threads/${threadId}/comments`));
    expect(JSON.parse(reply!.body!)).toMatchObject({ parentCommentId: 1, content: 'Sobe mesmo assim.' });
    const status = fake.calls.find((call) => call.method === 'PATCH' && call.path.endsWith(`/threads/${threadId}`));
    expect(JSON.parse(status!.body!)).toEqual({ status: 'wontFix' });

    await azure.setAutoComplete!(fake.org, 'Pagamentos', 'pagamentos-api', pr.id);
    expect(await azure.pullRequestStatus!(fake.org, 'Pagamentos', 'pagamentos-api', pr.id)).toBe('completed');
  });

  it('acha as pipelines com o repositório de cada uma, lê os stages e roda pulando o que foi pedido', async () => {
    const fake = await fakeAzure();
    const azure = createAzureService({ http, az: () => null, pat: () => FAKE_PAT });
    const pipelines = await azure.pipelines!(fake.org, 'Pagamentos');
    expect(pipelines.map((each) => [each.name, each.repository])).toEqual([
      ['pagamentos-api-ci', 'pagamentos-api'],
      ['pagamentos-web-ci', 'pagamentos-web'],
    ]);
    const stages = await azure.pipelineStages!(fake.org, 'Pagamentos', pipelines[0]!.id, 'develop');
    expect(stages).toEqual([{ name: 'Build' }, { name: 'DeployDev', displayName: 'Deploy DEV' }, { name: 'DeployPrd', displayName: 'Deploy Produção' }]);
    const preview = fake.calls.find((call) => call.path.endsWith('/preview'));
    expect(JSON.parse(preview!.body!)).toEqual({ previewRun: true, resources: { repositories: { self: { refName: 'refs/heads/develop' } } } });

    const run = await azure.runPipeline!(fake.org, 'Pagamentos', pipelines[0]!.id, { branch: 'develop', stagesToSkip: ['DeployPrd'] });
    const asked = fake.calls.find((call) => call.method === 'POST' && call.path.endsWith('/runs'));
    expect(JSON.parse(asked!.body!)).toEqual({ resources: { repositories: { self: { refName: 'refs/heads/develop' } } }, stagesToSkip: ['DeployPrd'] });
    const state = await azure.pipelineRun!(fake.org, 'Pagamentos', run.id);
    expect(state).toMatchObject({ status: 'succeeded', stages: { Build: 'done', DeployDev: 'done', DeployPrd: 'skipped' } });
  });
});

describe('anexo no card', () => {
  it('envia o arquivo como bytes e liga ao card como anexo, com o comentário', async () => {
    const calls: Array<{ url: string; method: string; type: string | null; body: unknown }> = [];
    const answer = (data: unknown): Response => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
    const stub = createHttp({
      fetch: async (url, init) => {
        const headers = new Headers(init?.headers);
        calls.push({ url: String(url), method: init?.method ?? 'GET', type: headers.get('content-type'), body: init?.body });
        return String(url).includes('/attachments') ? answer({ id: 'a1', url: 'https://dev.azure.com/empresa/_apis/wit/attachments/a1' }) : answer({ id: 101, rev: 4 });
      },
      sleep: async () => undefined,
    });
    const azure = createAzureService({ http: stub, az: () => null, pat: () => FAKE_PAT });
    const data = new Uint8Array([0x50, 0x4b, 3, 4]);
    const sent = await azure.attachFile!('https://dev.azure.com/empresa', 'Pagamentos', 101, { name: 'roteiro de teste.xlsx', data, comment: 'Roteiro' });
    expect(sent.url).toBe('https://dev.azure.com/empresa/_apis/wit/attachments/a1');
    expect(calls[0]).toMatchObject({ method: 'POST', type: 'application/octet-stream', body: data });
    expect(calls[0]!.url).toContain('/Pagamentos/_apis/wit/attachments?fileName=roteiro%20de%20teste.xlsx');
    expect(calls[1]).toMatchObject({ method: 'PATCH', type: 'application/json-patch+json' });
    expect(JSON.parse(String(calls[1]!.body))).toEqual([
      { op: 'add', path: '/relations/-', value: { rel: 'AttachedFile', url: sent.url, attributes: { comment: 'Roteiro' } } },
    ]);
  });
});

describe('Azure DevOps: o time e os avisos de homologação', () => {
  it('lê as branches recentes de cada um, o que mudam desde produção, os pull requests e as pipelines', async () => {
    const fake = await fakeAzure();
    const azure = createAzureService({ http, az: () => null, pat: () => FAKE_PAT });
    const since = '2026-11-27T00:00:00.000Z';
    const found = await azure.teamBranches!(fake.org, 'Pagamentos', 'pagamentos-api', { base: 'main', since, known: {} });
    // Sem a própria produção, sem a branch velha; a de quem está conectado vem marcada.
    expect(found.map((branch) => [branch.branch, branch.author, branch.mine ?? false, branch.lastCommit])).toEqual([
      ['develop', 'Bot', false, 'Merge PR 7'],
      ['feature/juros', 'Bruno Lima', false, 'Juros por dia'],
      ['feature/minha', 'Ana Souza', true, 'Minha mudança'],
    ]);
    expect(found.find((branch) => branch.branch === 'feature/juros')?.files).toEqual(['src/Juros.cs', 'src/Multa.cs']);
    const diffs = fake.calls.filter((call) => call.path.endsWith('/diffs/commits'));
    expect(new URLSearchParams(diffs[0]?.query).get('baseVersion')).toBe('main');

    // Um commit já conhecido não é lido de novo.
    await azure.teamBranches!(fake.org, 'Pagamentos', 'pagamentos-api', { base: 'main', since, known: { 'feature/juros': { commit: 'j1', files: ['src/Juros.cs'] } } });
    expect(fake.calls.filter((call) => call.path.endsWith('/diffs/commits'))).toHaveLength(diffs.length + 2);

    const prs = await azure.teamPullRequests!(fake.org, 'Pagamentos', since);
    expect(prs.map((pr) => [pr.id, pr.status, pr.target])).toEqual([
      [7, 'completed', 'develop'],
      [8, 'active', 'homologation'],
    ]);
    const builds = await azure.teamBuilds!(fake.org, 'Pagamentos', since);
    expect(builds.map((build) => [build.branch, build.status])).toEqual([
      ['feature/juros', 'running'],
      ['feature/juros', 'failed'],
    ]);
  });

  it('marca um aviso num card com a etiqueta, lê de volta e encerra fechando o card', async () => {
    const fake = await fakeAzure();
    const azure = createAzureService({ http, az: () => null, pat: () => FAKE_PAT });
    const input = { start: '2026-12-12T17:00:00.000Z', end: '2026-12-12T21:00:00.000Z', reason: 'Sprint 42 com o cliente' };
    const notice = await azure.createHomologNotice!(fake.org, 'Pagamentos', input);
    expect(notice).toMatchObject({ project: 'Pagamentos', ...input, by: 'Ana Souza', type: 'Issue' });
    const sent = JSON.parse(fake.calls.find((call) => call.method === 'POST' && call.path.endsWith('/$Issue'))?.body ?? '[]') as Array<{ path: string; value: string }>;
    expect(sent.find((field) => field.path === '/fields/System.Tags')?.value).toBe('Maestro: aviso de homologação');
    expect(sent.find((field) => field.path === '/fields/System.Title')?.value).toBe('Homologação: não subir nada de 12/12 14:00 até 12/12 18:00');

    const read = await azure.homologNotices!(fake.org, 'Pagamentos');
    expect(read).toEqual([expect.objectContaining({ id: notice.id, start: input.start, end: input.end, reason: input.reason, by: 'Ana Souza' })]);
    expect(read[0]?.ended).toBeUndefined();

    await azure.endHomologNotice!(fake.org, 'Pagamentos', notice.cardId, 'Encerrado');
    expect((await azure.homologNotices!(fake.org, 'Pagamentos'))[0]?.ended).toBe(true);
  });
});
