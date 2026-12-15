import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Snapshot } from '@shared/domain/snapshot';
import { READ_TOOLS, answerRead } from '@shared/domain/mcp/read-tools';
import { CARD_APP_MIME, CARD_APP_URI, cardAppHtml } from '@shared/domain/mcp/card-app';

/**
 * O Maestro como servidor MCP, só de leitura, para o Copilot do VS Code (ou
 * outro cliente MCP) da própria pessoa: "o que falta no card 123?", "o que
 * sobe hoje?". O contrário do que os agentes fazem: aqui é o editor que
 * pergunta, e o Maestro responde com o que já sabe.
 *
 * Travas:
 *   - só neste computador (127.0.0.1), nunca na rede;
 *   - só com o token que o app gera e mostra na configuração do VS Code;
 *   - uma página da web aberta no navegador não consegue chamar (Origin conferido);
 *   - só as quatro ferramentas de leitura de `read-tools`: nada muda, nada sai
 *     para o Azure, a AWS ou a IA;
 *   - desligado até a pessoa ligar em Ajustes.
 *
 * MCP Apps: `ver_tarefa` vem com um cartão (`ui://maestro/cartao-tarefa`) que o
 * editor mostra junto da resposta, com o botão "Abrir no Maestro". O cartão só
 * mostra; não chama ferramentas nem rede (CSP sem domínio nenhum).
 *
 * Fala as duas versões do protocolo: a 2026-07-28, sem sessão e sem
 * "initialize" (cada pedido diz a versão em `_meta`), e a 2025-11-25, que os
 * clientes de antes ainda usam.
 */

export const MCP_PATH = '/mcp';
/** A porta de sempre, para a configuração do VS Code não mudar; ocupada, as seguintes. */
export const MCP_PORT = 47615;
const PORT_TRIES = 5;
const MAX_BODY = 1_000_000;
const VERSIONS = ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26'] as const;
const LATEST = VERSIONS[0];
const SERVER_INFO = { name: 'maestro', title: 'Maestro', version: '1' };
const INSTRUCTIONS =
  'O Maestro organiza as tarefas, as Subidas para produção e o Cérebro (o que o time sabe dos sistemas) deste desenvolvedor. Use minhas_tarefas para achar uma tarefa, ver_tarefa para saber o que falta nela, o_que_sobe para as Subidas e buscar_no_cerebro antes de ler muito código. Tudo é só leitura.';

export interface McpServerOptions {
  snapshot(): Snapshot;
  token(): string;
  /** A versão do app, para o cliente saber com quem fala. */
  version?: string;
  port?: number;
  note?: (what: string, detail?: Record<string, unknown>) => void;
  /** "Pôr à prova": o VS Code chamou uma ferramenta e o Maestro respondeu (ou não reconheceu o pedido). */
  onToolCall?: (ok: boolean) => void;
}

export interface McpServer {
  /** Começa a ouvir; devolve o endereço. */
  start(): Promise<string>;
  stop(): Promise<void>;
  url(): string | null;
}

type JsonRpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };

const rpcError = (id: JsonRpc['id'], code: number, message: string, data?: unknown) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message, ...(data === undefined ? {} : { data }) } });
const rpcResult = (id: JsonRpc['id'], result: Record<string, unknown>) => ({ jsonrpc: '2.0', id: id ?? null, result });

/** O token confere, sem dizer por quanto tempo levou para comparar. */
export function sameToken(given: string | undefined, expected: string): boolean {
  if (!given || !expected) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Uma página da web não pode chamar o servidor; o VS Code e os clientes de linha de comando não mandam Origin, ou mandam um do próprio computador. */
export function allowedOrigin(origin: string | undefined): boolean {
  if (!origin || origin === 'null') return true;
  if (/^vscode-(file|webview):\/\//i.test(origin)) return true;
  try {
    const { hostname, protocol } = new URL(origin);
    return (protocol === 'http:' || protocol === 'https:') && (hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]');
  } catch {
    return false;
  }
}

/** A versão que o pedido diz usar: no `_meta` (2026-07-28), no cabeçalho, ou no "initialize" de antes. */
function versionOf(request: JsonRpc, header: string | undefined): string | undefined {
  const meta = request.params?.['_meta'] as Record<string, unknown> | undefined;
  const said = meta?.['io.modelcontextprotocol/protocolVersion'] ?? request.params?.['protocolVersion'] ?? header;
  return typeof said === 'string' ? said : undefined;
}

/** O resultado de um pedido, do jeito de cada versão: a nova leva `resultType` e diz quem respondeu em `_meta`. */
function shaped(result: Record<string, unknown>, version: string, cacheable = false): Record<string, unknown> {
  if (version !== LATEST) return result;
  return {
    ...result,
    resultType: 'complete',
    ...(cacheable ? { ttlMs: 60_000, cacheScope: 'private' } : {}),
    _meta: { 'io.modelcontextprotocol/serverInfo': SERVER_INFO },
  };
}

const toolList = (): Array<Record<string, unknown>> =>
  READ_TOOLS.map((tool) => ({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema,
    annotations: { readOnlyHint: true, openWorldHint: false },
    // A chave nova e a antiga, para os editores de antes da versão estável das MCP Apps.
    ...(tool.app ? { _meta: { ui: { resourceUri: tool.app }, 'ui/resourceUri': tool.app } } : {}),
  }));

const CAPABILITIES = { tools: { listChanged: false }, resources: { listChanged: false } };

const appResource = { uri: CARD_APP_URI, name: 'cartao-tarefa', title: 'Cartão da tarefa', description: 'O cartão de uma tarefa do Maestro, com o botão para abrir o app nela.', mimeType: CARD_APP_MIME };
/** Sem domínio nenhum: o cartão não carrega nada de fora. */
const appMeta = { ui: { csp: { connectDomains: [], resourceDomains: [] }, prefersBorder: false } };

/** Responde um pedido JSON-RPC. `null` para uma notificação (sem resposta). */
export function handleRpc(request: JsonRpc, snapshot: () => Snapshot, header?: string, appVersion = '1'): Record<string, unknown> | null {
  const id = request.id;
  const isNotification = id === undefined;
  if (request.jsonrpc !== '2.0' || typeof request.method !== 'string') return isNotification ? null : rpcError(id, -32600, 'Invalid Request');
  if (request.method.startsWith('notifications/')) return null;
  const asked = versionOf(request, header);
  if (asked && request.method !== 'initialize' && request.method !== 'server/discover' && !(VERSIONS as readonly string[]).includes(asked)) {
    return rpcError(id, -32022, 'Unsupported protocol version', { supported: [...VERSIONS], requested: asked });
  }
  const version = asked && (VERSIONS as readonly string[]).includes(asked) ? asked : LATEST;
  const info = { ...SERVER_INFO, version: appVersion };
  switch (request.method) {
    case 'server/discover':
      return rpcResult(id, shaped({ supportedVersions: [...VERSIONS], capabilities: CAPABILITIES, serverInfo: info, instructions: INSTRUCTIONS }, LATEST, true));
    case 'initialize':
      return rpcResult(id, { protocolVersion: (VERSIONS as readonly string[]).includes(asked ?? '') ? asked : VERSIONS[1], capabilities: CAPABILITIES, serverInfo: info, instructions: INSTRUCTIONS });
    case 'ping':
      return rpcResult(id, {});
    case 'tools/list':
      return rpcResult(id, shaped({ tools: toolList() }, version, true));
    case 'tools/call': {
      const name = request.params?.['name'];
      const answer = typeof name === 'string' ? answerRead(snapshot(), name, request.params?.['arguments']) : undefined;
      if (!answer) return rpcError(id, -32602, `Unknown tool: ${String(name)}`);
      return rpcResult(id, shaped({ content: [{ type: 'text', text: answer.text }], ...(answer.structured ? { structuredContent: answer.structured } : {}), isError: answer.isError }, version));
    }
    case 'resources/list':
      return rpcResult(id, shaped({ resources: [{ ...appResource, _meta: appMeta }] }, version, true));
    case 'resources/templates/list':
      return rpcResult(id, shaped({ resourceTemplates: [] }, version, true));
    case 'resources/read': {
      const uri = request.params?.['uri'];
      if (uri !== CARD_APP_URI) return rpcError(id, -32002, 'Resource not found', { uri });
      return rpcResult(id, shaped({ contents: [{ uri: CARD_APP_URI, mimeType: CARD_APP_MIME, text: cardAppHtml(), _meta: appMeta }] }, version, true));
    }
    default:
      return rpcError(id, -32601, 'Method not found');
  }
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('too large'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

function send(response: ServerResponse, status: number, body?: unknown): void {
  if (body === undefined) {
    response.writeHead(status).end();
    return;
  }
  const text = JSON.stringify(body);
  response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(text);
}

export function createMcpServer(options: McpServerOptions): McpServer {
  const note = options.note ?? (() => undefined);
  let server: Server | null = null;
  let address: string | null = null;

  async function serve(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const path = (request.url ?? '').split('?')[0];
    if (path !== MCP_PATH) return send(response, 404);
    if (!allowedOrigin(request.headers.origin)) return send(response, 403);
    const bearer = /^Bearer\s+(.+)$/i.exec(request.headers.authorization ?? '')?.[1]?.trim();
    if (!sameToken(bearer, options.token())) {
      note('mcp refused a request without the token');
      response.setHeader('www-authenticate', 'Bearer');
      return send(response, 401, rpcError(null, -32001, 'Unauthorized'));
    }
    // Sem sessão e sem fluxo de avisos: só POST.
    if (request.method !== 'POST') {
      response.setHeader('allow', 'POST');
      return send(response, 405);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(await readBody(request));
    } catch {
      return send(response, 400, rpcError(null, -32700, 'Parse error'));
    }
    const header = typeof request.headers['mcp-protocol-version'] === 'string' ? request.headers['mcp-protocol-version'] : undefined;
    const answer = (one: unknown): Record<string, unknown> | null =>
      typeof one === 'object' && one !== null && !Array.isArray(one) ? handleRpc(one as JsonRpc, options.snapshot, header, options.version) : rpcError(null, -32600, 'Invalid Request');
    if (Array.isArray(parsed)) {
      const answers = parsed.map(answer).filter((each): each is Record<string, unknown> => each !== null);
      return answers.length > 0 ? send(response, 200, answers) : send(response, 202);
    }
    const one = answer(parsed);
    if (one === null) return send(response, 202);
    const method = (parsed as JsonRpc).method;
    if (method === 'tools/call') {
      note('mcp answered a tool', { tool: String((parsed as JsonRpc).params?.['name'] ?? '') });
      options.onToolCall?.(!('error' in one));
    }
    return send(response, 200, one);
  }

  return {
    async start() {
      if (address) return address;
      const first = options.port ?? MCP_PORT;
      for (let port = first; port < first + PORT_TRIES; port++) {
        const candidate = createServer((request, response) => {
          serve(request, response).catch(() => {
            if (!response.headersSent) send(response, 500);
          });
        });
        const listened = await new Promise<boolean>((resolve) => {
          candidate.once('error', () => resolve(false));
          candidate.listen(port, '127.0.0.1', () => resolve(true));
        });
        if (!listened) continue;
        server = candidate;
        const bound = candidate.address() as AddressInfo;
        address = `http://127.0.0.1:${bound.port}${MCP_PATH}`;
        note('mcp server started', { port: bound.port });
        return address;
      }
      throw new Error('No free port for the MCP server.');
    },
    async stop() {
      const running = server;
      server = null;
      address = null;
      if (running) await new Promise<void>((resolve) => running.close(() => resolve()));
    },
    url: () => address,
  };
}

/** O que a pessoa cola no mcp.json do VS Code (o do usuário ou o .vscode/mcp.json de um projeto). */
export function vsCodeConfig(url: string, token: string): string {
  return JSON.stringify({ servers: { maestro: { type: 'http', url, headers: { Authorization: `Bearer ${token}` } } } }, null, 2);
}
