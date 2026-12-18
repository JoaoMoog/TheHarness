import { afterEach, describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { BrainNote, Task } from '@shared/domain/model';
import { emptyState, toSnapshot } from '@shared/application/persisted';
import { answerRead, findTask, READ_TOOLS } from '@shared/domain/mcp/read-tools';
import { CARD_APP_URI, cardAppHtml, cardFacts, taskDeepLink, taskOfDeepLink } from '@shared/domain/mcp/card-app';
import { allowedOrigin, createMcpServer, handleRpc, sameToken, vsCodeConfig } from '../../src/main/adapters/mcp/server';
import type { McpServer } from '../../src/main/adapters/mcp/server';

const AT = '2026-12-13T12:00:00.000Z';

function task(id: string, extra: Partial<Task> = {}): Task {
  const base = toSnapshot(emptyState());
  void base;
  return {
    id,
    title: 'Extrato em PDF sem o total',
    summary: 'O PDF do extrato precisa mostrar o total do mês.',
    acceptance: ['O total aparece no rodapé'],
    priority: 2,
    stage: 'doing',
    lastActivityAt: AT,
    repositories: [],
    review: { status: 'none' },
    promotions: {},
    clientValidation: 'none',
    documents: [],
    history: [],
    ...extra,
  } as unknown as Task;
}

const note: BrainNote = {
  id: 'nt-1',
  text: 'O extrato em PDF é montado no ExtratoService, que soma os lançamentos do mês.',
  kind: 'where',
  systemId: 'portal',
  repositoryIds: [],
  paths: ['src/Extrato/ExtratoService.cs'],
  source: { kind: 'taught' },
  trust: 'high',
  status: 'active',
  createdAt: AT,
  updatedAt: AT,
  uses: 0,
};

function picture(): Snapshot {
  const base = toSnapshot(emptyState());
  return {
    ...base,
    systems: [{ id: 'portal', name: 'Portal do Cliente', repositoryIds: [] } as unknown as Snapshot['systems'][number]],
    tasks: [task('t-1', { cardId: 123, systemId: 'portal', requestedBy: 'Marina' }), task('t-2', { title: 'Tela de login lenta', stage: 'done' })],
    brain: [note, { ...note, id: 'nt-2', text: 'A senha do banco é password=Segredo123 e fica no cofre.', status: 'active' }],
    releases: [{ id: 'r-1', name: 'release/2026-12-15-1400', createdAt: AT, scheduledFor: '2026-12-15T17:00:00.000Z', status: 'scheduled', taskIds: ['t-1'], branches: [] } as unknown as Snapshot['releases'][number]],
  };
}

describe('o Maestro respondendo ao Copilot do VS Code (só leitura)', () => {
  it('as ferramentas são só de leitura e respondem do que o Maestro já sabe', () => {
    expect(READ_TOOLS.map((tool) => tool.name)).toEqual(['minhas_tarefas', 'ver_tarefa', 'card_atual', 'o_que_sobe', 'buscar_no_cerebro']);
    const snapshot = picture();
    expect(answerRead(snapshot, 'minhas_tarefas', {})!.text).toContain('#123 Extrato em PDF sem o total (Fazendo · Portal do Cliente)');
    expect(answerRead(snapshot, 'minhas_tarefas', {})!.text).not.toContain('Tela de login');
    const shown = answerRead(snapshot, 'ver_tarefa', { tarefa: '#123' })!;
    expect(shown.text).toContain('## Critérios de aceite');
    expect(shown.text).toContain('## O que falta para ficar pronta');
    expect(shown.text).toContain('## Subida');
    expect(answerRead(snapshot, 'ver_tarefa', { tarefa: '999' })).toMatchObject({ isError: true });
    expect(answerRead(snapshot, 'card_atual', { tarefa: '#123' })!.text).toContain('Extrato em PDF sem o total');
    expect(answerRead(snapshot, 'o_que_sobe', {})!.text).toContain('release/2026-12-15-1400');
    const found = answerRead(snapshot, 'buscar_no_cerebro', { texto: 'extrato pdf total' })!.text;
    expect(found).toContain('ExtratoService');
    expect(answerRead(snapshot, 'buscar_no_cerebro', { texto: 'senha do banco' })!.text).not.toContain('Segredo123');
    expect(answerRead(snapshot, 'minhas_tarefas', { sistema: 'Financeiro' })).toMatchObject({ isError: true });
    expect(answerRead(snapshot, 'apagar_tudo', {})).toBeUndefined();
    expect(findTask(snapshot.tasks, 'login')?.id).toBe('t-2');
  });

  it('fala a versão nova do protocolo (sem sessão) e a de antes (initialize)', () => {
    const snapshot = picture;
    const discover = handleRpc({ jsonrpc: '2.0', id: 1, method: 'server/discover', params: {} }, snapshot)!;
    expect(discover).toMatchObject({ result: { supportedVersions: expect.arrayContaining(['2026-07-28', '2025-11-25']), resultType: 'complete', cacheScope: 'private' } });
    const list = handleRpc({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' } } }, snapshot)!;
    expect((list['result'] as { tools: Array<{ annotations: unknown }> }).tools[0]!.annotations).toEqual({ readOnlyHint: true, openWorldHint: false });
    const call = handleRpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'o_que_sobe', arguments: {}, _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' } } }, snapshot)!;
    expect(call).toMatchObject({ result: { resultType: 'complete', isError: false, content: [{ type: 'text' }] } });

    const init = handleRpc({ jsonrpc: '2.0', id: 4, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {} } }, snapshot)!;
    expect(init).toMatchObject({ result: { protocolVersion: '2025-11-25', capabilities: { tools: {} } } });
    expect(handleRpc({ jsonrpc: '2.0', method: 'notifications/initialized' }, snapshot)).toBeNull();
    const old = handleRpc({ jsonrpc: '2.0', id: 5, method: 'tools/list' }, snapshot, '2025-11-25')!;
    expect(old['result']).not.toHaveProperty('resultType');

    expect(handleRpc({ jsonrpc: '2.0', id: 6, method: 'tools/list', params: { _meta: { 'io.modelcontextprotocol/protocolVersion': '2099-01-01' } } }, snapshot)).toMatchObject({ error: { code: -32022 } });
    expect(handleRpc({ jsonrpc: '2.0', id: 7, method: 'prompts/list' }, snapshot)).toMatchObject({ error: { code: -32601 } });
    expect(handleRpc({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'apagar' } }, snapshot)).toMatchObject({ error: { code: -32602 } });
  });

  it('ver_tarefa vem com o cartão do card (MCP Apps), que só mostra e abre o Maestro na tarefa', () => {
    const snapshot = picture();
    const list = handleRpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, () => snapshot, '2025-11-25')!;
    const tools = (list['result'] as { tools: Array<{ name: string; _meta?: { ui?: { resourceUri?: string } } }> }).tools;
    expect(tools.find((tool) => tool.name === 'ver_tarefa')?._meta?.ui?.resourceUri).toBe(CARD_APP_URI);
    expect(tools.find((tool) => tool.name === 'minhas_tarefas')?._meta).toBeUndefined();

    const resources = handleRpc({ jsonrpc: '2.0', id: 2, method: 'resources/list' }, () => snapshot, '2025-11-25')!;
    expect(resources).toMatchObject({ result: { resources: [{ uri: CARD_APP_URI, mimeType: 'text/html;profile=mcp-app' }] } });
    const read = handleRpc({ jsonrpc: '2.0', id: 3, method: 'resources/read', params: { uri: CARD_APP_URI } }, () => snapshot, '2025-11-25')!;
    const html = (read['result'] as { contents: Array<{ text: string; _meta: unknown }> }).contents[0]!;
    expect(html.text).toContain("'ui/initialize'");
    expect(html.text).toContain("'ui/open-link'");
    expect(html.text).not.toMatch(/<script[^>]+src=/);
    expect(html._meta).toEqual({ ui: { csp: { connectDomains: [], resourceDomains: [] }, prefersBorder: false } });
    expect(handleRpc({ jsonrpc: '2.0', id: 4, method: 'resources/read', params: { uri: 'ui://outra/coisa' } }, () => snapshot)).toMatchObject({ error: { code: -32002 } });

    const call = handleRpc({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'ver_tarefa', arguments: { tarefa: '123' } } }, () => snapshot, '2025-11-25')!;
    expect(call).toMatchObject({ result: { structuredContent: { taskId: 't-1', card: 123, title: 'Extrato em PDF sem o total', system: 'Portal do Cliente', link: 'maestro://tarefa/t-1', release: { name: 'release/2026-12-15-1400' } } } });
    expect(handleRpc({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'o_que_sobe', arguments: {} } }, () => snapshot)!['result']).not.toHaveProperty('structuredContent');
  });

  it('o endereço maestro:// só abre uma tarefa', () => {
    expect(taskDeepLink('t-1')).toBe('maestro://tarefa/t-1');
    expect(taskOfDeepLink('maestro://tarefa/t-1')).toBe('t-1');
    expect(taskOfDeepLink('MAESTRO://tarefa/t-1/')).toBe('t-1');
    expect(taskOfDeepLink('maestro://apagar/t-1')).toBeNull();
    expect(taskOfDeepLink('maestro://tarefa/..%2F..%2Fetc')).toBeNull();
    expect(taskOfDeepLink('https://exemplo.com/tarefa/t-1')).toBeNull();
    const facts = cardFacts(picture(), picture().tasks[0]!);
    expect(facts.environments).toEqual([]);
    expect(cardAppHtml()).toContain('Abrir no Maestro');
  });

  it('só atende com o token e nunca a uma página da web', () => {
    expect(sameToken('abc', 'abc')).toBe(true);
    expect(sameToken('abd', 'abc')).toBe(false);
    expect(sameToken(undefined, 'abc')).toBe(false);
    expect(allowedOrigin(undefined)).toBe(true);
    expect(allowedOrigin('vscode-file://vscode-app')).toBe(true);
    expect(allowedOrigin('http://localhost:5173')).toBe(true);
    expect(allowedOrigin('https://site-malicioso.com')).toBe(false);
    expect(JSON.parse(vsCodeConfig('http://127.0.0.1:47615/mcp', 'tok'))).toEqual({ servers: { maestro: { type: 'http', url: 'http://127.0.0.1:47615/mcp', headers: { Authorization: 'Bearer tok' } } } });
  });

  let server: McpServer | null = null;
  afterEach(async () => {
    await server?.stop();
    server = null;
  });

  it('ouve só neste computador, por HTTP, e responde ao VS Code', async () => {
    server = createMcpServer({ snapshot: picture, token: () => 'segredo-do-teste', port: 0 });
    const url = await server.start();
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
    const post = (body: unknown, headers: Record<string, string> = {}) =>
      fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer segredo-do-teste', ...headers }, body: JSON.stringify(body) });

    expect((await post({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, { authorization: 'Bearer errado' })).status).toBe(401);
    expect((await post({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, { origin: 'https://site-malicioso.com' })).status).toBe(403);
    expect((await fetch(url, { headers: { authorization: 'Bearer segredo-do-teste' } })).status).toBe(405);
    expect((await post({ jsonrpc: '2.0', method: 'notifications/initialized' })).status).toBe(202);

    const answer = await post({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'ver_tarefa', arguments: { tarefa: '123' } } }, { 'mcp-protocol-version': '2025-11-25' });
    expect(answer.status).toBe(200);
    const body = (await answer.json()) as { result: { content: Array<{ text: string }> } };
    expect(body.result.content[0]!.text).toContain('Extrato em PDF sem o total');
  });
});
