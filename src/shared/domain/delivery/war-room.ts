import type { IncidentAction, IncidentReport, IncidentWar, ProductionIncident, Release, Variable } from '../model';
import type { Snapshot } from '../snapshot';
import { variableValue } from '../connections/variables';
import { t } from '../../presentation/textos';

/**
 * A sala de guerra de um erro em produção: quando a pessoa aceita o incidente
 * (cria o card, ou abre a sala), tudo fica num lugar só. A linha do tempo se
 * monta sozinha com o que o app já sabe (o alarme, a Subida suspeita, o que
 * cada um fez no Maestro), a mensagem de status para o time sai pronta a cada
 * meia hora e, ao fechar, o relatório pós-incidente.
 *
 * Tudo aqui é regra, sem rede: quem escreve no Azure e chama a IA é `application/delivery/war-room`.
 */

/** Quantos minutos entre uma mensagem de status e a próxima, quando ninguém mudou (INCIDENTE_STATUS_MIN). */
export const STATUS_EVERY_FALLBACK_MIN = 30;
/** Quantas anotações e mensagens ficam guardadas por incidente. */
export const NOTES_KEPT = 200;
/** Uma anotação, no máximo. */
export const NOTE_MAX = 1000;
/** O histórico de uma tarefa entra na linha do tempo a partir de um pouco antes do alarme. */
const BEFORE_MS = 60 * 60_000;

export const statusEveryMinutes = (variables: readonly Variable[]): number => {
  const said = Number(variableValue(variables, 'INCIDENTE_STATUS_MIN'));
  return Number.isFinite(said) && said >= 10 ? Math.round(said) : STATUS_EVERY_FALLBACK_MIN;
};

export const isWarOpen = (incident: Pick<ProductionIncident, 'war'>): boolean => Boolean(incident.war && !incident.war.closedAt);

/** A sala de guerra recém-aberta. Uma que já existe fica como está. */
export function openedWar(incident: ProductionIncident, at: string, by?: string): ProductionIncident {
  if (incident.war) return incident;
  const war: IncidentWar = { openedAt: at, ...(by ? { by } : {}), notes: [], updates: [] };
  return { ...incident, war };
}

/* -------------------------------------------------------- linha do tempo */

export type TimelineKind = 'fired' | 'release-live' | 'detected' | 'opened' | 'task' | 'note' | 'update' | 'rollback' | 'hotfix' | 'audit' | 'cleared' | 'closed';

export interface TimelineEntry {
  at: string;
  kind: TimelineKind;
  text: string;
  /** Quem fez, quando se sabe. */
  by?: string;
  /** Para onde a entrada leva: a tarefa, a Subida. */
  taskId?: string;
  releaseId?: string;
}

/** O que aconteceu, do mais antigo ao mais novo, com o que o app já sabe: nada é perguntado à rede. */
export function incidentTimeline(snapshot: Pick<Snapshot, 'tasks' | 'releases' | 'audit'>, incident: ProductionIncident): TimelineEntry[] {
  const w = t.warRoom.timeline;
  const entries: TimelineEntry[] = [];
  const start = new Date(incident.since).getTime() - BEFORE_MS;
  const end = incident.war?.closedAt ? new Date(incident.war.closedAt).getTime() + 60_000 : Number.POSITIVE_INFINITY;
  const within = (at: string): boolean => {
    const time = new Date(at).getTime();
    return Number.isFinite(time) && time >= start && time <= end;
  };

  if (incident.cause) {
    const suspect = incident.cause.suspect;
    entries.push({ at: incident.cause.liveAt, kind: 'release-live', text: w.releaseLive(incident.cause.release, suspect ? `${suspect.sha.slice(0, 8)} ${suspect.subject}` : undefined), releaseId: incident.cause.releaseId });
  }
  entries.push({ at: incident.since, kind: 'fired', text: w.fired(incident.alarm, incident.source ?? 'cloudwatch', incident.reason) });
  entries.push({ at: incident.detectedAt, kind: 'detected', text: w.detected });
  if (incident.war) entries.push({ at: incident.war.openedAt, kind: 'opened', text: w.opened, ...(incident.war.by ? { by: incident.war.by } : {}) });

  // O que se fez nas tarefas do incidente: a de bug e a do hotfix.
  const taskIds = [...new Set([incident.taskId, incident.war?.hotfixTaskId].filter((id): id is string => Boolean(id)))];
  for (const taskId of taskIds) {
    const task = snapshot.tasks.find((each) => each.id === taskId);
    if (!task) continue;
    for (const entry of task.history) if (within(entry.at)) entries.push({ at: entry.at, kind: 'task', text: entry.text, taskId });
  }

  // A reversão da Subida suspeita, e as Subidas de hotfix deste incidente.
  const releases = snapshot.releases ?? [];
  const suspect = incident.cause ? releases.find((release) => release.id === incident.cause!.releaseId) : undefined;
  if (suspect?.rollback && within(suspect.rollback.at)) {
    entries.push({ at: suspect.rollback.at, kind: 'rollback', text: w.rollback(suspect.name, suspect.rollback.status), releaseId: suspect.id });
  }
  for (const release of releases.filter((each) => each.hotfix?.incidentId === incident.id)) {
    entries.push({ at: release.createdAt, kind: 'hotfix', text: w.hotfixStarted(release.name, release.hotfix!.reason), by: release.hotfix!.by || undefined, releaseId: release.id });
    if (release.status === 'live' && release.updatedAt) entries.push({ at: release.updatedAt, kind: 'hotfix', text: w.hotfixLive(release.name), releaseId: release.id });
  }

  // As subidas para produção registradas no histórico de auditoria, com quem fez.
  for (const entry of snapshot.audit ?? []) {
    if (entry.environment !== 'prod' || !within(entry.at) || entry.at < incident.since) continue;
    entries.push({ at: entry.at, kind: 'audit', text: w.audit(entry.release ?? entry.tasks.map((task) => task.title).join(', '), entry.status), ...(entry.by ? { by: entry.by } : {}) });
  }

  for (const note of incident.war?.notes ?? []) entries.push({ at: note.at, kind: 'note', text: note.text, ...(note.by ? { by: note.by } : {}) });
  for (const update of incident.war?.updates ?? []) entries.push({ at: update.at, kind: 'update', text: w.update });
  if (incident.clearedAt) entries.push({ at: incident.clearedAt, kind: 'cleared', text: w.cleared });
  if (incident.war?.closedAt) entries.push({ at: incident.war.closedAt, kind: 'closed', text: w.closed });

  return entries.sort((a, b) => a.at.localeCompare(b.at) || ORDER[a.kind] - ORDER[b.kind]);
}

const ORDER: Record<TimelineKind, number> = { 'release-live': 0, fired: 1, detected: 2, opened: 3, task: 4, rollback: 5, hotfix: 6, audit: 7, note: 8, update: 9, cleared: 10, closed: 11 };

/* ------------------------------------------------------ status para o time */

export type IncidentSituation = 'investigating' | 'rolling-back' | 'hotfix' | 'watching' | 'closed';

/** Em que pé está: o que diz a mensagem de status. */
export function incidentSituation(snapshot: Pick<Snapshot, 'releases' | 'tasks'>, incident: ProductionIncident): IncidentSituation {
  if (incident.war?.closedAt) return 'closed';
  if (incident.clearedAt) return 'watching';
  const suspect = incident.cause ? (snapshot.releases ?? []).find((release) => release.id === incident.cause!.releaseId) : undefined;
  if (suspect?.rollback && suspect.rollback.status !== 'failed') return 'rolling-back';
  if (incident.war?.hotfixTaskId) return 'hotfix';
  return 'investigating';
}

/** Quando a próxima mensagem de status deve sair, e se já passou da hora. */
export function statusDue(incident: ProductionIncident, everyMinutes: number, now: Date): { due: boolean; next: string } | null {
  const war = incident.war;
  if (!war || war.closedAt) return null;
  const last = war.updates[0]?.at ?? war.openedAt;
  const next = new Date(new Date(last).getTime() + everyMinutes * 60_000);
  return { due: now.getTime() >= next.getTime(), next: next.toISOString() };
}

/** A mensagem de status pronta para colar no Teams: o que é, desde quando, a provável causa, o que se está fazendo e a próxima atualização. */
export function statusMessage(snapshot: Pick<Snapshot, 'releases' | 'tasks' | 'systems'>, incident: ProductionIncident, everyMinutes: number, now: Date): string {
  const s = t.warRoom.status;
  const system = incident.systemId ? snapshot.systems.find((each) => each.id === incident.systemId)?.name : undefined;
  const situation = incidentSituation(snapshot, incident);
  const lastNote = incident.war?.notes[0];
  const minutes = Math.max(0, Math.round((now.getTime() - new Date(incident.since).getTime()) / 60_000));
  const cause = incident.cause;
  return [
    s.heading(incident.alarm, system),
    s.since(incident.since, minutes),
    s.situation[situation],
    cause ? s.cause(cause.release, cause.suspect ? `${cause.suspect.sha.slice(0, 8)} ${cause.suspect.subject}` : undefined) : s.noCause,
    ...(lastNote ? [s.doing(lastNote.text)] : []),
    situation === 'closed' ? s.closed : s.next(new Date(now.getTime() + everyMinutes * 60_000).toISOString()),
  ].join('\n');
}

/* ------------------------------------------------- relatório pós-incidente */

/** Os fatos do incidente, uma frase cada, para a IA escrever o relatório. Nenhum código, nenhum log inteiro. */
export function postmortemFacts(snapshot: Pick<Snapshot, 'tasks' | 'releases' | 'audit' | 'systems'>, incident: ProductionIncident): string[] {
  const f = t.warRoom.facts;
  const system = incident.systemId ? snapshot.systems.find((each) => each.id === incident.systemId)?.name : undefined;
  const end = incident.clearedAt ?? incident.war?.closedAt;
  const errors = incident.logs.reduce((sum, each) => sum + each.count, 0);
  return [
    f.alarm(incident.alarm, incident.source ?? 'cloudwatch', system),
    f.window(incident.since, end),
    ...(incident.reason ? [f.reason(incident.reason)] : []),
    ...(errors > 0 ? [f.errors(errors, incident.logs.filter((each) => each.count > 0).map((each) => each.group))] : []),
    ...incident.logs.flatMap((each) => each.samples.slice(0, 1).map((line) => f.sample(line.slice(0, 200)))),
    ...(incident.cause ? [f.cause(incident.cause.release, incident.cause.suspect ? `${incident.cause.suspect.sha.slice(0, 8)} ${incident.cause.suspect.subject}` : undefined, incident.cause.confidence ?? 'low')] : [f.noCause]),
    ...(incident.war?.impact ? [f.impact(incident.war.impact)] : []),
    ...incidentTimeline(snapshot, incident).slice(-40).map((entry) => f.event(entry.at, entry.text)),
  ];
}

/** O relatório pelas regras: o que se sabe, sem a IA. A pessoa completa o que faltar. */
export function rulesReport(snapshot: Pick<Snapshot, 'tasks' | 'releases' | 'audit' | 'systems'>, incident: ProductionIncident, at: string, newId: (prefix: string) => string): IncidentReport {
  const r = t.warRoom.report;
  const end = incident.clearedAt ?? incident.war?.closedAt ?? at;
  const minutes = Math.max(0, Math.round((new Date(end).getTime() - new Date(incident.since).getTime()) / 60_000));
  const suspect = incident.cause?.suspect;
  const actions: IncidentAction[] = [
    ...(suspect ? [{ id: newId('act'), title: r.actionTest(suspect.subject), why: r.actionTestWhy }] : []),
    { id: newId('act'), title: r.actionAlarm(incident.alarm), why: r.actionAlarmWhy },
  ];
  void snapshot;
  return {
    status: 'done',
    at,
    by: 'rules',
    summary: r.summary(incident.alarm, incident.since, minutes),
    impact: incident.war?.impact?.trim() || r.noImpact,
    cause: incident.cause ? r.cause(incident.cause.release, suspect ? `${suspect.sha.slice(0, 8)} ${suspect.subject}` : undefined) : r.noCause,
    lessons: [],
    actions,
  };
}

/** O relatório inteiro em texto, para copiar (Teams, e-mail, wiki). */
export function reportText(incident: ProductionIncident, timeline: readonly TimelineEntry[]): string {
  const report = incident.war?.report;
  if (!report) return '';
  const r = t.warRoom.report;
  return [
    r.textTitle(incident.alarm),
    '',
    `${r.summaryTitle}: ${report.summary}`,
    `${r.impactTitle}: ${report.impact}`,
    `${r.causeTitle}: ${report.cause}`,
    '',
    `${r.timelineTitle}:`,
    ...timeline.map((entry) => `- ${r.timelineLine(entry.at, entry.text, entry.by)}`),
    ...(report.lessons.length > 0 ? ['', `${r.lessonsTitle}:`, ...report.lessons.map((line) => `- ${line}`)] : []),
    ...(report.actions.length > 0 ? ['', `${r.actionsTitle}:`, ...report.actions.map((action) => `- ${action.title}${action.why ? ` (${action.why})` : ''}`)] : []),
  ].join('\n');
}

/** O incidente da Subida suspeita: a Subida no ar que pode ser revertida dali. */
export function revertibleSuspect(snapshot: Pick<Snapshot, 'releases'>, incident: ProductionIncident): Release | undefined {
  if (!incident.cause) return undefined;
  const release = (snapshot.releases ?? []).find((each) => each.id === incident.cause!.releaseId);
  return release && release.status === 'live' ? release : undefined;
}
