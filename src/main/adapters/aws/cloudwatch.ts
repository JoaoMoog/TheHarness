import { Sha256 } from '@aws-crypto/sha256-js';
import { fromIni, fromNodeProviderChain } from '@aws-sdk/credential-providers';
import { SignatureV4 } from '@smithy/signature-v4';
import type { CloudWatchAlarm, HealthService } from '@shared/application/ports';

/**
 * Os alarmes do CloudWatch e os erros do CloudWatch Logs, para a saúde de
 * produção depois de uma Subida. Usa a mesma entrada na AWS que o Bedrock e o
 * Polly (as chaves de acesso guardadas pelo app, o perfil do AWS CLI ou o que
 * a AWS já usa neste computador) e passa pela mesma sessão de rede do resto do
 * app. Uma chave só do Bedrock não serve: estes pedidos pedem uma assinatura
 * do IAM. Só lê: cloudwatch:DescribeAlarms e logs:FilterLogEvents bastam.
 */

export interface CloudWatchSettings {
  region: string;
  profile?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  sessionToken?: string;
  /** Uma chave só do Bedrock: não assina pedidos. */
  bedrockKeyOnly?: boolean;
}

export interface AwsCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
}

export interface CloudWatchOptions {
  settings(): CloudWatchSettings;
  /** Se a AWS está conectada no app (o Bedrock). */
  connected(): boolean;
  fetch: typeof fetch;
  /** Quem dá as credenciais; os testes passam umas de mentira. */
  credentials?: (settings: CloudWatchSettings) => Promise<AwsCredentials>;
  note?: (what: string, detail?: Record<string, unknown>) => void;
  /** Nos testes, uma AWS de mentira neste computador: o endereço de cada serviço. */
  endpoint?: (service: 'monitoring' | 'logs' | 'ce', region: string) => string;
}

const TIMEOUT_MS = 20_000;
/** Páginas de alarmes por prefixo (100 cada). */
const ALARM_PAGES = 5;
/** Páginas de eventos de log por grupo (até 1.000 cada): mais do que isso é "muitos erros". */
const LOG_PAGES = 5;
/** Páginas do Cost Explorer: cada uma custa US$ 0,01; 21 dias por tag cabem em poucas. */
const COST_PAGES = 5;
const COST_EXPLORER_REGION = 'us-east-1';

/** Se há como assinar: chaves guardadas, um perfil, ou a AWS conectada sem ser só pela chave do Bedrock. */
export function canSign(settings: CloudWatchSettings, connected: boolean): boolean {
  if (settings.accessKeyId && settings.secretAccessKey) return true;
  if (settings.profile) return true;
  return connected && !settings.bedrockKeyOnly;
}

export async function credentialsOf(settings: CloudWatchSettings): Promise<AwsCredentials> {
  if (settings.accessKeyId && settings.secretAccessKey) {
    return { accessKeyId: settings.accessKeyId, secretAccessKey: settings.secretAccessKey, ...(settings.sessionToken ? { sessionToken: settings.sessionToken } : {}) };
  }
  const provider = settings.profile ? fromIni({ profile: settings.profile }) : fromNodeProviderChain();
  return provider();
}

/** Um pedido assinado (SigV4) a um serviço da AWS. */
export async function signed(
  service: 'monitoring' | 'logs' | 'ce' | 'cloudformation' | 'sts',
  region: string,
  credentials: AwsCredentials,
  headers: Record<string, string>,
  body: string,
  endpoint?: string,
): Promise<{ url: string; init: RequestInit }> {
  const at = new URL(endpoint ?? `https://${service}.${region}.amazonaws.com/`);
  const hostname = at.host;
  const signer = new SignatureV4({ credentials, region, service, sha256: Sha256 });
  const request = await signer.sign({ method: 'POST', protocol: at.protocol, hostname: at.hostname, ...(at.port ? { port: Number(at.port) } : {}), path: '/', headers: { host: hostname, ...headers }, body } as never);
  const sent = { ...(request as unknown as { headers: Record<string, string> }).headers };
  // O fetch põe o "host" sozinho e recusa quem tenta pôr.
  delete sent['host'];
  return { url: `${at.protocol}//${hostname}/`, init: { method: 'POST', headers: sent, body } };
}

const XML_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export const unescapeXml = (text: string): string =>
  text.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (_, entity: string) =>
    entity.startsWith('#') ? String.fromCodePoint(Number.parseInt(entity.slice(entity[1]?.toLowerCase() === 'x' ? 2 : 1), entity[1]?.toLowerCase() === 'x' ? 16 : 10)) : (XML_ENTITIES[entity.toLowerCase()] ?? ''),
  );

export const tag = (xml: string, name: string): string | undefined => {
  const match = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml);
  return match?.[1] === undefined ? undefined : unescapeXml(match[1]);
};

/**
 * Os alarmes de uma resposta do DescribeAlarms (XML). Cada alarme tem um só
 * AlarmName, e os campos dele vêm logo depois, antes do próximo: basta cortar
 * a resposta em cada AlarmName (as dimensões, dentro do alarme, também são
 * "member", então cortar em "member" não serve).
 */
export function parseAlarms(xml: string): { alarms: CloudWatchAlarm[]; nextToken?: string } {
  const parts = xml.split('<AlarmName>').slice(1);
  const alarms = parts.flatMap((part): CloudWatchAlarm[] => {
    const name = unescapeXml(part.slice(0, part.indexOf('</AlarmName>')));
    const state = tag(part, 'StateValue');
    if (!name || (state !== 'OK' && state !== 'ALARM' && state !== 'INSUFFICIENT_DATA')) return [];
    const reason = tag(part, 'StateReason');
    const since = tag(part, 'StateTransitionedTimestamp') ?? tag(part, 'StateUpdatedTimestamp');
    return [{ name, state, ...(reason ? { reason } : {}), ...(since ? { since: new Date(since).toISOString() } : {}) }];
  });
  // O NextToken da resposta fica depois da lista de alarmes.
  const tail = xml.slice(xml.lastIndexOf('</MetricAlarms>') >= 0 ? xml.lastIndexOf('</MetricAlarms>') : 0);
  const nextToken = tag(tail, 'NextToken');
  return { alarms, ...(nextToken ? { nextToken } : {}) };
}

/** O que a AWS disse de errado, numa resposta que não deu: o código e a mensagem. */
export function awsProblem(status: number, text: string): string {
  try {
    const json = JSON.parse(text) as { __type?: string; message?: string; Message?: string };
    const code = json.__type?.split('#').pop();
    return [code, json.message ?? json.Message].filter(Boolean).join(': ').slice(0, 300) || `HTTP ${status}`;
  } catch {
    const code = tag(text, 'Code');
    const message = tag(text, 'Message');
    return [code, message].filter(Boolean).join(': ').slice(0, 300) || `HTTP ${status}`;
  }
}

export function createCloudWatchService(options: CloudWatchOptions): HealthService {
  const note = options.note ?? (() => undefined);
  const credentials = options.credentials ?? credentialsOf;

  async function send(service: 'monitoring' | 'logs' | 'ce', headers: Record<string, string>, body: string): Promise<string> {
    const settings = options.settings();
    // O Cost Explorer só atende em us-east-1, qualquer que seja a região dos recursos.
    const region = service === 'ce' ? COST_EXPLORER_REGION : settings.region;
    const { url, init } = await signed(service, region, await credentials(settings), headers, body, options.endpoint?.(service, region));
    const started = Date.now();
    const response = await options.fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const text = await response.text();
    // Nunca uma chave nem o que os logs dizem: só o serviço, a região e como terminou.
    note('cloudwatch', { service, region, status: response.status, ms: Date.now() - started });
    if (!response.ok) throw new Error(awsProblem(response.status, text));
    return text;
  }

  async function alarmsWith(prefix: string | undefined): Promise<CloudWatchAlarm[]> {
    const found: CloudWatchAlarm[] = [];
    let nextToken: string | undefined;
    for (let page = 0; page < ALARM_PAGES; page += 1) {
      const form = new URLSearchParams({ Action: 'DescribeAlarms', Version: '2010-08-01', MaxRecords: '100', 'AlarmTypes.member.1': 'MetricAlarm', 'AlarmTypes.member.2': 'CompositeAlarm' });
      if (prefix) form.set('AlarmNamePrefix', prefix);
      if (nextToken) form.set('NextToken', nextToken);
      const xml = await send('monitoring', { 'content-type': 'application/x-www-form-urlencoded; charset=utf-8' }, form.toString());
      const parsed = parseAlarms(xml);
      found.push(...parsed.alarms);
      nextToken = parsed.nextToken;
      if (!nextToken) break;
    }
    return found;
  }

  return {
    available: () => canSign(options.settings(), options.connected()),

    async alarms(prefixes) {
      const lists = await Promise.all((prefixes.length > 0 ? prefixes : [undefined]).map(alarmsWith));
      const byName = new Map(lists.flat().map((alarm) => [alarm.name, alarm]));
      return [...byName.values()];
    },

    async logErrors({ group, pattern, from, to }) {
      let count = 0;
      const samples: string[] = [];
      let nextToken: string | undefined;
      for (let page = 0; page < LOG_PAGES; page += 1) {
        const body = JSON.stringify({
          logGroupName: group,
          startTime: new Date(from).getTime(),
          endTime: new Date(to).getTime(),
          ...(pattern ? { filterPattern: pattern } : {}),
          limit: 1000,
          ...(nextToken ? { nextToken } : {}),
        });
        const text = await send('logs', { 'content-type': 'application/x-amz-json-1.1', 'x-amz-target': 'Logs_20140328.FilterLogEvents' }, body);
        const answer = JSON.parse(text) as { events?: Array<{ message?: string }>; nextToken?: string };
        const events = answer.events ?? [];
        count += events.length;
        for (const event of events) if (samples.length < 3 && event.message) samples.push(event.message.trim());
        nextToken = answer.nextToken;
        if (!nextToken) break;
      }
      return { count, samples, more: Boolean(nextToken) && count > 0 };
    },

    async costs({ tagKey, start, end }) {
      const results: Array<{ day: string; estimated?: boolean; groups: Array<{ key: string; amount: number }> }> = [];
      let unit = 'USD';
      let nextPageToken: string | undefined;
      for (let page = 0; page < COST_PAGES; page += 1) {
        const body = JSON.stringify({
          TimePeriod: { Start: start, End: end },
          Granularity: 'DAILY',
          Metrics: ['UnblendedCost'],
          GroupBy: [{ Type: 'TAG', Key: tagKey }],
          ...(nextPageToken ? { NextPageToken: nextPageToken } : {}),
        });
        const text = await send('ce', { 'content-type': 'application/x-amz-json-1.1', 'x-amz-target': 'AWSInsightsIndexService.GetCostAndUsage' }, body);
        const answer = parseCostAnswer(text);
        if (answer.unit) unit = answer.unit;
        for (const result of answer.results) {
          const known = results.find((each) => each.day === result.day);
          if (known) known.groups.push(...result.groups);
          else results.push(result);
        }
        nextPageToken = answer.nextPageToken;
        if (!nextPageToken) break;
      }
      return { unit, results };
    },
  };
}

interface CostAmount {
  Amount?: string;
  Unit?: string;
}

/** Uma resposta do GetCostAndUsage: por dia, cada grupo ("tag$valor") com o custo. */
export function parseCostAnswer(text: string): { unit?: string; nextPageToken?: string; results: Array<{ day: string; estimated?: boolean; groups: Array<{ key: string; amount: number }> }> } {
  const json = JSON.parse(text) as {
    NextPageToken?: string;
    ResultsByTime?: Array<{ TimePeriod?: { Start?: string }; Estimated?: boolean; Groups?: Array<{ Keys?: string[]; Metrics?: Record<string, CostAmount> }> }>;
  };
  let unit: string | undefined;
  const results = (json.ResultsByTime ?? []).flatMap((result) => {
    const day = result.TimePeriod?.Start;
    if (!day) return [];
    const groups = (result.Groups ?? []).flatMap((group) => {
      const metric = group.Metrics?.['UnblendedCost'];
      const amount = Number(metric?.Amount);
      if (!Number.isFinite(amount)) return [];
      unit ??= metric?.Unit;
      return [{ key: group.Keys?.[0] ?? '', amount }];
    });
    return [{ day, ...(result.Estimated ? { estimated: true } : {}), groups }];
  });
  return { ...(unit ? { unit } : {}), ...(json.NextPageToken ? { nextPageToken: json.NextPageToken } : {}), results };
}
