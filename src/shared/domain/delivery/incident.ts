import type { HealthLogErrors, IncidentCause, ProductionIncident, Release, SystemDef, TaskDraft, Variable } from '../model';
import type { Snapshot } from '../snapshot';
import { variableValue } from '../connections/variables';
import { changesFromRelease, diagnose, mainSuspect } from './diagnosis';
import { healthConfig, liveSince } from './health';
import type { RepositoryChanges } from './diagnosis';
import { t } from '../../presentation/textos';

/**
 * Erro em produção vira card: quando um alarme do CloudWatch (ou um monitor
 * do Datadog) dispara (com ou sem Subida recente), o app junta os erros dos logs perto do disparo e a
 * provável causa (a Subida mais recente antes dele e o commit mais suspeito),
 * escreve a tarefa de bug e, conforme PRODUCAO_ERRO_CARD, cria o card no
 * Azure e chama o agente de bug ponta a ponta.
 *
 * Tudo aqui é regra, sem rede: quem pergunta à AWS é `application/delivery/incidents`.
 */

/** "desligado": não olha; "propor" (padrão): mostra na Sala e espera o clique; "fazer": cria o card e chama o agente sozinho. */
export type IncidentMode = 'desligado' | 'propor' | 'fazer';

export interface IncidentConfig {
  mode: IncidentMode;
  alarmPrefixes: string[];
  logGroups: string[];
  errorPattern: string;
}

/** Quantos minutos antes do disparo os logs são lidos: o erro costuma começar um pouco antes de o alarme virar. */
export const LOGS_BEFORE_MINUTES = 15;
/** Uma Subida no ar há mais que isso, quando o alarme disparou, não é suspeita. */
export const CAUSE_WINDOW_HOURS = 72;
/** Quantos erros em produção ficam guardados (os mais novos). */
export const INCIDENTS_KEPT = 30;
/** Quantas linhas de log de exemplo vão para o card, por grupo. */
const SAMPLES_IN_CARD = 3;

/** Os estados de um alarme do CloudWatch. */
export type AlarmState = 'OK' | 'ALARM' | 'INSUFFICIENT_DATA';

const MODES: readonly IncidentMode[] = ['desligado', 'propor', 'fazer'];

export function incidentConfig(variables: readonly Variable[]): IncidentConfig {
  const health = healthConfig(variables);
  const said = variableValue(variables, 'PRODUCAO_ERRO_CARD')?.trim().toLowerCase();
  const mode = MODES.find((each) => each === said) ?? 'propor';
  return { mode, alarmPrefixes: health.alarmPrefixes, logGroups: health.logGroups, errorPattern: health.errorPattern };
}

/** O que torna um disparo único: o mesmo alarme, desde o mesmo momento. */
export const incidentKey = (alarm: string, since: string): string => `${alarm}\n${new Date(since).toISOString()}`;

/**
 * Os alarmes que entraram em alarme e ainda não viraram um erro em produção.
 * Um alarme sem data (o CloudWatch sempre manda uma) conta a partir de agora.
 * `startedAt`: os disparos de antes de o app começar a olhar ficam de fora,
 * para não encher a Sala de alarmes velhos na primeira vez.
 */
export function newFirings(
  alarms: ReadonlyArray<{ name: string; state: AlarmState; reason?: string; since?: string }>,
  known: readonly ProductionIncident[],
  now: string,
  startedAt?: string,
): Array<{ name: string; reason?: string; since: string }> {
  const seen = new Set(known.map((incident) => incidentKey(incident.alarm, incident.since)));
  const floor = startedAt ? new Date(startedAt).getTime() : Number.NEGATIVE_INFINITY;
  return alarms
    .filter((alarm) => alarm.state === 'ALARM')
    .map((alarm) => ({ name: alarm.name, ...(alarm.reason ? { reason: alarm.reason.slice(0, 400) } : {}), since: alarm.since ?? now }))
    .filter((alarm) => !seen.has(incidentKey(alarm.name, alarm.since)) && new Date(alarm.since).getTime() >= floor);
}

/**
 * Os erros que voltaram ao normal: o alarme deles não está mais em alarme.
 * Pelo endereço também (o monitor do Datadog): um monitor sem nenhum grupo em
 * alarme fecha os erros dele, mesmo os que tinham outro nome.
 */
export function withCleared(
  incidents: readonly ProductionIncident[],
  alarms: ReadonlyArray<{ name: string; state: AlarmState; link?: string }>,
  now: string,
): ProductionIncident[] {
  const firing = new Set(alarms.filter((alarm) => alarm.state === 'ALARM').map((alarm) => alarm.name));
  const watched = new Set(alarms.map((alarm) => alarm.name));
  const links = new Set(alarms.flatMap((alarm) => (alarm.link ? [alarm.link] : [])));
  const firingLinks = new Set(alarms.flatMap((alarm) => (alarm.link && alarm.state === 'ALARM' ? [alarm.link] : [])));
  const over = (incident: ProductionIncident): boolean =>
    (watched.has(incident.alarm) && !firing.has(incident.alarm)) || (Boolean(incident.link) && links.has(incident.link!) && !firingLinks.has(incident.link!));
  return incidents.map((incident) => (!incident.clearedAt && over(incident) ? { ...incident, clearedAt: now } : incident));
}

/**
 * Os erros do Datadog guardados antes de o nome trazer os valores do grupo
 * (ainda com "{{queuename.name}}"): cada um ganha o nome de um grupo do mesmo
 * monitor que está em alarme e ainda não tem erro aberto, com o horário dele.
 * Os que sobram, sem grupo para ficar, se fecham.
 */
export function withTemplatesFilled(
  incidents: readonly ProductionIncident[],
  alarms: ReadonlyArray<{ name: string; state: AlarmState; since?: string; link?: string }>,
  now: string,
): ProductionIncident[] {
  const open = new Set(incidents.filter((incident) => !incident.clearedAt).map((incident) => incident.alarm));
  return incidents.map((incident) => {
    if (incident.clearedAt || !incident.link || !incident.alarm.includes('{{')) return incident;
    const alarm = alarms.find((each) => each.link === incident.link && each.state === 'ALARM' && !open.has(each.name));
    if (!alarm) return alarms.some((each) => each.link === incident.link) ? { ...incident, clearedAt: now } : incident;
    open.add(alarm.name);
    return { ...incident, alarm: alarm.name, ...(alarm.since ? { since: alarm.since } : {}) };
  });
}

/** A Subida que mais provavelmente causou: a última que ficou no ar antes do disparo, há até três dias. */
export function suspectRelease(releases: readonly Release[], since: string): Release | undefined {
  const at = new Date(since).getTime();
  return releases
    .filter((release) => release.status === 'live')
    .map((release) => ({ release, live: new Date(liveSince(release)).getTime() }))
    .filter(({ live }) => Number.isFinite(live) && live <= at && at - live <= CAUSE_WINDOW_HOURS * 3_600_000)
    .sort((a, b) => b.live - a.live)[0]?.release;
}

/**
 * A provável causa: a Subida suspeita e o commit dela que mais combina com o
 * alarme e os erros (o mesmo diagnóstico do rollback). `repositories`: os
 * commits com os arquivos, quando o git os leu; sem eles, só pelos títulos.
 */
export function causeOf(input: {
  releases: readonly Release[];
  alarm: string;
  reason?: string;
  since: string;
  logs: readonly HealthLogErrors[];
  at: string;
  repositories?: readonly RepositoryChanges[];
}): IncidentCause | undefined {
  const release = suspectRelease(input.releases, input.since);
  if (!release) return undefined;
  const health = { firing: [{ name: input.alarm, ...(input.reason ? { reason: input.reason } : {}), since: input.since }], firedAfter: [input.alarm], errors: [...input.logs], startedAt: liveSince(release) };
  const diagnosis = diagnose({ release, health, repositories: input.repositories ?? changesFromRelease(release), at: input.at });
  const top = mainSuspect(diagnosis) ?? mainSuspect(release.diagnosis);
  return {
    releaseId: release.id,
    release: release.name,
    liveAt: liveSince(release),
    ...(top ? { suspect: { repository: top.repository, sha: top.sha, subject: top.subject, ...(top.taskId ? { taskId: top.taskId } : {}) } } : {}),
    ...(top ? { confidence: diagnosis.suspects.length > 0 ? diagnosis.confidence : (release.diagnosis?.confidence ?? 'low') } : {}),
  };
}

const plain = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** Os pedaços de um nome que dizem algo ("portal-api-prod" → portal, api). */
const piecesOf = (text: string): string[] => plain(text).split(/[^a-z0-9]+/).filter((piece) => piece.length >= 3 && !['prod', 'production', 'producao', 'alarm', 'alarme', 'aws', 'lambda', 'ecs'].includes(piece));

/**
 * O sistema do erro: o das tarefas da Subida suspeita; senão, o sistema cujo
 * nome (ou o nome de um repositório dele) aparece no nome do alarme ou dos
 * grupos de logs; senão, o único sistema que houver.
 */
export function systemOfIncident(
  snapshot: Pick<Snapshot, 'systems' | 'repositories' | 'tasks' | 'releases'>,
  incident: Pick<ProductionIncident, 'alarm' | 'logs' | 'cause'>,
): SystemDef | undefined {
  const release = incident.cause ? (snapshot.releases ?? []).find((each) => each.id === incident.cause!.releaseId) : undefined;
  const suspectTask = incident.cause?.suspect?.taskId;
  const taskIds = suspectTask ? [suspectTask] : (release?.taskIds ?? []);
  for (const taskId of taskIds) {
    const systemId = snapshot.tasks.find((task) => task.id === taskId)?.systemId;
    const system = snapshot.systems.find((each) => each.id === systemId);
    if (system) return system;
  }
  const words = new Set([incident.alarm, ...incident.logs.map((each) => each.group)].flatMap(piecesOf));
  let best: { system: SystemDef; score: number } | undefined;
  for (const system of snapshot.systems) {
    const names = [system.name, ...snapshot.repositories.filter((repository) => system.repositoryIds.includes(repository.id)).map((repository) => repository.name)];
    const score = new Set(names.flatMap(piecesOf).filter((piece) => words.has(piece))).size;
    if (score > 0 && (!best || score > best.score)) best = { system, score };
  }
  if (best) return best.system;
  return snapshot.systems.length === 1 ? snapshot.systems[0] : undefined;
}

/** A tarefa de bug de um erro em produção: o que aconteceu, os erros dos logs e a provável causa, prontos para o card. */
export function incidentDraft(incident: ProductionIncident): TaskDraft {
  const words = t.incidents.card;
  const logs = incident.logs.filter((each) => each.count > 0);
  const source = incident.source ?? 'cloudwatch';
  const summary = [
    words.what(incident.alarm, incident.since, source),
    ...(incident.reason ? [words.reason(incident.reason, source)] : []),
    ...(incident.link ? [words.link(incident.link)] : []),
    '',
    ...(logs.length > 0
      ? [words.logsTitle, ...logs.flatMap((each) => [words.logGroup(each.group, each.count, Boolean(each.more)), ...each.samples.slice(0, SAMPLES_IN_CARD).map((line) => `    ${line}`)])]
      : [source === 'datadog' ? words.noLogsDatadog : words.noLogs]),
    '',
    ...(incident.cause
      ? [
          words.causeTitle,
          words.causeRelease(incident.cause.release, incident.cause.liveAt),
          ...(incident.cause.suspect ? [words.causeCommit(incident.cause.suspect.repository, incident.cause.suspect.sha, incident.cause.suspect.subject, incident.cause.confidence ?? 'low')] : []),
        ]
      : [words.noCause]),
    '',
    words.footer,
  ].join('\n');
  return {
    title: words.title(incident.alarm),
    summary,
    acceptance: [words.acceptAlarm(incident.alarm), ...(logs.length > 0 ? [words.acceptLogs(logs.map((each) => each.group))] : []), words.acceptTest],
    priority: 1,
    cardType: 'Bug',
    effort: 'quick',
    ...(incident.systemId ? { systemId: incident.systemId } : {}),
  };
}

/** Os mais novos primeiro, até o limite. */
export function keepIncidents(incidents: readonly ProductionIncident[]): ProductionIncident[] {
  return [...incidents].sort((a, b) => b.detectedAt.localeCompare(a.detectedAt)).slice(0, INCIDENTS_KEPT);
}

/** Os que pedem a pessoa agora: esperando o clique, ou que falharam, e o alarme ainda em alarme. */
export const needsYou = (incident: ProductionIncident): boolean => (incident.status === 'new' || incident.status === 'failed') && !incident.clearedAt;

/* ------------------------------------------------------- a lista na Sala */

/**
 * Ainda pede o olho de alguém: não foi deixado de lado, a sala de guerra não
 * fechou, e não é um que voltou ao normal sozinho antes de alguém mexer.
 */
export const isIncidentActive = (incident: ProductionIncident): boolean =>
  incident.status !== 'ignored' && !incident.war?.closedAt && !(incident.status === 'new' && incident.clearedAt);

/** O mesmo alarme (ou monitor) que disparou mais de uma vez vira uma linha só. */
export interface IncidentGroup {
  key: string;
  /** O disparo que a linha mostra: o que mais pede a pessoa, e dentro disso o mais novo. */
  latest: ProductionIncident;
  /** Todos os disparos do alarme, na mesma ordem. */
  items: ProductionIncident[];
  /** Quantos esperam o clique da pessoa. */
  waiting: number;
  active: boolean;
}

const STATUS_ORDER: Record<ProductionIncident['status'], number> = { new: 0, failed: 1, working: 2, started: 3, ignored: 4 };

const byAttention = (a: ProductionIncident, b: ProductionIncident): number =>
  Number(isIncidentActive(b)) - Number(isIncidentActive(a)) || STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || b.since.localeCompare(a.since);

/**
 * Os erros em produção como a Sala mostra: uma linha por alarme, os que pedem
 * atenção primeiro. Com um Datadog de verdade vêm muitos monitores de uma vez,
 * e o mesmo monitor dispara de novo: sem juntar, a lista toma a tela.
 */
export function incidentGroups(incidents: readonly ProductionIncident[]): IncidentGroup[] {
  const groups = new Map<string, ProductionIncident[]>();
  for (const incident of incidents) {
    const key = `${incident.source ?? 'cloudwatch'}\n${incident.alarm}`;
    groups.set(key, [...(groups.get(key) ?? []), incident]);
  }
  return [...groups.entries()]
    .map(([key, items]) => {
      const sorted = [...items].sort(byAttention);
      return { key, latest: sorted[0]!, items: sorted, waiting: sorted.filter((each) => each.status === 'new' && isIncidentActive(each)).length, active: sorted.some(isIncidentActive) };
    })
    .sort((a, b) => byAttention(a.latest, b.latest));
}
