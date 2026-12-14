/**
 * Um cliente MCP mínimo pelo transporte HTTP (Streamable HTTP, a versão
 * 2025-06-18 do protocolo): o suficiente para abrir uma sessão, listar as
 * ferramentas e chamar uma. O Datadog só tem o servidor MCP remoto, então não
 * há processo para iniciar: cada mensagem é um POST, e a resposta vem como
 * JSON ou como um fluxo de eventos (text/event-stream).
 *
 * O app passa aqui o `fetch` da sessão de rede dele (proxy e certificados da
 * empresa); os testes passam um de mentira. Nada do que as ferramentas
 * respondem vai para o log.
 */

export const MCP_PROTOCOL = '2025-06-18';

export interface McpTool {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; title?: string };
}

export interface McpToolResult {
  /** O texto das partes de texto da resposta, juntas. */
  text: string;
  isError: boolean;
}

/** Uma resposta HTTP que não deu: o status e o começo do corpo, para dizer o motivo. */
export class McpHttpError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`MCP HTTP ${status}${body ? `: ${body.slice(0, 200)}` : ''}`);
    this.name = 'McpHttpError';
  }
}

/** Um erro do próprio protocolo (JSON-RPC): o servidor entendeu e recusou. */
export class McpRpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
    this.name = 'McpRpcError';
  }
}

export interface McpClientOptions {
  /** O endereço do servidor; lido a cada sessão nova (o site pode mudar). */
  url(): string;
  /** Os cabeçalhos de entrada (o token); lidos a cada pedido. Com o login no navegador, a chave pode ser renovada antes. */
  headers(): Record<string, string> | Promise<Record<string, string>>;
  /** Um 401: a chave de agora foi recusada antes da hora. Devolve true quando vale tentar de novo com uma nova (uma vez). */
  unauthorized?(): boolean | Promise<boolean>;
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  timeoutMs?: number;
  client?: { name: string; version: string };
  note?: (what: string, detail?: Record<string, unknown>) => void;
}

export interface McpClient {
  /** Abre (ou reaproveita) a sessão e diz quem é o servidor. */
  connect(signal?: AbortSignal): Promise<{ server: string; protocol: string }>;
  listTools(signal?: AbortSignal): Promise<McpTool[]>;
  callTool(name: string, args: unknown, signal?: AbortSignal): Promise<McpToolResult>;
  /** Esquece a sessão (e avisa o servidor, sem esperar por ele). */
  close(): Promise<void>;
}

const TIMEOUT_MS = 60_000;

interface RpcMessage {
  jsonrpc: '2.0';
  id?: number | string;
  method?: string;
  result?: unknown;
  error?: { code: number; message: string };
}

/** As mensagens JSON-RPC de um fluxo de eventos: cada evento é o que vem nas linhas "data:", até a linha em branco. */
export function parseEventStream(text: string): RpcMessage[] {
  const messages: RpcMessage[] = [];
  for (const block of text.split(/\r?\n\r?\n/)) {
    const data = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).replace(/^ /, ''))
      .join('\n');
    if (!data.trim()) continue;
    try {
      const parsed = JSON.parse(data) as RpcMessage | RpcMessage[];
      messages.push(...(Array.isArray(parsed) ? parsed : [parsed]));
    } catch {
      // Um evento que não é JSON (um comentário, um ping) não é uma resposta.
    }
  }
  return messages;
}

/** O texto de uma resposta de ferramenta: as partes de texto juntas; o conteúdo estruturado, quando é só ele. */
export function toolText(result: unknown): McpToolResult {
  const value = (result ?? {}) as { content?: Array<{ type?: string; text?: string }>; structuredContent?: unknown; isError?: boolean };
  const parts = (value.content ?? []).flatMap((part) => (part.type === 'text' && typeof part.text === 'string' ? [part.text] : []));
  const text = parts.length > 0 ? parts.join('\n') : value.structuredContent !== undefined ? JSON.stringify(value.structuredContent) : '';
  return { text, isError: value.isError === true };
}

export function createMcpClient(options: McpClientOptions): McpClient {
  const note = options.note ?? (() => undefined);
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;
  const client = options.client ?? { name: 'Maestro', version: '1' };
  let nextId = 1;
  interface Session {
    url: string;
    id?: string;
    protocol: string;
    server: string;
  }
  let session: Session | null = null;
  let opening: Promise<Session> | null = null;

  async function post(url: string, body: RpcMessage, sessionId: string | undefined, protocol: string | undefined, signal?: AbortSignal, again = true): Promise<{ response: Response; text: string }> {
    const started = Date.now();
    const auth = await options.headers();
    const response = await options.fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...(sessionId ? { 'mcp-session-id': sessionId } : {}),
        ...(protocol ? { 'mcp-protocol-version': protocol } : {}),
        ...auth,
      },
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
    });
    const text = await response.text();
    // Só o método e como terminou: nem o token, nem o que a ferramenta respondeu.
    note('mcp', { method: body.method ?? 'reply', status: response.status, ms: Date.now() - started });
    if (response.status === 401 && again && options.unauthorized && (await options.unauthorized())) return post(url, body, sessionId, protocol, signal, false);
    return { response, text };
  }

  /** A resposta a um pedido: do JSON, ou do evento com o mesmo id no fluxo. */
  function answerOf(text: string, contentType: string, id: number): unknown {
    const messages = contentType.includes('text/event-stream') ? parseEventStream(text) : [JSON.parse(text) as RpcMessage];
    const answer = messages.find((message) => message.id === id);
    if (!answer) throw new McpRpcError(-32603, 'no answer to the request');
    if (answer.error) throw new McpRpcError(answer.error.code, answer.error.message);
    return answer.result;
  }

  async function open(signal?: AbortSignal): Promise<Session> {
    const url = options.url();
    const id = nextId++;
    const { response, text } = await post(
      url,
      { jsonrpc: '2.0', id, method: 'initialize', params: { protocolVersion: MCP_PROTOCOL, capabilities: {}, clientInfo: client } } as RpcMessage,
      undefined,
      undefined,
      signal,
    );
    if (!response.ok) throw new McpHttpError(response.status, text);
    const result = answerOf(text, response.headers.get('content-type') ?? '', id) as { protocolVersion?: string; serverInfo?: { name?: string; version?: string } };
    const opened: Session = {
      url,
      ...(response.headers.get('mcp-session-id') ? { id: response.headers.get('mcp-session-id')! } : {}),
      protocol: result.protocolVersion ?? MCP_PROTOCOL,
      server: [result.serverInfo?.name, result.serverInfo?.version].filter(Boolean).join(' ') || 'MCP',
    };
    // "Pronto": uma notificação, sem resposta (202).
    const ready = await post(url, { jsonrpc: '2.0', method: 'notifications/initialized' }, opened.id, opened.protocol, signal);
    if (!ready.response.ok && ready.response.status !== 202) throw new McpHttpError(ready.response.status, ready.text);
    return opened;
  }

  async function ready(signal?: AbortSignal): Promise<Session> {
    if (session && session.url === options.url()) return session;
    opening ??= open(signal).finally(() => {
      opening = null;
    });
    const opened = await opening;
    session = opened;
    return opened;
  }

  /** Um pedido na sessão; uma sessão que o servidor esqueceu (404) é aberta de novo, uma vez. */
  async function request(method: string, params: unknown, signal?: AbortSignal, again = true): Promise<unknown> {
    const current = await ready(signal);
    const id = nextId++;
    const { response, text } = await post(current.url, { jsonrpc: '2.0', id, method, params } as RpcMessage, current.id, current.protocol, signal);
    if (response.status === 404 && current.id && again) {
      session = null;
      return request(method, params, signal, false);
    }
    if (!response.ok) throw new McpHttpError(response.status, text);
    return answerOf(text, response.headers.get('content-type') ?? '', id);
  }

  return {
    async connect(signal) {
      const current = await ready(signal);
      return { server: current.server, protocol: current.protocol };
    },

    async listTools(signal) {
      const tools: McpTool[] = [];
      let cursor: string | undefined;
      // Páginas até o fim, com um limite: um servidor que nunca para não prende o app.
      for (let page = 0; page < 20; page++) {
        const result = (await request('tools/list', cursor ? { cursor } : {}, signal)) as { tools?: McpTool[]; nextCursor?: string };
        tools.push(...(result.tools ?? []).filter((tool) => typeof tool?.name === 'string'));
        cursor = result.nextCursor;
        if (!cursor) break;
      }
      return tools;
    },

    async callTool(name, args, signal) {
      return toolText(await request('tools/call', { name, arguments: args ?? {} }, signal));
    },

    async close() {
      const current = session;
      session = null;
      if (!current?.id) return;
      const auth = await Promise.resolve()
        .then(() => options.headers())
        .catch((): Record<string, string> => ({}));
      await options
        .fetch(current.url, { method: 'DELETE', headers: { 'mcp-session-id': current.id, ...auth }, signal: AbortSignal.timeout(5_000) })
        .catch(() => undefined);
    },
  };
}
