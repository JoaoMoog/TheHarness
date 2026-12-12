import { mkdir, mkdtemp, readFile, realpath, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ConnectionStep } from '@shared/domain/model';
import { ConnectError, PrevalidationError } from '@shared/application/ports';
import type { OrganizeInput, PrevalidationInput } from '@shared/application/ports';
import { bedrockCatalog, bedrockProblem, createBedrockService, creditsOf, methodOf, modelName } from '../../src/main/adapters/ai/bedrock';
import type { BedrockSettings, MessageLike, MessagesLike } from '../../src/main/adapters/ai/bedrock';
import { createCodeTools, globToRegExp } from '../../src/main/adapters/ai/code-tools';

const SETTINGS: BedrockSettings = { region: 'us-east-1', model: 'anthropic.claude-opus-5-5', profile: 'empresa-dev' };

/** Um Bedrock de mentira: responde em ordem o que o teste mandou, e guarda o que foi pedido. */
function scripted(replies: Array<MessageLike | Error>) {
  const asked: Array<Record<string, unknown>> = [];
  const used: BedrockSettings[] = [];
  const client: MessagesLike = {
    async create(body) {
      // O pedido como estava naquela hora: a lista de mensagens continua crescendo depois.
      asked.push(JSON.parse(JSON.stringify(body)) as Record<string, unknown>);
      const next = replies.shift();
      if (!next) throw new Error('no more replies');
      if (next instanceof Error) throw next;
      return next;
    },
  };
  const service = createBedrockService({
    settings: () => SETTINGS,
    makeClient: (settings) => {
      used.push(settings);
      return client;
    },
  });
  return { service, asked, used };
}

const text = (value: string, usage = { input_tokens: 1000, output_tokens: 100 }): MessageLike => ({
  stop_reason: 'end_turn',
  content: [{ type: 'text', text: value }],
  usage,
});

const ANSWER = JSON.stringify({
  understanding: 'Mudar o limite do PIX noturno.',
  size: 'small',
  sizeWhy: 'Um arquivo só.',
  confidence: 'high',
  findings: [{ section: 'where', text: 'O limite fica no serviço de limites.', repository: 'portal-api', path: 'src/Limites.cs' }],
  usedNoteIds: [],
  remember: [],
});

async function repository(): Promise<{ root: string; outside: string }> {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'bedrock-')));
  const root = join(base, 'portal-api');
  await mkdir(join(root, 'src'), { recursive: true });
  await mkdir(join(root, 'node_modules', 'lixo'), { recursive: true });
  await writeFile(join(root, 'src', 'Limites.cs'), 'class Limites {\n  decimal Noturno = 1000m;\n}\n');
  await writeFile(join(root, 'node_modules', 'lixo', 'Limites.cs'), 'decimal Noturno = 0;');
  const outside = join(base, 'segredos.txt');
  await writeFile(outside, 'senha=123');
  return { root, outside };
}

function prevalidationInput(root: string): PrevalidationInput {
  return {
    task: { title: 'Limite do PIX', summary: 'Aumentar o limite noturno.', acceptance: [], followUps: [] },
    repositories: [{ name: 'portal-api', path: root }],
    notes: [],
    remember: false,
    model: 'auto',
    maxCredits: 50,
  };
}

describe('créditos do Bedrock', () => {
  it('cobra pelo preço do modelo, 1 crédito por centavo de dólar', () => {
    // 1 milhão de tokens de entrada no Opus 5.5 custa US$ 4: 400 créditos.
    expect(creditsOf('anthropic.claude-opus-5-5', { input_tokens: 1_000_000, output_tokens: 0 })).toBeCloseTo(400);
    expect(creditsOf('anthropic.claude-sonnet-5', { input_tokens: 0, output_tokens: 1_000_000 })).toBeCloseTo(1000);
    // O que vem do cache custa um décimo.
    expect(creditsOf('anthropic.claude-opus-5-5', { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1_000_000 })).toBeCloseTo(40);
  });

  it('diz o nome do modelo e como entrou', () => {
    expect(modelName('anthropic.claude-opus-5-5')).toBe('Claude Opus 5.5');
    expect(modelName('anthropic.claude-sonnet-5')).toBe('Claude Sonnet 5');
    expect(methodOf({ region: 'x', model: 'y', apiKey: 'k' })).toBe('aws-api-key');
    expect(methodOf({ region: 'x', model: 'y', accessKeyId: 'a', secretAccessKey: 'b' })).toBe('aws-keys');
    expect(methodOf({ region: 'x', model: 'y' })).toBe('aws-profile');
  });
});

describe('problemas do Bedrock', () => {
  it('separa a entrada na AWS, o acesso ao modelo e a rede', () => {
    expect(bedrockProblem(Object.assign(new Error('no'), { status: 401 })).kind).toBe('aws-credentials');
    expect(bedrockProblem(Object.assign(new Error('The security token included in the request is expired'), { status: 403 })).kind).toBe('aws-credentials');
    expect(bedrockProblem(Object.assign(new Error('not authorized to perform bedrock-mantle:CreateInference'), { status: 403 })).kind).toBe('bedrock-no-access');
    expect(bedrockProblem(Object.assign(new Error('model not found'), { status: 404 })).kind).toBe('bedrock-model');
    expect(bedrockProblem(Object.assign(new Error('Could not load credentials from any providers'), { name: 'CredentialsProviderError' })).kind).toBe('aws-credentials');
    expect(bedrockProblem(new Error('getaddrinfo ENOTFOUND bedrock-mantle.us-east-1.api.aws')).kind).toBe('offline');
  });
});

describe('Bedrock como IA do app', () => {
  it('entra com um pedido pequeno e diz o modelo e a região', async () => {
    const { service } = scripted([text('{"ok": true}')]);
    const steps: ConnectionStep[] = [];
    const signedIn = await service.signIn({ step: (step) => steps.push(step), signal: new AbortController().signal });
    expect(signedIn).toEqual({ account: 'empresa-dev (us-east-1)', method: 'aws-profile', detail: 'Claude Opus 5.5 · us-east-1' });
    expect(steps).toEqual([{ kind: 'starting' }]);
  });

  it('uma entrada recusada vira um problema que a pessoa sabe consertar', async () => {
    const { service } = scripted([Object.assign(new Error('expired'), { status: 401 })]);
    await expect(service.signIn({ step: () => undefined, signal: new AbortController().signal })).rejects.toMatchObject({ kind: 'aws-credentials' });
  });

  it('organiza um pedido com resposta estrita, no modelo de Administração', async () => {
    const { service, asked } = scripted([text('{"kind":"not-a-request"}')]);
    const input = { model: 'auto' } as unknown as OrganizeInput;
    const answer = await service.organize({ ...input, request: { text: 'Obrigado!', receivedAt: '2026-11-30T10:00:00Z' }, today: { date: '2026-11-30', weekday: 'segunda' }, systems: [], openTasks: [], notes: [], remember: false }, new AbortController().signal);
    expect(answer.answer).toBe('{"kind":"not-a-request"}');
    expect(answer.model).toBe('anthropic.claude-opus-5-5');
    expect(asked[0]?.['model']).toBe('anthropic.claude-opus-5-5');
    expect((asked[0]?.['output_config'] as { format: { type: string } }).format.type).toBe('json_schema');
    // Sem ferramentas: um pedido é só dado.
    expect(asked[0]?.['tools']).toBeUndefined();
  });

  it('pré-valida lendo o código com as ferramentas de leitura', async () => {
    const { root } = await repository();
    const { service, asked } = scripted([
      {
        stop_reason: 'tool_use',
        content: [{ type: 'tool_use', id: 't1', name: 'view', input: { path: 'src/Limites.cs' } }],
        usage: { input_tokens: 2000, output_tokens: 50 },
      },
      text(ANSWER),
    ]);
    const progress: string[] = [];
    const answer = await service.prevalidate(prevalidationInput(root), (said) => progress.push(said), new AbortController().signal);
    expect(answer.understanding).toBe('Mudar o limite do PIX noturno.');
    expect(answer.findings[0]).toMatchObject({ section: 'where', repository: 'portal-api', path: 'src/Limites.cs' });
    expect(answer.credits).toBeGreaterThan(0);
    expect(progress).toEqual(['Lendo portal-api/src/Limites.cs…']);
    // A IA recebeu o arquivo de verdade, com o número das linhas.
    const second = asked[1]?.['messages'] as Array<{ role: string; content: unknown }>;
    const results = second.at(-1)?.content as Array<{ type: string; content: string; is_error?: boolean }>;
    expect(results[0]?.content).toContain('2\t  decimal Noturno = 1000m;');
    expect(results[0]?.is_error).toBeUndefined();
    // Só as três ferramentas de leitura são oferecidas.
    expect((asked[0]?.['tools'] as Array<{ name: string }>).map((tool) => tool.name)).toEqual(['view', 'grep', 'glob']);
  });

  it('nunca lê fora dos repositórios da tarefa', async () => {
    const { root, outside } = await repository();
    const { service, asked } = scripted([
      { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'view', input: { path: outside } }], usage: { input_tokens: 10, output_tokens: 10 } },
      { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't2', name: 'view', input: { path: '../segredos.txt' } }], usage: { input_tokens: 10, output_tokens: 10 } },
      text(ANSWER),
    ]);
    await service.prevalidate(prevalidationInput(root), () => undefined, new AbortController().signal);
    for (const index of [1, 2]) {
      const messages = asked[index]?.['messages'] as Array<{ content: unknown }>;
      const result = (messages.at(-1)?.content as Array<{ content: string; is_error?: boolean }>)[0];
      expect(result?.is_error).toBe(true);
      expect(result?.content).not.toContain('senha');
    }
  });

  it('para quando a leitura passa do teto de créditos', async () => {
    const { root } = await repository();
    const { service } = scripted([
      { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'glob', input: { pattern: '**/*.cs' } }], usage: { input_tokens: 200_000, output_tokens: 0 } },
    ]);
    const input = { ...prevalidationInput(root), maxCredits: 30 };
    const failure = await service.prevalidate(input, () => undefined, new AbortController().signal).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(PrevalidationError);
    expect(failure).toMatchObject({ kind: 'over-limit' });
    expect((failure as PrevalidationError).credits).toBeCloseTo(80);
  });

  it('uma resposta que não é o JSON pedido não vira pré-validação', async () => {
    const { root } = await repository();
    const { service } = scripted([text('Não sei.')]);
    await expect(service.prevalidate(prevalidationInput(root), () => undefined, new AbortController().signal)).rejects.toMatchObject({ kind: 'unreadable-answer' });
  });

  it('uma falha de rede no meio diz que estava sem rede', async () => {
    const { root } = await repository();
    const { service } = scripted([new Error('fetch failed: ECONNRESET')]);
    await expect(service.prevalidate(prevalidationInput(root), () => undefined, new AbortController().signal)).rejects.toBeInstanceOf(ConnectError);
  });
});

describe('ferramentas de leitura', () => {
  it('acha arquivos pelo nome e texto dentro deles, sem olhar as dependências', async () => {
    const { root } = await repository();
    const tools = await createCodeTools([root]);
    const listed = await tools.run('glob', { pattern: '**/*.cs' });
    expect(listed.text).toContain('portal-api/src/Limites.cs');
    expect(listed.text).not.toContain('node_modules');
    const found = await tools.run('grep', { pattern: 'noturno', glob: '*.cs' });
    expect(found.text).toMatch(/portal-api\/src\/Limites\.cs:2: decimal Noturno = 1000m;/);
    expect(found.text).not.toContain('node_modules');
    const folder = await tools.run('view', { path: '.' });
    expect(folder.text.split('\n')).toEqual(['src/']);
  });

  it('não segue um link que leva para fora', async () => {
    const { root, outside } = await repository();
    await symlink(outside, join(root, 'src', 'atalho.txt')).catch(() => undefined);
    const tools = await createCodeTools([root]);
    const seen = await tools.run('view', { path: 'src/atalho.txt' });
    expect(seen.text).not.toContain('senha');
    const found = await tools.run('grep', { pattern: 'senha' });
    expect(found.text).toBe('Nada encontrado.');
  });

  it('entende os padrões de sempre', () => {
    expect(globToRegExp('**/*.cs').test('src/a/Limites.cs')).toBe(true);
    expect(globToRegExp('**/*.cs').test('Limites.cs')).toBe(true);
    expect(globToRegExp('*.cs').test('src/Limites.cs')).toBe(true);
    expect(globToRegExp('src/*.cs').test('src/a/Limites.cs')).toBe(false);
    expect(globToRegExp('src/**').test('src/a/b.ts')).toBe(true);
  });
});

describe('o agente que corrige', () => {
  it('muda arquivos só dentro da pasta da correção, nunca fora nem no .git, e só quando pode escrever', async () => {
    const { root, outside } = await repository();
    await mkdir(join(root, '.git'), { recursive: true });
    const reading = await createCodeTools([root]);
    expect((await reading.run('create_file', { path: 'src/Novo.cs', content: 'x' })).isError).toBe(true);

    const tools = await createCodeTools([root], { writable: true });
    const edited = await tools.run('edit_file', { path: 'src/Limites.cs', old_text: 'decimal Noturno = 1000m;', new_text: 'decimal Noturno = 2000m;' });
    expect(edited).toMatchObject({ isError: false, wrote: true });
    expect(await readFile(join(root, 'src', 'Limites.cs'), 'utf8')).toContain('2000m');
    expect((await tools.run('edit_file', { path: 'src/Limites.cs', old_text: 'não está lá', new_text: 'x' })).isError).toBe(true);
    expect((await tools.run('create_file', { path: 'src/Limites.cs', content: 'x' })).isError).toBe(true);
    expect((await tools.run('create_file', { path: 'tests/LimitesTests.cs', content: 'class T {}' })).isError).toBe(false);
    expect((await tools.run('create_file', { path: outside + '.novo', content: 'x' })).isError).toBe(true);
    expect((await tools.run('create_file', { path: '../fora.txt', content: 'x' })).isError).toBe(true);
    expect((await tools.run('create_file', { path: '.git/hooks/pre-commit', content: 'x' })).isError).toBe(true);
    expect(tools.changed().map((path) => path.slice(root.length + 1).replace(/\\/g, '/')).sort()).toEqual(['src/Limites.cs', 'tests/LimitesTests.cs']);
  });

  it('a IA do Bedrock recebe as ferramentas de escrita e responde o resumo', async () => {
    const { root } = await repository();
    const { service, asked } = scripted([
      {
        stop_reason: 'tool_use',
        content: [{ type: 'tool_use', id: 't1', name: 'edit_file', input: { path: 'src/Limites.cs', old_text: '1000m', new_text: '1500m' } }],
        usage: { input_tokens: 2000, output_tokens: 50 },
      },
      text(JSON.stringify({ summary: 'Subi o limite noturno.', check: ['Um PIX de 1.200 à noite passa.'] })),
    ]);
    const progress: string[] = [];
    const answer = await service.fix!({ ...prevalidationInput(root), remember: undefined } as never, (said) => progress.push(said), new AbortController().signal);
    expect(answer).toMatchObject({ summary: 'Subi o limite noturno.', check: ['Um PIX de 1.200 à noite passa.'] });
    expect((asked[0]?.['tools'] as Array<{ name: string }>).map((tool) => tool.name)).toEqual(['view', 'grep', 'glob', 'edit_file', 'create_file']);
    expect(progress).toContain('Mudando portal-api/src/Limites.cs…');
    expect(await readFile(join(root, 'src', 'Limites.cs'), 'utf8')).toContain('1500m');
  });
});

describe('Bedrock: os modelos de cada agente', () => {
  it('a lista do bedrock-mantle fica só com os Claude, do mais barato ao mais caro, com o preço da tabela e o raciocínio', () => {
    const listed = bedrockCatalog(['openai.gpt-oss-120b', 'anthropic.claude-opus-5-5', 'anthropic.claude-haiku-5-5', 'anthropic.claude-sonnet-5', 'anthropic.claude-opus-5-5', 'meta.llama4']);
    expect(listed.map((model) => [model.id, model.strength])).toEqual([
      ['anthropic.claude-haiku-5-5', 'light'],
      ['anthropic.claude-sonnet-5', 'balanced'],
      ['anthropic.claude-opus-5-5', 'strong'],
    ]);
    expect(listed[0]).toMatchObject({ name: 'Claude Haiku 5.5', dollars: { input: 0.1, output: 0.5 }, efforts: ['low', 'medium', 'high'] });
  });

  it('lista pela região de agora e pede com o modelo e o raciocínio do agente', async () => {
    const asked: Array<Record<string, unknown>> = [];
    const regions: string[] = [];
    const service = createBedrockService({
      settings: () => SETTINGS,
      listModelIds: async (settings) => (regions.push(settings.region), ['anthropic.claude-haiku-5-5']),
      makeClient: () => ({
        async create(body) {
          asked.push(body);
          return text('{"kind":"not-a-request"}');
        },
      }),
    });
    await expect(service.listModels!()).resolves.toHaveLength(1);
    expect(regions).toEqual(['us-east-1']);
    const input = { model: 'anthropic.claude-haiku-5-5#effort=medium' } as unknown as OrganizeInput;
    const answer = await service.organize({ ...input, request: { text: 'Obrigado!', receivedAt: '2026-11-30T10:00:00Z' }, today: { date: '2026-11-30', weekday: 'segunda' }, systems: [], openTasks: [], notes: [], remember: false }, new AbortController().signal);
    expect(asked[0]?.['model']).toBe('anthropic.claude-haiku-5-5');
    expect((asked[0]?.['output_config'] as { effort?: string }).effort).toBe('medium');
    // O custo da tarefa sai do preço do modelo que de fato respondeu.
    expect(answer.model).toBe('anthropic.claude-haiku-5-5');
    expect(answer.credits).toBeCloseTo(creditsOf('anthropic.claude-haiku-5-5', { input_tokens: 1000, output_tokens: 100 }));
  });
});

describe('o Datadog nos agentes do Bedrock', () => {
  it('a pré-validação recebe as ferramentas de leitura do Datadog e o app as chama', async () => {
    const { root } = await repository();
    const asked: Array<Record<string, unknown>> = [];
    const replies: MessageLike[] = [
      { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'd1', name: 'search_datadog_logs', input: { query: 'status:error' } }], usage: { input_tokens: 1000, output_tokens: 20 } },
      text(ANSWER),
    ];
    const calls: unknown[] = [];
    const service = createBedrockService({
      settings: () => SETTINGS,
      makeClient: () => ({
        async create(body) {
          asked.push(JSON.parse(JSON.stringify(body)) as Record<string, unknown>);
          return replies.shift()!;
        },
      }),
      externalTools: async () => [
        {
          name: 'search_datadog_logs',
          description: 'Searches logs',
          input_schema: { type: 'object', properties: { query: { type: 'string' } } },
          source: 'datadog',
          run: async (args) => {
            calls.push(args);
            return { text: 'ERROR NullReference em Juros.cs:58', isError: false };
          },
        },
      ],
    });
    const progress: string[] = [];
    await service.prevalidate(prevalidationInput(root), (said) => progress.push(said), new AbortController().signal);
    expect((asked[0]?.['tools'] as Array<{ name: string }>).map((tool) => tool.name)).toEqual(['view', 'grep', 'glob', 'search_datadog_logs']);
    expect(String((asked[0]?.['messages'] as Array<{ content: string }>)[0]?.content)).toContain('Datadog de produção');
    expect(calls).toEqual([{ query: 'status:error' }]);
    expect(progress).toEqual(['Consultando o Datadog…']);
    const results = (asked[1]?.['messages'] as Array<{ content: unknown }>).at(-1)?.content as Array<{ content: string }>;
    expect(results[0]?.content).toBe('ERROR NullReference em Juros.cs:58');
  });
});
