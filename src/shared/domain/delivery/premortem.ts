import type { Snapshot } from '../snapshot';
import type { Release } from '../model';
import type { RiskFacts } from './risk';
import { sensitiveKindOf } from './risk';
import { cleanText, isRecord, jsonIn } from '../checkin/answers';
import { addAlerts } from '../control/alerts';
import type { AlertContext, AlertDraft } from '../control/alerts';
import { t } from '../../presentation/textos';

/**
 * O pré-mortem da Subida (ideia 5, 15/12): antes de agendar, o Maestro imagina
 * que a Subida deu errado amanhã e escreve os três jeitos mais prováveis, cada
 * um com como perceber (o sinal) e o que fazer (o plano). A nota de risco diz
 * *quanto*; o pré-mortem diz *o quê* e *como perceber*.
 *
 * Com "Vigiar esses sinais e agendar", os sinais ficam na Subida e o app os
 * confere sozinho na primeira hora depois de ela ficar no ar (e o "demorou
 * demais" desde a hora marcada): o que disparar vira aviso, e a sala de guerra
 * de um erro causado por ela já abre com o pré-mortem.
 */

/** Como perceber, numa forma que o app consegue conferir sozinho. */
export type PremortemSignal =
  /** Erros nos logs acima de tanto: os do Datadog para o serviço, ou os da saúde da Subida (AWS) sem serviço. */
  | { kind: 'errors'; above: number; service?: string }
  /** Um monitor do Datadog do serviço em alerta. */
  | { kind: 'monitor'; service: string }
  /** Um alarme do CloudWatch disparou depois da Subida. */
  | { kind: 'alarm' }
  /** A Subida não ficou no ar em tantos minutos depois da hora marcada. */
  | { kind: 'slow'; minutes: number }
  /** A pipeline de produção falhou. */
  | { kind: 'pipeline' };

export type PremortemSignalKind = PremortemSignal['kind'];
export const SIGNAL_KINDS: readonly PremortemSignalKind[] = ['errors', 'monitor', 'alarm', 'slow', 'pipeline'];

export type Likelihood = 'high' | 'medium' | 'low';

export interface PremortemRisk {
  id: string;
  /** O jeito de dar errado, curto ("Timeout em cadeia"). */
  title: string;
  likelihood: Likelihood;
  /** Como perceber, em palavras ("erros 504 no Datadog acima de 20 por hora"). */
  how: string;
  /** O que fazer se acontecer. */
  plan: string;
  signal: PremortemSignal;
  /** Quando o sinal disparou depois da Subida (o aviso já saiu). */
  trippedAt?: string;
}

export interface Premortem {
  at: string;
  by: 'ai' | 'rules';
  risks: PremortemRisk[];
  /** "Vigiar esses sinais": o app confere na primeira hora. Sem isto, o pré-mortem só fica guardado. */
  watch: boolean;
  credits?: number;
  model?: string;
}

/** Quantos riscos: três, do mais provável ao menos. */
export const PREMORTEM_RISKS = 3;
/** Por quanto tempo depois de ficar no ar os sinais são vigiados. */
export const PREMORTEM_WATCH_MINUTES = 60;

/** O que o app pode vigiar nesta Subida: os serviços do Datadog e se há alarmes da AWS configurados. */
export interface WatchableSignals {
  services: string[];
  alarms: boolean;
}

export function watchableSignals(snapshot: Pick<Snapshot, 'datadog' | 'variables'>, alarms: boolean): WatchableSignals {
  return { services: (snapshot.datadog?.services ?? []).map((service) => service.name), alarms };
}

const LIKELIHOODS: readonly Likelihood[] = ['high', 'medium', 'low'];

/** Um sinal vindo da IA, conferido: um tipo que existe e um serviço que o app conhece. */
export function readSignal(value: unknown, can: WatchableSignals): PremortemSignal | null {
  if (!isRecord(value)) return null;
  const kind = SIGNAL_KINDS.find((each) => each === value['kind']);
  const service = typeof value['service'] === 'string' ? can.services.find((name) => name.toLowerCase() === String(value['service']).toLowerCase()) : undefined;
  const number = (key: string, min: number, max: number, fallback: number): number => {
    const raw = Number(value[key]);
    return Number.isFinite(raw) ? Math.min(max, Math.max(min, Math.round(raw))) : fallback;
  };
  switch (kind) {
    case 'errors':
      return { kind, above: number('above', 1, 100_000, 20), ...(service ? { service } : {}) };
    case 'monitor':
      return service ? { kind, service } : null;
    case 'alarm':
      return can.alarms ? { kind } : null;
    case 'slow':
      return { kind, minutes: number('minutes', 5, 240, 20) };
    case 'pipeline':
      return { kind };
    default:
      return null;
  }
}

/** A resposta da IA, conferida: três riscos com sinal que o app sabe vigiar. `null` quando não serve. */
export function readPremortemAnswer(raw: unknown, can: WatchableSignals): Array<Omit<PremortemRisk, 'id'>> | null {
  const parsed = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (!isRecord(parsed) || !Array.isArray(parsed['risks'])) return null;
  const risks = parsed['risks'].flatMap((entry): Array<Omit<PremortemRisk, 'id'>> => {
    if (!isRecord(entry)) return [];
    const title = cleanText(entry['title'], 90, { oneLine: true });
    const how = cleanText(entry['how'], 220, { oneLine: true });
    const plan = cleanText(entry['plan'], 220, { oneLine: true });
    const signal = readSignal(entry['signal'], can) ?? { kind: 'pipeline' as const };
    if (!title || !plan) return [];
    const likelihood = LIKELIHOODS.find((each) => each === entry['likelihood']) ?? 'medium';
    return [{ title, likelihood, how: how || title, plan, signal }];
  });
  return risks.length > 0 ? risks.slice(0, PREMORTEM_RISKS) : null;
}

/** O que as regras sabem para o pré-mortem sem IA: o que o Git disse e o passado do sistema. */
export interface PremortemFacts {
  risk: RiskFacts;
  /** Os erros em produção do mesmo sistema nos últimos meses: o alarme e, quando houve, a Subida que causou. */
  incidents: Array<{ alarm: string; at: string; service?: string }>;
  /** Os bugs que voltaram (ligados a uma entrega): o título do bug. */
  returned: string[];
  can: WatchableSignals;
}

/** O que as palavras dos riscos pelas regras precisam (vêm dos textos). */
export interface PremortemWords {
  database: { title: string; how: (minutes: number) => string; plan: string };
  config: { title: string; how: string; plan: string };
  hot: { title: (file: string) => string; how: (service?: string) => string; plan: string };
  incident: { title: (alarm: string) => string; how: (service: string) => string; plan: string };
  returned: { title: (bug: string) => string; how: string; plan: string };
  big: { title: string; how: (alarms: boolean) => string; plan: string };
  pipeline: { title: string; how: string; plan: string };
}

/**
 * Os três riscos pelas regras, quando a IA não está (ou não respondeu): script
 * de banco, configuração, arquivos que já quebraram, um erro que já aconteceu,
 * um bug que voltou, a mudança grande, a pipeline. Os que têm mais a ver com o
 * que sobe vêm primeiro.
 */
export function premortemByRules(facts: PremortemFacts, words: PremortemWords): Array<Omit<PremortemRisk, 'id'>> {
  const files = facts.risk.files;
  const kinds = new Set(files.flatMap((file) => {
    const kind = sensitiveKindOf(file.path);
    return kind ? [kind] : [];
  }));
  const lines = files.reduce((sum, file) => sum + file.added + file.removed, 0);
  const hot = Object.entries(facts.risk.bugFixes).sort((a, b) => b[1] - a[1])[0];
  const service = facts.can.services[0];
  const errorsSignal = (): PremortemSignal => ({ kind: 'errors', above: 20, ...(service ? { service } : {}) });
  const found: Array<Omit<PremortemRisk, 'id'>> = [];
  if (kinds.has('database')) found.push({ title: words.database.title, likelihood: 'high', how: words.database.how(15), plan: words.database.plan, signal: { kind: 'slow', minutes: 15 } });
  if (hot && hot[1] > 0) {
    const file = hot[0].split(':').pop()!.split('/').pop()!;
    found.push({ title: words.hot.title(file), likelihood: hot[1] >= 3 ? 'high' : 'medium', how: words.hot.how(service), plan: words.hot.plan, signal: errorsSignal() });
  }
  const incident = facts.incidents[0];
  if (incident) {
    const watched = incident.service && facts.can.services.includes(incident.service) ? incident.service : service;
    found.push({ title: words.incident.title(incident.alarm), likelihood: 'medium', how: watched ? words.incident.how(watched) : words.big.how(facts.can.alarms), plan: words.incident.plan, signal: watched ? { kind: 'monitor', service: watched } : facts.can.alarms ? { kind: 'alarm' } : { kind: 'pipeline' } });
  }
  if (kinds.has('config') || kinds.has('infra')) found.push({ title: words.config.title, likelihood: 'medium', how: words.config.how, plan: words.config.plan, signal: { kind: 'pipeline' } });
  const returned = facts.returned[0];
  if (returned) found.push({ title: words.returned.title(returned), likelihood: 'medium', how: words.returned.how, plan: words.returned.plan, signal: errorsSignal() });
  if (lines >= 300 || files.length >= 15) found.push({ title: words.big.title, likelihood: 'medium', how: words.big.how(facts.can.alarms), plan: words.big.plan, signal: facts.can.alarms ? { kind: 'alarm' } : errorsSignal() });
  // Sempre três: o que falta é o de sempre, a pipeline de produção e os erros logo depois.
  found.push({ title: words.pipeline.title, likelihood: 'low', how: words.pipeline.how, plan: words.pipeline.plan, signal: { kind: 'pipeline' } });
  found.push({ title: words.big.title, likelihood: 'low', how: words.big.how(facts.can.alarms), plan: words.big.plan, signal: facts.can.alarms ? { kind: 'alarm' } : errorsSignal() });
  const unique = found.filter((risk, index) => found.findIndex((other) => other.title === risk.title) === index);
  const order = (likelihood: Likelihood): number => LIKELIHOODS.indexOf(likelihood);
  return unique
    .map((risk, index) => ({ risk, index }))
    .sort((a, b) => order(a.risk.likelihood) - order(b.risk.likelihood) || a.index - b.index)
    .slice(0, PREMORTEM_RISKS)
    .map(({ risk }) => risk);
}

/* ------------------------------------------------------------- vigiando */

/** A partir de quando a Subida está no ar, para a janela dos sinais. */
export function liveSince(release: Pick<Release, 'status' | 'health' | 'updatedAt'>): string | undefined {
  if (release.status !== 'live') return undefined;
  return release.health?.startedAt ?? release.updatedAt;
}

const minutesSince = (from: string, now: string): number => (Date.parse(now) - Date.parse(from)) / 60_000;

/** Antes de ficar no ar: o "demorou demais" e a pipeline que falhou contam aqui. */
const ON_THE_WAY: ReadonlySet<Release['status']> = new Set(['preparing', 'armed', 'pr-open', 'waiting-pipeline', 'pipeline-running', 'pipeline-failed']);

/** Se o sinal disparou agora, pelo que o app sabe (o Datadog, a saúde da Subida, o estado dela). */
export function signalTripped(signal: PremortemSignal, release: Release, snapshot: Pick<Snapshot, 'datadog'>, now: string): boolean {
  const since = liveSince(release);
  const inWindow = since !== undefined && minutesSince(since, now) >= 0 && minutesSince(since, now) <= PREMORTEM_WATCH_MINUTES;
  switch (signal.kind) {
    case 'slow': {
      if (!ON_THE_WAY.has(release.status) || !release.scheduledFor) return false;
      return minutesSince(release.scheduledFor, now) > signal.minutes;
    }
    case 'pipeline':
      return release.status === 'pipeline-failed';
    case 'alarm':
      return inWindow && (release.health?.firedAfter.length ?? 0) > 0;
    case 'monitor': {
      if (!inWindow) return false;
      const service = snapshot.datadog?.services.find((each) => each.name === signal.service);
      return Boolean(service && service.state === 'alert');
    }
    case 'errors': {
      if (!inWindow) return false;
      if (signal.service) {
        const service = snapshot.datadog?.services.find((each) => each.name === signal.service);
        return (service?.errors ?? 0) > signal.above;
      }
      return (release.health?.errors ?? []).reduce((sum, group) => sum + group.count, 0) > signal.above;
    }
  }
}

/** Os textos do aviso de um sinal que disparou. */
export interface TripWords {
  title: (risk: string) => string;
  body: (how: string, plan: string, release: string) => string;
}

/**
 * Confere os sinais das Subidas vigiadas: o que disparou ganha a hora e vira
 * aviso (uma vez só). Devolve o mesmo retrato quando nada mudou.
 */
export function withPremortemTrips(snapshot: Snapshot, now: string, words: TripWords): { snapshot: Snapshot; alerts: AlertDraft[] } {
  const alerts: AlertDraft[] = [];
  let changed = false;
  const releases = snapshot.releases.map((release) => {
    const premortem = release.premortem;
    if (!premortem?.watch || premortem.risks.every((risk) => risk.trippedAt)) return release;
    let touched = false;
    const risks = premortem.risks.map((risk) => {
      if (risk.trippedAt || !signalTripped(risk.signal, release, snapshot, now)) return risk;
      touched = true;
      alerts.push({
        key: `premortem:${release.id}:${risk.id}`,
        group: 'health',
        title: words.title(risk.title),
        body: words.body(risk.how, risk.plan, release.name),
        tone: 'danger',
        target: { kind: 'release', releaseId: release.id },
        system: true,
      });
      return { ...risk, trippedAt: now };
    });
    if (!touched) return release;
    changed = true;
    return { ...release, premortem: { ...premortem, risks } };
  });
  return { snapshot: changed ? { ...snapshot, releases } : snapshot, alerts };
}

/** Um pré-mortem guardado, conferido (da Subida no arquivo). */
export function readPremortem(value: unknown): Premortem | undefined {
  if (!isRecord(value) || typeof value['at'] !== 'string' || !Array.isArray(value['risks'])) return undefined;
  const can: WatchableSignals = { services: [], alarms: true };
  const risks = value['risks'].flatMap((entry, index): PremortemRisk[] => {
    if (!isRecord(entry) || typeof entry['title'] !== 'string' || typeof entry['plan'] !== 'string') return [];
    const signalValue = entry['signal'];
    // O serviço guardado vale: ele foi conferido quando o pré-mortem foi feito.
    const service = isRecord(signalValue) && typeof signalValue['service'] === 'string' ? signalValue['service'] : undefined;
    const signal = readSignal(signalValue, { ...can, services: service ? [service] : [] }) ?? { kind: 'pipeline' as const };
    return [
      {
        id: typeof entry['id'] === 'string' ? entry['id'] : `r${index + 1}`,
        title: entry['title'],
        likelihood: LIKELIHOODS.find((each) => each === entry['likelihood']) ?? 'medium',
        how: typeof entry['how'] === 'string' ? entry['how'] : entry['title'],
        plan: entry['plan'],
        signal,
        ...(typeof entry['trippedAt'] === 'string' ? { trippedAt: entry['trippedAt'] } : {}),
      },
    ];
  });
  return {
    at: value['at'],
    by: value['by'] === 'ai' ? 'ai' : 'rules',
    risks: risks.slice(0, PREMORTEM_RISKS),
    watch: value['watch'] === true,
    ...(typeof value['credits'] === 'number' ? { credits: value['credits'] } : {}),
    ...(typeof value['model'] === 'string' ? { model: value['model'] } : {}),
  };
}

/** No motor, a cada mudança: confere os sinais e manda o que disparou para a caixa de avisos. */
export function withPremortemWatch(snapshot: Snapshot, context: AlertContext): Snapshot {
  if (!snapshot.releases.some((release) => release.premortem?.watch)) return snapshot;
  const { snapshot: next, alerts } = withPremortemTrips(snapshot, context.now, t.premortem.trip);
  return alerts.length > 0 ? addAlerts(next, alerts, context) : next;
}
