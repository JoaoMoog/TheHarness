import type { DatadogMonitor, DatadogMonitorState, DatadogServiceHealth, Variable } from '../model';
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

export function datadogConfig(variables: readonly Variable[]): DatadogConfig {
  const site = variableValue(variables, 'DATADOG_SITE');
  const env = variableValue(variables, 'DATADOG_AMBIENTE')?.trim();
  return {
    site: isDatadogSite(site) ? site : 'datadoghq.com',
    ...(env ? { env } : {}),
    services: listOf(variableValue(variables, 'DATADOG_SERVICOS')),
    monitorQuery: variableValue(variables, 'DATADOG_MONITORES')?.trim() ?? '',
  };
}

/** A API do Datadog do site. */
export const apiBase = (site: DatadogSite): string => `https://api.${site}`;
/** O servidor MCP do Datadog do site, com as ferramentas que o app oferece aos agentes. */
export const mcpUrl = (site: DatadogSite): string => `https://mcp.${site}/v1/mcp?toolsets=${DATADOG_TOOLSETS}`;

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
      if (monitor.state === 'alert' || monitor.state === 'warn') health.firing.push(monitor.name);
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
 * Os monitores em alerta, do jeito que o erro em produção os lê: o mesmo
 * formato dos alarmes do CloudWatch, com o endereço do monitor. Os em aviso
 * não viram erro em produção: só aparecem na saúde dos serviços.
 */
export function datadogAlarms(
  site: string,
  monitors: readonly DatadogMonitor[],
): Array<{ name: string; state: 'OK' | 'ALARM' | 'INSUFFICIENT_DATA'; reason?: string; since?: string; link: string; services: string[] }> {
  return monitors.map((monitor) => ({
    name: monitor.name,
    state: monitor.state === 'alert' ? 'ALARM' : monitor.state === 'nodata' ? 'INSUFFICIENT_DATA' : 'OK',
    ...(monitor.query ? { reason: monitor.query.slice(0, 400) } : {}),
    ...(monitor.triggeredAt ? { since: monitor.triggeredAt } : {}),
    link: monitorLink(site, monitor.id),
    services: monitor.services,
  }));
}
