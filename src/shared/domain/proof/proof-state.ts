import { redactSecrets } from '../../kernel/redact';
import { t } from '../../presentation/textos';
import type { ConnectionProblemKind } from '../connections/model';
import { FEATURES, featureInfo } from './catalog';
import type { CheckItem, ProofConnection, ProofState, RealFeatureId, RealUse, RehearsalTarget, RehearsedAction } from './model';
import { REHEARSED_KEEP, REHEARSAL_TARGETS } from './model';

/**
 * As regras de "Pôr à prova": anotar o uso real sem gravar o arquivo a cada
 * pedido, guardar o que o ensaio segurou sem repetir a mesma linha, e dizer em
 * português por que uma leitura não funcionou.
 */

export const EMPTY_PROOF: ProofState = { use: {} };

/** Um uso que deu certo de novo só é anotado se a última anotação tem mais que isto: o app pede a cada minuto. */
export const USE_EVERY_MS = 15 * 60_000;
/** O mesmo pedido segurado de novo dentro deste tempo soma na mesma linha (uma fila que tenta de novo). */
export const REHEARSED_SAME_MS = 60 * 60_000;

const age = (at: string | undefined, now: string): number => (at ? new Date(now).getTime() - new Date(at).getTime() : Number.POSITIVE_INFINITY);

/** O que o serviço disse, para guardar: sem segredo e curto. */
export const problemText = (error: unknown): string => redactSecrets(String((error as Error)?.message ?? error)).replace(/\s+/g, ' ').trim().slice(0, 240);

export type UseOutcome = { ok: true } | { ok: false; problem: string } | { rehearsed: true };

/**
 * Anota que uma função rodou de verdade. Devolve o mesmo objeto quando nada
 * que a tela mostre mudou: assim o arquivo não é gravado a cada minuto.
 */
export function noteUse(proof: ProofState | undefined, feature: RealFeatureId, outcome: UseOutcome, now: string): ProofState {
  const state = proof ?? EMPTY_PROOF;
  const was: RealUse = state.use[feature] ?? {};
  let next: RealUse | null = null;
  if ('rehearsed' in outcome) {
    if (age(was.lastRehearsedAt, now) >= USE_EVERY_MS) next = { ...was, lastRehearsedAt: now };
  } else if (outcome.ok) {
    const recovered = Boolean(was.lastFailAt && (!was.lastOkAt || was.lastFailAt > was.lastOkAt));
    if (!was.lastOkAt || recovered || age(was.lastOkAt, now) >= USE_EVERY_MS) next = { ...was, ...(was.firstOkAt ? {} : { firstOkAt: now }), lastOkAt: now };
  } else {
    const broke = !was.lastFailAt || (was.lastOkAt !== undefined && was.lastOkAt > was.lastFailAt);
    if (broke || was.lastProblem !== outcome.problem || age(was.lastFailAt, now) >= USE_EVERY_MS) next = { ...was, lastFailAt: now, lastProblem: outcome.problem };
  }
  if (!next) return state;
  return { ...state, use: { ...state.use, [feature]: next } };
}

export const isRehearsing = (proof: ProofState | undefined, target: RehearsalTarget): boolean => proof?.rehearsal?.[target] === true;

export const rehearsingTargets = (proof: ProofState | undefined): RehearsalTarget[] => REHEARSAL_TARGETS.filter((target) => isRehearsing(proof, target));

export function setRehearsal(proof: ProofState | undefined, target: RehearsalTarget, on: boolean): ProofState {
  const state = proof ?? EMPTY_PROOF;
  return { ...state, rehearsal: { ...state.rehearsal, [target]: on } };
}

/** Guarda o que o ensaio segurou. O mesmo pedido de novo, há pouco, soma na mesma linha. */
export function noteRehearsed(proof: ProofState | undefined, action: Omit<RehearsedAction, 'id' | 'at' | 'times'>, context: { now: string; newId: (prefix: string) => string }): { proof: ProofState; entry: RehearsedAction; fresh: boolean } {
  const state = noteUse(proof, action.feature, { rehearsed: true }, context.now);
  const list = state.rehearsed ?? [];
  const same = list.find(
    (each) => each.feature === action.feature && each.title === action.title && each.details.join('\n') === action.details.join('\n') && age(each.lastAt ?? each.at, context.now) < REHEARSED_SAME_MS,
  );
  if (same) {
    const entry = { ...same, times: same.times + 1, lastAt: context.now };
    return { proof: { ...state, rehearsed: list.map((each) => (each.id === same.id ? entry : each)) }, entry, fresh: false };
  }
  const entry: RehearsedAction = { ...action, id: context.newId('ens'), at: context.now, times: 1 };
  return { proof: { ...state, rehearsed: [entry, ...list].slice(0, REHEARSED_KEEP) }, entry, fresh: true };
}

/* ---------------------------------------------------- o que já rodou */

export type UseStatus = 'never' | 'ok' | 'failed' | 'rehearsed';

export interface UseRow {
  feature: RealFeatureId;
  connection: ProofConnection;
  writes: boolean;
  status: UseStatus;
  /** A última vez que rodou (deu certo, falhou ou foi ensaiada). */
  lastAt?: string;
  use: RealUse;
}

export function useStatus(use: RealUse | undefined): UseStatus {
  if (!use) return 'never';
  const { lastOkAt, lastFailAt, lastRehearsedAt } = use;
  if (lastFailAt && (!lastOkAt || lastFailAt > lastOkAt)) return 'failed';
  if (lastOkAt) return 'ok';
  if (lastRehearsedAt) return 'rehearsed';
  return 'never';
}

/** Cada função, na ordem do catálogo (agrupada por conexão). */
export function useRows(proof: ProofState | undefined): UseRow[] {
  return FEATURES.map((feature) => {
    const use = proof?.use[feature.id] ?? {};
    const times = [use.lastOkAt, use.lastFailAt, use.lastRehearsedAt].filter((at): at is string => Boolean(at)).sort();
    return { feature: feature.id, connection: feature.connection, writes: Boolean(feature.writes), status: useStatus(proof?.use[feature.id]), ...(times.length > 0 ? { lastAt: times[times.length - 1] } : {}), use };
  });
}

export function useCounts(rows: readonly UseRow[]): Record<UseStatus, number> {
  const counts: Record<UseStatus, number> = { never: 0, ok: 0, failed: 0, rehearsed: 0 };
  for (const row of rows) counts[row.status] += 1;
  return counts;
}

export const writesOf = (feature: RealFeatureId): RehearsalTarget | undefined => featureInfo(feature).writes;

/* --------------------------------------------- por que não funcionou */

const CONNECT_KINDS = new Set(Object.keys(t.connections.problem));

/** O número HTTP que o erro diz, quando diz ("403", "status 401", "HTTP 404"). */
function statusOf(error: unknown, text: string): number | undefined {
  const raw = error as { status?: unknown; statusCode?: unknown; $metadata?: { httpStatusCode?: unknown } };
  for (const value of [raw?.status, raw?.statusCode, raw?.$metadata?.httpStatusCode]) if (typeof value === 'number') return value;
  const match = /\b(?:HTTP|status|code)?\s*[:(]?\s*\b(401|403|404|408|429|5\d\d)\b/i.exec(text);
  return match ? Number(match[1]) : undefined;
}

/**
 * Por que uma leitura não funcionou, em português, com o que fazer.
 * `permission` é a permissão de que aquela leitura precisa.
 */
export function reasonOf(error: unknown, permission: string, timeoutSeconds: number): string {
  const r = t.proof.check.reason;
  const kind = (error as { kind?: unknown })?.kind;
  if ((error as Error)?.name === 'ConnectError' && typeof kind === 'string' && CONNECT_KINDS.has(kind)) {
    const [headline, fix] = t.connections.problem[kind as ConnectionProblemKind];
    if (kind === 'no-access' || kind === 'teams-no-chat' || kind === 'm365-no-calendar') return `${r.permission(permission)} ${fix}`;
    return `${headline} ${fix}`;
  }
  const name = String((error as Error)?.name ?? '');
  const text = String((error as Error)?.message ?? error);
  if (name === 'TimeoutError' || /timed? ?out|tempo esgotado/i.test(text)) return r.timeout(timeoutSeconds);
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|EAI_AGAIN|ETIMEDOUT|fetch failed|network|ERR_(NAME|INTERNET|CONNECTION|PROXY|TUNNEL)/i.test(text)) return r.network;
  const status = statusOf(error, text);
  if (status === 401 || /unauthori[sz]ed|expired ?token|invalid_grant|ExpiredToken|login again/i.test(text)) return r.login;
  if (status === 403 || /AccessDenied|forbidden|not authori[sz]ed|permission/i.test(text)) return r.permission(permission);
  if (status === 404 || /not ?found|ResourceNotFound|NoSuchEntity/i.test(text)) return r.notFound;
  if (status === 429 || /throttl|too many requests|rate ?limit/i.test(text)) return r.throttled;
  return r.said(problemText(error).slice(0, 180));
}

/** Os números do resumo da conferência. */
export function checkCounts(items: readonly CheckItem[]): { ok: number; warn: number; fail: number; skipped: number; running: number } {
  const counts = { ok: 0, warn: 0, fail: 0, skipped: 0, running: 0 };
  for (const item of items) {
    if (item.status === 'ok') counts.ok += 1;
    else if (item.status === 'warn') counts.warn += 1;
    else if (item.status === 'fail') counts.fail += 1;
    else if (item.status === 'skipped') counts.skipped += 1;
    else counts.running += 1;
  }
  return counts;
}

/* ------------------------------------------------- guardado no arquivo */

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const optional = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);
const FEATURE_IDS = new Set<string>(FEATURES.map((feature) => feature.id));
const CHECK_STATUSES = new Set(['waiting', 'running', 'ok', 'warn', 'fail', 'skipped']);
const CONNECTIONS = new Set(['azure', 'git', 'teams', 'calendar', 'aws', 'datadog', 'databases', 'copilot', 'bedrock', 'vscode', 'updater', 'internet']);
/** Nomes antigos (até a 0.35): a entrada na AWS se chamava "bedrock" também na função e na leitura. */
const OLD_FEATURE: Readonly<Record<string, RealFeatureId>> = { bedrock: 'aws-sign-in' };
const OLD_CHECK: Readonly<Record<string, string>> = { bedrock: 'aws-account' };

/** Uma leitura que estava andando quando o app fechou fica dita como interrompida. */
function finishedItem(item: CheckItem): CheckItem {
  if (item.status === 'waiting' || item.status === 'running') return { ...item, status: 'skipped', said: t.proof.check.interrupted };
  return item;
}

/** O que foi guardado, conferido: o que não se reconhece fica de fora, nunca quebra a abertura. */
export function readProof(raw: unknown): ProofState | undefined {
  if (!isObject(raw)) return undefined;
  const use: ProofState['use'] = {};
  if (isObject(raw['use'])) {
    for (const [given, value] of Object.entries(raw['use'])) {
      const id = OLD_FEATURE[given] ?? given;
      if (!FEATURE_IDS.has(id) || !isObject(value)) continue;
      const entry: RealUse = {};
      for (const key of ['firstOkAt', 'lastOkAt', 'lastFailAt', 'lastProblem', 'lastRehearsedAt'] as const) {
        const text = optional(value[key]);
        if (text) entry[key] = text;
      }
      use[id as RealFeatureId] = entry;
    }
  }
  const rehearsal: Partial<Record<RehearsalTarget, boolean>> = {};
  if (isObject(raw['rehearsal'])) for (const target of REHEARSAL_TARGETS) if (raw['rehearsal'][target] === true) rehearsal[target] = true;
  const rehearsed = (Array.isArray(raw['rehearsed']) ? raw['rehearsed'] : []).flatMap((value): RehearsedAction[] => {
    if (!isObject(value) || typeof value['id'] !== 'string' || typeof value['at'] !== 'string' || typeof value['title'] !== 'string') return [];
    const feature = OLD_FEATURE[String(value['feature'])] ?? String(value['feature']);
    if (!FEATURE_IDS.has(feature) || !REHEARSAL_TARGETS.includes(value['target'] as RehearsalTarget)) return [];
    return [
      {
        id: value['id'],
        at: value['at'],
        ...(optional(value['lastAt']) ? { lastAt: optional(value['lastAt'])! } : {}),
        times: typeof value['times'] === 'number' && value['times'] >= 1 ? Math.floor(value['times']) : 1,
        target: value['target'] as RehearsalTarget,
        feature: feature as RealFeatureId,
        title: value['title'],
        details: (Array.isArray(value['details']) ? value['details'] : []).filter((line): line is string => typeof line === 'string').slice(0, 10),
      },
    ];
  });
  let check: ProofState['check'];
  if (isObject(raw['check']) && typeof raw['check']['startedAt'] === 'string') {
    const items = (Array.isArray(raw['check']['items']) ? raw['check']['items'] : []).flatMap((value): CheckItem[] => {
      if (!isObject(value) || typeof value['id'] !== 'string' || !CHECK_STATUSES.has(String(value['status'])) || !CONNECTIONS.has(String(value['connection']))) return [];
      // A voz do Polly saiu na 0.66.0: a leitura guardada dela some.
      if (value['id'] === 'polly') return [];
      const item: CheckItem = { id: (OLD_CHECK[value['id']] ?? value['id']) as CheckItem['id'], connection: value['connection'] as ProofConnection, status: value['status'] as CheckItem['status'] };
      for (const key of ['said', 'reason', 'detail', 'label'] as const) {
        const text = optional(value[key]);
        if (text) item[key] = text;
      }
      if (typeof value['ms'] === 'number') item.ms = value['ms'];
      return [finishedItem(item)];
    });
    check = { startedAt: raw['check']['startedAt'], finishedAt: optional(raw['check']['finishedAt']) ?? raw['check']['startedAt'], items };
  }
  return {
    use,
    ...(Object.keys(rehearsal).length > 0 ? { rehearsal } : {}),
    ...(rehearsed.length > 0 ? { rehearsed: rehearsed.slice(0, REHEARSED_KEEP) } : {}),
    ...(check ? { check } : {}),
  };
}
