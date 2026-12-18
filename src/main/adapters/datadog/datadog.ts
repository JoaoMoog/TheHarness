import type { DatadogMonitor, DatadogMonitorGroup } from '@shared/domain/model';
import { ConnectError } from '@shared/application/ports';
import type { DatadogService } from '@shared/application/ports';
import { apiBase, isDatadogSite, mcpUrl, monitorState, servicesOfTags } from '@shared/domain/delivery/datadog';
import type { DatadogSite } from '@shared/domain/delivery/datadog';
import type { ExternalTool } from '../ai/external-tools';
import { McpHttpError, McpRpcError, createMcpClient } from './mcp';
import type { McpTool } from './mcp';
import type { DatadogOAuth } from './oauth';

/**
 * O Datadog de verdade. Duas portas, a mesma entrada:
 * - a API (api.<site>) para o que a Sala mostra: os monitores e a contagem de
 *   erros nos logs, números exatos e de formato conhecido;
 * - o servidor MCP (mcp.<site>/v1/mcp) para os agentes, que escolhem sozinhos
 *   o que consultar (logs, métricas, traces), só com as ferramentas de leitura.
 *
 * A entrada recomendada é o login no navegador (`oauth`), a partir do
 * endereço do Datadog da pessoa: ela autoriza no Datadog e o app guarda um
 * login renovável. Para quando isso não dá (uma conta de serviço), um token
 * pessoal ou de serviço (Authorization: Bearer), ou, para contas antigas, a
 * chave de API com a de aplicativo. Tudo fica cifrado e nunca vai para o log.
 */

export interface DatadogSettings {
  site: string;
  /** O endereço próprio da organização (suaempresa.datadoghq.com), quando a pessoa colou um. */
  subdomain?: string;
  /** Onde a pessoa abre o Datadog no navegador. */
  app?: string;
  token?: string;
  apiKey?: string;
  appKey?: string;
}

export interface DatadogOptions {
  settings(): DatadogSettings;
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  note?: (what: string, detail?: Record<string, unknown>) => void;
  /** Para os testes: outro endereço no lugar da API e do MCP do site. */
  urls?: { api: string; mcp: string };
  /** O login no navegador. Quando há um guardado, ele vale antes do token. */
  oauth?: DatadogOAuth;
}

export interface RealDatadogService extends DatadogService {
  /** As ferramentas de leitura do MCP, prontas para um agente. Vazio quando o Datadog não está pronto. */
  agentTools(): Promise<ExternalTool[]>;
}

const TIMEOUT_MS = 30_000;
/** Páginas de monitores (100 cada): mais do que isso fica de fora. */
const MONITOR_PAGES = 5;
/** De quantos monitores que pedem atenção lemos os grupos (a fila, a função…), e quantos por vez. */
const GROUPED_MONITORS = 30;
const GROUP_READS_AT_ONCE = 5;
/** Os grupos de um monitor que guardamos: os que pedem atenção primeiro. */
const GROUPS_PER_MONITOR = 200;
/** Quantos logs de erro contar perto de um disparo: mais do que isso é "muitos". */
const LOG_LIMIT = 100;
/** As ferramentas do MCP ficam guardadas por um tempo: a lista quase não muda. */
const TOOLS_FOR_MS = 10 * 60_000;
/** Quantas ferramentas um agente recebe, no máximo: cada uma ocupa o que a IA lê. */
const MAX_AGENT_TOOLS = 40;

/** Os verbos de quem muda algo: uma ferramenta com um deles nunca vai para um agente, diga o servidor o que disser. */
const WRITES = /(create|update|upsert|delete|edit|append|replace|recover|manage|send|link|unlink|add_|remove_|run_|execute|reorder|mute|resolve|snooze|assign|trigger|write)/i;
/** Os verbos de quem só lê. */
const READS = /^(search_|get_|list_|aggregate_|analyze_|apm_(get|investigate|latency|query|discover|search)|describe_)/i;

/** Se uma ferramenta do MCP só lê: pelo nome e pelo que o servidor diz dela. */
export function isReadOnlyTool(tool: Pick<McpTool, 'name' | 'annotations'>): boolean {
  if (WRITES.test(tool.name)) return false;
  if (tool.annotations?.destructiveHint === true || tool.annotations?.readOnlyHint === false) return false;
  return tool.annotations?.readOnlyHint === true || READS.test(tool.name);
}

/** O cabeçalho de entrada: o token, ou as duas chaves. Nada guardado: o problema de credencial. */
export function authHeaders(settings: DatadogSettings): Record<string, string> {
  if (settings.token) return { authorization: `Bearer ${settings.token}` };
  if (settings.apiKey && settings.appKey) return { 'dd-api-key': settings.apiKey, 'dd-application-key': settings.appKey };
  throw new ConnectError('datadog-credentials', 'no token');
}

/** O que dizer de um "não" do Datadog, pelo status e pelo que ele escreveu. */
export function datadogProblem(status: number, body: string, where: 'api' | 'mcp'): ConnectError | Error {
  const said = errorsOf(body);
  if (status === 401) return new ConnectError('datadog-credentials', said || 'unauthorized');
  if (status === 403) {
    // O MCP recusa quando a organização não ligou o acesso ou falta a permissão mcp_read.
    if (where === 'mcp' || /mcp/i.test(said)) return new ConnectError('datadog-no-mcp', said || 'forbidden');
    return new ConnectError('datadog-credentials', said || 'forbidden');
  }
  if (status === 404 && where === 'mcp') return new ConnectError('datadog-site', said || 'not found');
  return new Error(`Datadog ${status}${said ? `: ${said}` : ''}`);
}

/** As mensagens de erro de uma resposta do Datadog ({"errors": [...]}), curtas. */
function errorsOf(body: string): string {
  try {
    const parsed = JSON.parse(body) as { errors?: Array<string | { detail?: string; title?: string }>; error?: { message?: string } };
    const list = (parsed.errors ?? []).map((each) => (typeof each === 'string' ? each : (each.detail ?? each.title ?? ''))).filter(Boolean);
    return (list.join('; ') || parsed.error?.message || '').slice(0, 300);
  } catch {
    return body.slice(0, 200);
  }
}

/** Um momento do Datadog (segundos ou milissegundos desde 1970) como data. */
export function timeOf(value: unknown): string | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return undefined;
  return new Date(value < 1e12 ? value * 1000 : value).toISOString();
}

/** Os monitores de uma página da busca de monitores (GET /api/v1/monitor/search). */
export function parseMonitors(body: unknown): { monitors: DatadogMonitor[]; pages: number } {
  const value = (body ?? {}) as { monitors?: Array<Record<string, unknown>>; metadata?: { page_count?: number } };
  const monitors = (value.monitors ?? []).flatMap((raw): DatadogMonitor[] => {
    if (typeof raw['id'] !== 'number' || typeof raw['name'] !== 'string') return [];
    const tags = Array.isArray(raw['tags']) ? raw['tags'].filter((tag): tag is string => typeof tag === 'string') : [];
    const triggeredAt = timeOf(raw['last_triggered_ts']);
    return [
      {
        id: raw['id'],
        name: raw['name'],
        state: monitorState(typeof raw['status'] === 'string' ? raw['status'] : undefined),
        services: servicesOfTags(tags),
        ...(triggeredAt ? { triggeredAt } : {}),
        ...(typeof raw['query'] === 'string' && raw['query'] ? { query: raw['query'] } : {}),
      },
    ];
  });
  return { monitors, pages: typeof value.metadata?.page_count === 'number' ? value.metadata.page_count : 1 };
}

/**
 * Os grupos de um monitor (GET /api/v1/monitor/{id}?group_states=all): a
 * chave de cada um ("queuename:pedidos-dlq,functionname:pagar"), o estado e
 * quando disparou. Os que pedem atenção vêm primeiro.
 */
export function parseGroups(body: unknown): DatadogMonitorGroup[] {
  const groups = ((body ?? {}) as { state?: { groups?: Record<string, Record<string, unknown>> } }).state?.groups ?? {};
  const rank = (group: DatadogMonitorGroup): number => (group.state === 'alert' ? 0 : group.state === 'warn' ? 1 : group.state === 'nodata' ? 2 : 3);
  return Object.entries(groups)
    .flatMap(([key, raw]): DatadogMonitorGroup[] => {
      const name = typeof raw?.['name'] === 'string' && raw['name'] ? raw['name'] : key;
      if (!name) return [];
      const triggeredAt = timeOf(raw?.['last_triggered_ts']);
      return [{ name, state: monitorState(typeof raw?.['status'] === 'string' ? raw['status'] : undefined), ...(triggeredAt ? { triggeredAt } : {}) }];
    })
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, GROUPS_PER_MONITOR);
}

/** A contagem por serviço de uma resposta do POST /api/v2/logs/analytics/aggregate. */
export function parseCounts(body: unknown): Record<string, number> {
  const buckets = ((body ?? {}) as { data?: { buckets?: Array<{ by?: Record<string, unknown>; computes?: Record<string, unknown> }> } }).data?.buckets ?? [];
  const counts: Record<string, number> = {};
  for (const bucket of buckets) {
    const service = bucket.by?.['service'];
    const count = bucket.computes?.['c0'];
    if (typeof service === 'string' && service && typeof count === 'number') counts[service] = (counts[service] ?? 0) + count;
  }
  return counts;
}

export function createDatadogService(options: DatadogOptions): RealDatadogService {
  const note = options.note ?? (() => undefined);
  const site = (): DatadogSite => {
    const said = options.settings().site;
    return isDatadogSite(said) ? said : 'datadoghq.com';
  };
  /** O login no navegador guardado para este site, quando há. */
  const signedIn = (): DatadogOAuth | null => (options.oauth?.has(site()) ? options.oauth : null);
  /** A entrada de agora: a chave do login no navegador, ou o token, ou as duas chaves. */
  async function headers(signal?: AbortSignal): Promise<Record<string, string>> {
    const oauth = signedIn();
    if (oauth) return { authorization: `Bearer ${await oauth.token(signal)}` };
    return authHeaders(options.settings());
  }
  /** Uma chave recusada antes da hora: com o login no navegador, vale renovar uma vez. */
  const unauthorized = (): boolean => signedIn()?.invalidate() ?? false;
  const mcp = createMcpClient({
    url: () => options.urls?.mcp ?? mcpUrl(site(), options.settings().subdomain),
    headers: () => headers(),
    unauthorized,
    fetch: options.fetch,
    client: { name: 'Maestro', version: '1' },
    note: (what, detail) => note(`datadog ${what}`, detail),
  });
  let tools: { at: number; site: string; list: McpTool[] } | null = null;

  async function api<T>(path: string, init: { method?: 'GET' | 'POST'; body?: unknown } = {}, again = true): Promise<T> {
    const started = Date.now();
    const response = await options.fetch(`${options.urls?.api ?? apiBase(site())}${path}`, {
      method: init.method ?? 'GET',
      headers: { accept: 'application/json', ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}), ...(await headers()) },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await response.text();
    // Só o caminho (sem a consulta) e como terminou: nunca o token, nunca o que os logs dizem.
    note('datadog api', { path: path.split('?')[0], status: response.status, ms: Date.now() - started });
    if (response.status === 401 && again && unauthorized()) return api<T>(path, init, false);
    if (!response.ok) throw datadogProblem(response.status, text, 'api');
    return (text ? JSON.parse(text) : {}) as T;
  }

  /** O que o MCP disse de errado, em palavras que a tela sabe dizer. */
  const mcpProblem = (error: unknown): unknown => {
    if (error instanceof McpHttpError) return datadogProblem(error.status, error.body, 'mcp');
    if (error instanceof McpRpcError) return new Error(`Datadog MCP: ${error.message}`);
    if (error instanceof TypeError) return new ConnectError('offline', String(error.message).slice(0, 200));
    return error;
  };

  async function toolList(signal?: AbortSignal): Promise<McpTool[]> {
    if (tools && tools.site === site() && Date.now() - tools.at < TOOLS_FOR_MS) return tools.list;
    try {
      const list = await mcp.listTools(signal);
      tools = { at: Date.now(), site: site(), list };
      return list;
    } catch (error) {
      throw mcpProblem(error);
    }
  }

  async function monitorsPage(query: string, page: number, perPage: number): Promise<{ monitors: DatadogMonitor[]; pages: number }> {
    const params = new URLSearchParams({ page: String(page), per_page: String(perPage), ...(query ? { query } : {}) });
    return parseMonitors(await api(`/api/v1/monitor/search?${params.toString()}`));
  }

  return {
    async signIn({ signal, step, login }) {
      const settings = options.settings();
      if (login === 'browser') {
        if (!options.oauth) throw new ConnectError('datadog-credentials', 'no browser sign-in here');
        const address = { site: site(), ...(settings.subdomain ? { subdomain: settings.subdomain } : {}), app: settings.app ?? `https://app.${site()}` };
        await mcp.close();
        await options.oauth.signIn({ address, signal, step: step ?? (() => undefined) });
      } else if (login === 'token') {
        // Entrar com o token troca o login do navegador: ele é esquecido.
        await options.oauth?.forget();
      }
      if (!signedIn()) authHeaders(settings);
      let server: string;
      let list: McpTool[];
      try {
        await mcp.close();
        tools = null;
        server = (await mcp.connect(signal)).server;
        list = await toolList(signal);
      } catch (error) {
        throw mcpProblem(error);
      }
      // A API também: a Sala lê os monitores por ela.
      await monitorsPage('', 0, 1);
      note('datadog signed in', { site: site(), server, tools: list.length });
      const account = settings.subdomain ? `${settings.subdomain}.${site()}` : site();
      return { account, method: signedIn() ? 'datadog-oauth' : settings.token ? 'datadog-token' : 'datadog-keys', tools: list.filter(isReadOnlyTool).length };
    },

    async monitors({ query }) {
      const found: DatadogMonitor[] = [];
      for (let page = 0; page < MONITOR_PAGES; page++) {
        const result = await monitorsPage(query, page, 100);
        found.push(...result.monitors);
        if (page + 1 >= result.pages || result.monitors.length < 100) break;
      }
      // Dos que pedem atenção, os grupos: é deles que vêm a fila, a função, o host do nome.
      // Um grupo que não deu para ler deixa o monitor como veio.
      const troubled = found.filter((monitor) => monitor.state === 'alert' || monitor.state === 'warn' || monitor.state === 'nodata').slice(0, GROUPED_MONITORS);
      for (let at = 0; at < troubled.length; at += GROUP_READS_AT_ONCE) {
        await Promise.all(
          troubled.slice(at, at + GROUP_READS_AT_ONCE).map(async (monitor) => {
            try {
              const groups = parseGroups(await api(`/api/v1/monitor/${monitor.id}?group_states=all`));
              if (groups.length > 0) monitor.groups = groups;
            } catch {
              /* fica sem os grupos */
            }
          }),
        );
      }
      return found;
    },

    async errorCounts({ query, from, to }) {
      try {
        const body = await api('/api/v2/logs/analytics/aggregate', {
          method: 'POST',
          body: {
            compute: [{ aggregation: 'count', type: 'total' }],
            filter: { from, to, query, indexes: ['*'] },
            group_by: [{ facet: 'service', limit: 100, sort: { aggregation: 'count', order: 'desc', type: 'measure' } }],
          },
        });
        return parseCounts(body);
      } catch (error) {
        // Sem a permissão de ler logs: os monitores seguem, sem os erros.
        if (error instanceof ConnectError && error.kind === 'datadog-credentials') return null;
        throw error;
      }
    },

    async errorLogs({ query, from, to }) {
      const body = await api<{ data?: Array<{ attributes?: { message?: string } }>; meta?: { page?: { after?: string } } }>('/api/v2/logs/events/search', {
        method: 'POST',
        body: { filter: { from, to, query, indexes: ['*'] }, page: { limit: LOG_LIMIT }, sort: '-timestamp' },
      });
      const events = body.data ?? [];
      const samples = events.flatMap((event) => (typeof event.attributes?.message === 'string' && event.attributes.message.trim() ? [event.attributes.message.trim()] : [])).slice(0, 3);
      return { count: events.length, samples, more: Boolean(body.meta?.page?.after) };
    },

    async agentTools() {
      try {
        if (!signedIn()) authHeaders(options.settings());
      } catch {
        return [];
      }
      const list = (await toolList().catch(() => [] as McpTool[])).filter(isReadOnlyTool).slice(0, MAX_AGENT_TOOLS);
      return list.map(
        (tool): ExternalTool => ({
          name: tool.name,
          description: (tool.description ?? tool.annotations?.title ?? tool.name).slice(0, 1_000),
          input_schema: tool.inputSchema && typeof tool.inputSchema === 'object' ? tool.inputSchema : { type: 'object', properties: {} },
          source: 'datadog',
          async run(args, signal) {
            // A lista é conferida de novo a cada chamada: nada fora dela (nem uma ferramenta de escrita) é chamado.
            if (!isReadOnlyTool(tool)) return { text: 'Esta ferramenta não é só de leitura.', isError: true };
            try {
              return await mcp.callTool(tool.name, args, signal);
            } catch (error) {
              const problem = mcpProblem(error);
              return { text: `O Datadog não respondeu: ${String((problem as Error)?.message ?? problem).slice(0, 300)}`, isError: true };
            }
          },
        }),
      );
    },

    async signOut() {
      tools = null;
      await mcp.close();
      // O login do navegador sai junto; um token digitado fica até a pessoa apagá-lo em Administração.
      await options.oauth?.forget();
    },
  };
}
