/**
 * Quanto o Maestro consulta: quantos pedidos o app faz a cada serviço de fora
 * (Azure DevOps, Microsoft 365, Datadog, AWS, GitHub), hora a hora, e quão
 * perto está do limite de cada um.
 *
 * Com tanta coisa conferindo a cada poucos minutos, o risco é o Azure DevOps
 * ou o Microsoft Graph segurarem os pedidos no meio do dia. O limite real de
 * cada serviço não é um número fixo de pedidos (o Azure DevOps mede "unidades"
 * numa janela de 5 minutos), então a régua é o que o próprio serviço diz: os
 * cabeçalhos X-RateLimit-Limit e X-RateLimit-Remaining, o X-RateLimit-Delay
 * ("estou atrasando você") e o 429 ("espere").
 *
 * Só fica na memória: nada daqui vai para o disco, e a contagem recomeça
 * quando o app abre de novo.
 */

export type UsageService = 'azure' | 'microsoft365' | 'datadog' | 'aws' | 'github' | 'login' | 'other';

/** A ordem em que os serviços aparecem quando empatam: o que mais pesa primeiro. */
export const USAGE_SERVICES: readonly UsageService[] = ['azure', 'microsoft365', 'datadog', 'aws', 'github', 'login', 'other'];

/** Um pedido que saiu do app, do jeito que o adaptador contou. Nunca o endereço inteiro nem o corpo. */
export interface UsageEvent {
  service: UsageService;
  at: string;
  status?: number;
  /** Não chegou resposta (sem rede, tempo esgotado). */
  failed?: boolean;
  /** O que o serviço disse do limite, quando disse. */
  limit?: number;
  remaining?: number;
  /** O Azure DevOps avisou que está atrasando os pedidos (X-RateLimit-Delay). */
  delayed?: boolean;
  /** Quantos segundos o serviço pediu para esperar (Retry-After). */
  retryAfterSeconds?: number;
}

/** Os pedidos de um serviço numa hora cheia. */
export interface UsageHour {
  /** O começo da hora, ISO ("2026-12-12T13:00:00.000Z"). */
  hour: string;
  service: UsageService;
  calls: number;
  /** Respostas 429: o serviço mandou esperar. */
  throttled: number;
  /** Sem resposta ou com erro do servidor (5xx). */
  failed: number;
}

/** O último recado de cada serviço sobre o limite. */
export interface UsageSignal {
  at: string;
  limit?: number;
  remaining?: number;
  delayedAt?: string;
  throttledAt?: string;
  /** Até quando o serviço pediu para esperar. */
  waitUntil?: string;
}

export interface UsageLog {
  /** Desde quando o app conta (a hora em que abriu). */
  since: string;
  hours: UsageHour[];
  signals: Partial<Record<UsageService, UsageSignal>>;
  /** O computador está na bateria: as conferidas ficam mais espaçadas. */
  onBattery?: boolean;
}

/** Quantas horas o app guarda. */
export const USAGE_KEEP_HOURS = 48;
/** Um recado do serviço vale por este tempo: depois disso, já não diz como está agora. */
export const SIGNAL_FRESH_MS = 15 * 60_000;
/** A partir daqui do limite gasto, o serviço está "perto do limite". */
export const NEAR_SHARE = 0.8;

const HOST_SERVICE: readonly [RegExp, UsageService][] = [
  [/(^|\.)dev\.azure\.com$|(^|\.)visualstudio\.com$|(^|\.)vsassets\.io$|(^|\.)vsblob\.vsassets\.io$/i, 'azure'],
  [/(^|\.)graph\.microsoft\.com$/i, 'microsoft365'],
  [/(^|\.)login\.microsoftonline\.com$|(^|\.)login\.live\.com$|(^|\.)signin\.aws\.amazon\.com$|(^|\.)github\.com$/i, 'login'],
  [/(^|\.)datadoghq\.(com|eu)$|(^|\.)ddog-gov\.com$/i, 'datadog'],
  [/(^|\.)amazonaws\.com$|(^|\.)aws\.amazon\.com$|(^|\.)awsapps\.com$/i, 'aws'],
  [/(^|\.)api\.github\.com$|(^|\.)githubcopilot\.com$|(^|\.)githubusercontent\.com$|(^|\.)ghe\.com$/i, 'github'],
];

/** De que serviço é um endereço. Endereços que não são de fora (o próprio computador) não contam: `null`. */
export function serviceOf(url: string): UsageService | null {
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return null;
  }
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]') return null;
  // A API do GitHub vem antes do login do github.com.
  if (/(^|\.)api\.github\.com$/i.test(host)) return 'github';
  for (const [pattern, service] of HOST_SERVICE) if (pattern.test(host)) return service;
  return 'other';
}

/** O que os cabeçalhos de uma resposta dizem do limite. Aceita qualquer objeto com `get` (o Headers do fetch). */
export function limitHeaders(headers: { get(name: string): string | null } | undefined): Pick<UsageEvent, 'limit' | 'remaining' | 'delayed' | 'retryAfterSeconds'> {
  if (!headers) return {};
  const number = (name: string): number | undefined => {
    const raw = headers.get(name);
    if (raw === null || raw.trim() === '') return undefined;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 ? value : undefined;
  };
  const limit = number('x-ratelimit-limit');
  const remaining = number('x-ratelimit-remaining');
  const delay = number('x-ratelimit-delay');
  const retry = number('retry-after');
  return {
    ...(limit !== undefined ? { limit } : {}),
    ...(remaining !== undefined ? { remaining } : {}),
    ...(delay !== undefined && delay > 0 ? { delayed: true } : {}),
    ...(retry !== undefined ? { retryAfterSeconds: retry } : {}),
  };
}

const hourOf = (iso: string): string => {
  const date = new Date(iso);
  date.setUTCMinutes(0, 0, 0);
  return date.toISOString();
};

export const emptyUsage = (now: string): UsageLog => ({ since: now, hours: [], signals: {} });

/** Junta os pedidos novos ao que já foi contado, e esquece o que passou de 48 horas. */
export function addUsage(log: UsageLog, events: readonly UsageEvent[], now: string): UsageLog {
  if (events.length === 0) return log;
  const hours = new Map(log.hours.map((each) => [`${each.service}|${each.hour}`, { ...each }]));
  const signals: Partial<Record<UsageService, UsageSignal>> = { ...log.signals };
  for (const event of events) {
    const hour = hourOf(event.at);
    const key = `${event.service}|${hour}`;
    const bucket = hours.get(key) ?? { hour, service: event.service, calls: 0, throttled: 0, failed: 0 };
    bucket.calls += 1;
    if (event.status === 429) bucket.throttled += 1;
    if (event.failed || (event.status !== undefined && event.status >= 500)) bucket.failed += 1;
    hours.set(key, bucket);

    const said = event.limit !== undefined || event.remaining !== undefined || event.delayed || event.status === 429;
    if (!said) continue;
    const before = signals[event.service];
    const waitUntil = event.retryAfterSeconds !== undefined && (event.status === 429 || event.delayed) ? new Date(Date.parse(event.at) + event.retryAfterSeconds * 1000).toISOString() : undefined;
    signals[event.service] = {
      at: event.at,
      ...(event.limit !== undefined ? { limit: event.limit } : before?.limit !== undefined && event.remaining !== undefined ? { limit: before.limit } : {}),
      ...(event.remaining !== undefined ? { remaining: event.remaining } : {}),
      ...(event.delayed ? { delayedAt: event.at } : before?.delayedAt ? { delayedAt: before.delayedAt } : {}),
      ...(event.status === 429 ? { throttledAt: event.at } : before?.throttledAt ? { throttledAt: before.throttledAt } : {}),
      ...(waitUntil ? { waitUntil } : before?.waitUntil ? { waitUntil: before.waitUntil } : {}),
    };
  }
  const oldest = Date.parse(now) - USAGE_KEEP_HOURS * 3_600_000;
  const kept = [...hours.values()].filter((each) => Date.parse(each.hour) >= oldest).sort((a, b) => a.hour.localeCompare(b.hour) || a.service.localeCompare(b.service));
  return { ...log, hours: kept, signals };
}

export type UsageLevel = 'ok' | 'near' | 'blocked';

export interface UsageRow {
  service: UsageService;
  lastHour: number;
  today: number;
  /** As últimas 24 horas, da mais antiga à mais recente (a última é a hora de agora). */
  perHour: number[];
  /** Quantos 429 nas últimas 24 horas. */
  throttled24h: number;
  failed24h: number;
  /** Quanto do limite o serviço disse que foi gasto (0 a 1), quando disse há pouco. */
  share?: number;
  level: UsageLevel;
  /** Até quando esperar, quando o serviço mandou esperar há pouco. */
  waitUntil?: string;
}

export interface UsageReport {
  since: string;
  rows: UsageRow[];
  totalLastHour: number;
  totalToday: number;
  onBattery: boolean;
  /** O pior nível entre os serviços. */
  level: UsageLevel;
}

const LEVEL_RANK: Record<UsageLevel, number> = { ok: 0, near: 1, blocked: 2 };

/** O nível de um serviço agora, pelo último recado dele. */
export function levelOf(signal: UsageSignal | undefined, now: Date): { level: UsageLevel; share?: number; waitUntil?: string } {
  if (!signal) return { level: 'ok' };
  const fresh = (iso: string | undefined): boolean => iso !== undefined && now.getTime() - Date.parse(iso) <= SIGNAL_FRESH_MS;
  const share = fresh(signal.at) && signal.limit !== undefined && signal.limit > 0 && signal.remaining !== undefined ? Math.min(1, Math.max(0, 1 - signal.remaining / signal.limit)) : undefined;
  const waiting = signal.waitUntil !== undefined && Date.parse(signal.waitUntil) > now.getTime() ? signal.waitUntil : undefined;
  if (fresh(signal.throttledAt) || waiting) return { level: 'blocked', ...(share !== undefined ? { share } : {}), ...(waiting ? { waitUntil: waiting } : {}) };
  if (fresh(signal.delayedAt) || (share !== undefined && share >= NEAR_SHARE)) return { level: 'near', ...(share !== undefined ? { share } : {}) };
  return { level: 'ok', ...(share !== undefined ? { share } : {}) };
}

/** O que a tela mostra: cada serviço com a última hora, o dia, as 24 horas e o nível. */
export function usageReport(log: UsageLog | undefined, now: Date, startOfDay: Date): UsageReport {
  const since = log?.since ?? now.toISOString();
  const hours = log?.hours ?? [];
  const thisHour = new Date(now);
  thisHour.setUTCMinutes(0, 0, 0);
  const first = thisHour.getTime() - 23 * 3_600_000;
  const services = new Set<UsageService>([...hours.map((each) => each.service), ...(Object.keys(log?.signals ?? {}) as UsageService[])]);
  const rows: UsageRow[] = [...services].map((service) => {
    const mine = hours.filter((each) => each.service === service);
    const perHour = Array.from({ length: 24 }, (_, index) => {
      const at = first + index * 3_600_000;
      return mine.filter((each) => Date.parse(each.hour) === at).reduce((sum, each) => sum + each.calls, 0);
    });
    const last24 = mine.filter((each) => Date.parse(each.hour) >= first);
    const { level, share, waitUntil } = levelOf(log?.signals[service], now);
    return {
      service,
      lastHour: perHour[23] ?? 0,
      today: mine.filter((each) => Date.parse(each.hour) + 3_600_000 > startOfDay.getTime()).reduce((sum, each) => sum + each.calls, 0),
      perHour,
      throttled24h: last24.reduce((sum, each) => sum + each.throttled, 0),
      failed24h: last24.reduce((sum, each) => sum + each.failed, 0),
      level,
      ...(share !== undefined ? { share } : {}),
      ...(waitUntil ? { waitUntil } : {}),
    };
  });
  rows.sort((a, b) => LEVEL_RANK[b.level] - LEVEL_RANK[a.level] || b.today - a.today || USAGE_SERVICES.indexOf(a.service) - USAGE_SERVICES.indexOf(b.service));
  return {
    since,
    rows,
    totalLastHour: rows.reduce((sum, row) => sum + row.lastHour, 0),
    totalToday: rows.reduce((sum, row) => sum + row.today, 0),
    onBattery: Boolean(log?.onBattery),
    level: rows.reduce<UsageLevel>((worst, row) => (LEVEL_RANK[row.level] > LEVEL_RANK[worst] ? row.level : worst), 'ok'),
  };
}

/** Os serviços que pedem aviso no sino: perto do limite ou mandando esperar. */
export function usageWarnings(report: UsageReport): UsageRow[] {
  return report.rows.filter((row) => row.level !== 'ok' && row.service !== 'other' && row.service !== 'login');
}

/**
 * De quanto em quanto tempo uma conferida roda: o tempo normal, dobrado na
 * bateria (quando a pessoa deixa) e dobrado de novo quando o serviço dela está
 * perto do limite ou mandou esperar. Nunca menos que o normal.
 */
export function pacedEvery(baseMs: number, options: { onBattery: boolean; paceOnBattery: boolean; level?: UsageLevel }): number {
  let factor = 1;
  if (options.onBattery && options.paceOnBattery) factor *= 2;
  if (options.level === 'near') factor *= 2;
  if (options.level === 'blocked') factor *= 4;
  return baseMs * factor;
}
