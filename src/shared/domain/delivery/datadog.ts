import type { DatadogMonitor, DatadogMonitorGroup, DatadogMonitorState, DatadogServiceHealth, Variable } from '../model';
import { variableValue } from '../connections/variables';

/**
 * O Datadog: a saúde dos serviços (o estado dos monitores e os erros nos logs)
 * e os monitores que disparam, que viram erro em produção como os alarmes do
 * CloudWatch. Tudo aqui é regra, sem rede: quem pergunta ao Datadog é o
 * adaptador (pela API e pelo servidor MCP), e quem junta é
 * `application/delivery/datadog`.
 */

/** Os sites do Datadog que têm o servidor MCP (os do governo americano não têm). */
export const DATADOG_SITES = ['datadoghq.com', 'us3.datadoghq.com', 'us5.datadoghq.com', 'datadoghq.eu', 'ap1.datadoghq.com', 'ap2.datadoghq.com', 'uk1.datadoghq.com'] as const;
export type DatadogSite = (typeof DATADOG_SITES)[number];

/** As ferramentas do MCP que os agentes podem usar: as do dia a dia, alertas, APM e erros. */
export const DATADOG_TOOLSETS = 'core,alerting,apm,error-tracking';

export interface DatadogConfig {
  site: DatadogSite;
  /** O endereço próprio da organização, quando a pessoa colou um (suaempresa.datadoghq.com). */
  subdomain?: string;
  /** Onde abrir o Datadog no navegador: o endereço da empresa, ou o do site. */
  app: string;
  /** O ambiente (a etiqueta env:…) dos logs olhados; vazio, todos. */
  env?: string;
  /** Só estes serviços aparecem na Sala; vazio, todos. */
  services: string[];
  /** O filtro dos monitores, como na tela "Manage Monitors" do Datadog (ex.: team:pagamentos). */
  monitorQuery: string;
}

const listOf = (text: string | undefined): string[] =>
  (text ?? '')
    .split(/[,;\n]/)
    .map((each) => each.trim())
    .filter(Boolean);

export const isDatadogSite = (value: string | undefined): value is DatadogSite => (DATADOG_SITES as readonly string[]).includes(value ?? '');

/** O endereço do Datadog que a pessoa usa no navegador, entendido: o site e, quando há, o endereço próprio da empresa. */
export interface DatadogAddress {
  site: DatadogSite;
  /** O endereço próprio da organização (suaempresa.datadoghq.com): o login começa nele, com o login único da empresa. */
  subdomain?: string;
  /** Onde a pessoa entra no navegador: https://suaempresa.datadoghq.com, https://app.datadoghq.eu… */
  app: string;
}

/** Os nomes que não são da empresa: os do próprio Datadog. */
const DATADOG_HOSTS = new Set(['app', 'www', 'api', 'mcp']);

/**
 * Entende o endereço que a pessoa colou (com ou sem https://, com ou sem o
 * caminho de uma tela): o site e o endereço próprio da empresa. `gov` é um
 * Datadog do governo americano, que não tem o MCP; `invalid`, algo que não é
 * do Datadog.
 */
export function parseDatadogUrl(text: string | undefined): DatadogAddress | { problem: 'gov' | 'invalid' } {
  const typed = (text ?? '').trim();
  if (!typed) return { problem: 'invalid' };
  let host: string;
  try {
    host = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`).hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return { problem: 'invalid' };
  }
  if (host === 'ddog-gov.com' || host.endsWith('.ddog-gov.com')) return { problem: 'gov' };
  // O site mais comprido que serve: us5.datadoghq.com antes de datadoghq.com.
  const site = [...DATADOG_SITES].sort((a, b) => b.length - a.length).find((each) => host === each || host.endsWith(`.${each}`));
  if (!site) return { problem: 'invalid' };
  const rest = host === site ? '' : host.slice(0, -(site.length + 1));
  // Um nível só antes do site: suaempresa.datadoghq.com. Mais que isso não é um endereço do Datadog.
  if (rest.includes('.')) return { problem: 'invalid' };
  if (!rest || DATADOG_HOSTS.has(rest)) return { site, app: appBase(site) };
  return { site, subdomain: rest, app: `https://${rest}.${site}` };
}

export function datadogConfig(variables: readonly Variable[]): DatadogConfig {
  const env = variableValue(variables, 'DATADOG_AMBIENTE')?.trim();
  // O endereço colado manda; sem ele (antes da 0.39), o site escolhido.
  const address = parseDatadogUrl(variableValue(variables, 'DATADOG_URL'));
  const chosen = variableValue(variables, 'DATADOG_SITE');
  const site = 'site' in address ? address.site : isDatadogSite(chosen) ? chosen : 'datadoghq.com';
  return {
    site,
    ...('site' in address && address.subdomain ? { subdomain: address.subdomain } : {}),
    app: 'site' in address ? address.app : appBase(site),
    ...(env ? { env } : {}),
    services: listOf(variableValue(variables, 'DATADOG_SERVICOS')),
    monitorQuery: variableValue(variables, 'DATADOG_MONITORES')?.trim() ?? '',
  };
}

/** A API do Datadog do site. */
export const apiBase = (site: DatadogSite): string => `https://api.${site}`;
/**
 * O servidor MCP do Datadog do site, com as ferramentas que o app oferece aos
 * agentes. Com o endereço próprio da empresa, o login do MCP começa nele.
 */
export const mcpUrl = (site: DatadogSite, subdomain?: string): string =>
  `https://mcp.${site}/v1/mcp?toolsets=${DATADOG_TOOLSETS}${subdomain ? `&subdomain=${encodeURIComponent(subdomain)}` : ''}`;

/** O endereço do Datadog no navegador: app.datadoghq.com, app.datadoghq.eu, us3.datadoghq.com… */
export function appBase(site: string): string {
  if (site === 'datadoghq.com' || site === 'datadoghq.eu') return `https://app.${site}`;
  return `https://${site}`;
}

export const monitorLink = (site: string, id: number): string => `${appBase(site)}/monitors/${id}`;

/** Os erros de um serviço nos logs, na última hora, abertos no Datadog. */
export const serviceLogsLink = (site: string, service: string, env?: string): string =>
  `${appBase(site)}/logs?query=${encodeURIComponent(errorQuery(env, service))}`;

/** A consulta dos erros nos logs: status:error, do ambiente e do serviço, quando dados. */
export function errorQuery(env?: string, service?: string): string {
  return ['status:error', ...(env ? [`env:${env}`] : []), ...(service ? [`service:${service}`] : [])].join(' ');
}

/** O estado de um monitor nas palavras do app ("Alert", "Warn", "No Data", "OK"…). */
export function monitorState(status: string | undefined): DatadogMonitorState {
  switch ((status ?? '').toLowerCase().replace(/[^a-z]/g, '')) {
    case 'alert':
      return 'alert';
    case 'warn':
    case 'warning':
      return 'warn';
    case 'nodata':
      return 'nodata';
    case 'ok':
      return 'ok';
    default:
      return 'other';
  }
}

/** Os serviços de um monitor, pelas etiquetas service:… */
export function servicesOfTags(tags: readonly string[]): string[] {
  return [...new Set(tags.filter((tag) => tag.toLowerCase().startsWith('service:')).map((tag) => tag.slice('service:'.length).trim()).filter(Boolean))];
}

const RANK: Readonly<Record<DatadogServiceHealth['state'], number>> = { alert: 0, warn: 1, nodata: 2, ok: 3 };

/** O pior de dois estados: alerta ganha de aviso, que ganha de sem dados, que ganha de ok. */
const worse = (a: DatadogServiceHealth['state'], b: DatadogServiceHealth['state']): DatadogServiceHealth['state'] => (RANK[a] <= RANK[b] ? a : b);

/**
 * A saúde de cada serviço: o pior estado dos monitores dele e os erros nos
 * logs (desta hora e da anterior). Um serviço que só aparece nos logs entra
 * como "ok" nos monitores, com os erros dele. Com `only`, só esses serviços.
 * Os que pedem atenção vêm primeiro; dentro de cada estado, os com mais erros.
 */
export function servicesHealth(input: {
  monitors: readonly DatadogMonitor[];
  errors?: Readonly<Record<string, number>>;
  errorsBefore?: Readonly<Record<string, number>>;
  only?: readonly string[];
}): DatadogServiceHealth[] {
  const wanted = input.only && input.only.length > 0 ? new Set(input.only.map((each) => each.toLowerCase())) : null;
  const byName = new Map<string, DatadogServiceHealth>();
  const entry = (name: string): DatadogServiceHealth | undefined => {
    if (wanted && !wanted.has(name.toLowerCase())) return undefined;
    let found = byName.get(name);
    if (!found) {
      found = { name, state: 'ok', firing: [], monitors: 0 };
      byName.set(name, found);
    }
    return found;
  };
  for (const monitor of input.monitors) {
    for (const service of monitor.services) {
      const health = entry(service);
      if (!health) continue;
      health.monitors += 1;
      if (monitor.state === 'other') continue;
      health.state = worse(health.state, monitor.state);
      if (monitor.state === 'alert' || monitor.state === 'warn') health.firing.push(...firingTitles(monitor));
    }
  }
  if (input.errors) {
    for (const [service, count] of Object.entries(input.errors)) {
      if (!service || count <= 0) continue;
      const health = entry(service);
      if (health) health.errors = count;
    }
    for (const health of byName.values()) {
      health.errors ??= 0;
      health.errorsBefore = input.errorsBefore?.[health.name] ?? 0;
    }
  }
  return [...byName.values()].sort((a, b) => RANK[a.state] - RANK[b.state] || (b.errors ?? 0) - (a.errors ?? 0) || a.name.localeCompare(b.name, 'pt-BR'));
}

/** Se os erros estão subindo: o dobro da hora anterior, com um mínimo para não alarmar por 1 → 2. */
export function errorsRising(health: Pick<DatadogServiceHealth, 'errors' | 'errorsBefore'>): boolean {
  const now = health.errors ?? 0;
  const before = health.errorsBefore ?? 0;
  return now >= 10 && now >= before * 2;
}

/** Um serviço pede atenção: monitor em alerta ou aviso, ou os erros dobrando. */
export function serviceNeedsAttention(service: Pick<DatadogServiceHealth, 'state' | 'errors' | 'errorsBefore'>): boolean {
  return service.state === 'alert' || service.state === 'warn' || errorsRising(service);
}

/**
 * As etiquetas de um grupo do Datadog como chave → valor:
 * "queuename:pedidos-dlq,functionname:pagar" → { queuename: 'pedidos-dlq', functionname: 'pagar' }.
 * O grupo "*" (monitor sem grupos) não tem nenhuma. As chaves ficam em minúsculas.
 */
export function groupTags(group: string | undefined): Record<string, string> {
  const tags: Record<string, string> = {};
  for (const part of (group ?? '').split(',')) {
    const colon = part.indexOf(':');
    if (colon <= 0) continue;
    const key = part.slice(0, colon).trim().toLowerCase();
    const value = part.slice(colon + 1).trim();
    if (key && value && !(key in tags)) tags[key] = value;
  }
  return tags;
}

const TEMPLATE = /\{\{\s*([^{}]*?)\s*\}\}/g;

/**
 * O nome do monitor como a pessoa precisa ler: as variáveis do Datadog
 * ({{queuename.name}}, {{functionname.name}}, {{host.name}}) trocadas pelos
 * valores do grupo que disparou. As que não têm valor aqui ({{value}},
 * {{#is_alert}}…) saem, sem deixar parênteses vazios. Quando o nome não usa
 * nenhuma etiqueta do grupo, os valores do grupo vêm no fim, para dois grupos
 * do mesmo monitor não parecerem o mesmo erro.
 */
export function monitorTitle(name: string, group?: string): string {
  const tags = groupTags(group);
  const used = new Set<string>();
  const filled = name.replace(TEMPLATE, (_all, inner: string) => {
    const path = inner.trim().toLowerCase();
    if (/^[#/^]/.test(path)) return '';
    const key = path.replace(/\.(name|value)$/, '');
    const value = tags[key];
    if (value === undefined) return '';
    used.add(key);
    return value;
  });
  let title = filled
    .replace(/\(\s*\)|\[\s*\]|"\s*"|'\s*'/g, '')
    .replace(/\s+([,.:;])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s\-–—:|·,]+|[\s\-–—:|·,]+$/g, '')
    .trim();
  const rest = Object.entries(tags).filter(([key]) => !used.has(key) && key !== 'service' && key !== 'env');
  if (used.size === 0 && rest.length > 0) title = `${title} · ${rest.map(([, value]) => value).join(' · ')}`.trim();
  return title || name;
}

/** Os serviços que um grupo diz (service:…), além dos do monitor. */
function servicesOf(monitor: DatadogMonitor, group?: DatadogMonitorGroup): string[] {
  const from = group ? groupTags(group.name)['service'] : undefined;
  return from && !monitor.services.includes(from) ? [...monitor.services, from] : monitor.services;
}

/** Os grupos de um monitor que pedem atenção (alerta, aviso, sem dados). */
const troubled = (monitor: DatadogMonitor): DatadogMonitorGroup[] => (monitor.groups ?? []).filter((group) => group.state === 'alert' || group.state === 'warn' || group.state === 'nodata');

/**
 * Os nomes que a saúde dos serviços mostra de um monitor em alerta ou aviso:
 * um por grupo que dispara, com os valores do grupo; sem grupos lidos, o nome
 * sem as variáveis.
 */
export function firingTitles(monitor: DatadogMonitor): string[] {
  const groups = troubled(monitor).filter((group) => group.state === 'alert' || group.state === 'warn');
  return groups.length > 0 ? groups.map((group) => monitorTitle(monitor.name, group.name)) : [monitorTitle(monitor.name)];
}

const alarmState = (state: DatadogMonitorState): 'OK' | 'ALARM' | 'INSUFFICIENT_DATA' => (state === 'alert' ? 'ALARM' : state === 'nodata' ? 'INSUFFICIENT_DATA' : 'OK');

/**
 * Os monitores em alerta, do jeito que o erro em produção os lê: o mesmo
 * formato dos alarmes do CloudWatch, com o endereço do monitor. Um monitor
 * com grupos vira um alarme por grupo, com o nome já com os valores (a fila,
 * a função), e os grupos que voltaram ao normal entram como OK, para o erro
 * deles se fechar. Os em aviso não viram erro em produção: só aparecem na
 * saúde dos serviços.
 */
export function datadogAlarms(
  site: string,
  monitors: readonly DatadogMonitor[],
): Array<{ name: string; state: 'OK' | 'ALARM' | 'INSUFFICIENT_DATA'; reason?: string; since?: string; link: string; services: string[] }> {
  return monitors.flatMap((monitor) => {
    const base = { ...(monitor.query ? { reason: monitor.query.slice(0, 400) } : {}), link: monitorLink(site, monitor.id) };
    const groups = (monitor.groups ?? []).filter((group) => group.name && group.name !== '*');
    if (monitor.state !== 'ok' && groups.length > 0) {
      return groups.map((group) => {
        const since = group.triggeredAt ?? monitor.triggeredAt;
        return { ...base, name: monitorTitle(monitor.name, group.name), state: alarmState(group.state), ...(since ? { since } : {}), services: servicesOf(monitor, group) };
      });
    }
    return [{ ...base, name: monitorTitle(monitor.name), state: alarmState(monitor.state), ...(monitor.triggeredAt ? { since: monitor.triggeredAt } : {}), services: monitor.services }];
  });
}
