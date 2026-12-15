import type { Release } from '../model';
import type { Snapshot } from '../snapshot';
import type { FlowMark } from '../tasks/flow-time';

/**
 * Os 4 números de entrega (ideia 11 de dez/2026), os da pesquisa DORA: a IA
 * só melhora a entrega de quem mede e entrega em pedaços pequenos. Tudo sai do
 * que o Maestro já guarda, sem IA e sem pedir nada lá fora:
 *
 * - Subidas por semana: as que ficaram no ar no período (hotfix também conta).
 * - Do código até produção: de quando a tarefa começou a ser programada (a
 *   primeira marca "programando" do registro de etapas) até a Subida dela
 *   ficar no ar. A mediana, para uma tarefa parada meses não puxar tudo.
 * - Deram problema: as Subidas no ar com rollback, com erro em produção
 *   ligado a elas ou com um hotfix logo depois por causa delas.
 * - Voltar ao normal: de quando o erro em produção começou até ele sumir (ou
 *   a sala de guerra fechar). A mediana.
 *
 * Mês contra mês: os últimos N dias contra os N dias antes deles.
 */

export interface DoraRelease {
  release: Release;
  liveAt: string;
  /** Por que conta como problema, quando conta. */
  trouble?: 'rollback' | 'incident' | 'hotfix';
  /** Os sistemas que ela levou (pelos repositórios). */
  systemIds: string[];
}

export interface DoraPeriod {
  from: string;
  to: string;
  releases: DoraRelease[];
  /** Subidas por semana, com uma casa. */
  perWeek: number;
  /** Mediana em horas, ou null sem dado. */
  leadHours: number | null;
  /** Quantas tarefas entraram na mediana do "código até produção". */
  leadTasks: number;
  /** De 0 a 1, ou null sem Subida. */
  failureRate: number | null;
  troubled: number;
  /** Mediana em minutos, ou null sem erro em produção resolvido. */
  restoreMinutes: number | null;
  restored: number;
}

export interface DoraReport {
  days: number;
  current: DoraPeriod;
  previous: DoraPeriod;
  /** Sem nenhuma Subida no ar nos dois períodos: a tela ensina em vez de mostrar zeros. */
  empty: boolean;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Um hotfix até tantos dias depois de uma Subida, no mesmo repositório, conta como problema dela. */
const HOTFIX_WINDOW_DAYS = 7;

/** Quando a Subida ficou no ar: o começo da conferida da saúde, ou a última mudança dela. */
export function liveAtOf(release: Release): string | undefined {
  if (release.status !== 'live') return undefined;
  return release.health?.startedAt ?? release.updatedAt ?? release.createdAt;
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function systemsOf(release: Release, snapshot: Pick<Snapshot, 'repositories' | 'systems' | 'tasks'>): string[] {
  const repos = new Set(release.branches.map((branch) => branch.repository));
  const ids = snapshot.repositories.filter((repository) => repos.has(repository.name)).map((repository) => repository.id);
  const bySystem = snapshot.systems.filter((system) => system.repositoryIds.some((id) => ids.includes(id))).map((system) => system.id);
  if (bySystem.length > 0) return bySystem;
  // Sem branch ainda (Subida antiga): o sistema das tarefas dela.
  return [...new Set(release.taskIds.map((id) => snapshot.tasks.find((task) => task.id === id)?.systemId).filter((id): id is string => Boolean(id)))];
}

/** Por que uma Subida no ar deu problema, ou nada. */
export function troubleOf(release: Release, all: readonly DoraRelease[], snapshot: Pick<Snapshot, 'incidents'>): DoraRelease['trouble'] {
  if (release.rollback) return 'rollback';
  if ((snapshot.incidents ?? []).some((incident) => incident.cause?.releaseId === release.id)) return 'incident';
  const live = new Date(liveAtOf(release) ?? release.createdAt).getTime();
  const repos = new Set(release.branches.map((branch) => branch.repository));
  const fixedSoon = all.some(
    (other) =>
      other.release.id !== release.id &&
      other.release.hotfix &&
      new Date(other.liveAt).getTime() > live &&
      new Date(other.liveAt).getTime() - live <= HOTFIX_WINDOW_DAYS * DAY &&
      other.release.branches.some((branch) => repos.has(branch.repository)),
  );
  return fixedSoon ? 'hotfix' : undefined;
}

/** As Subidas no ar, com quando ficaram no ar, o problema e os sistemas. */
export function liveReleases(snapshot: Pick<Snapshot, 'releases' | 'incidents' | 'repositories' | 'systems' | 'tasks'>): DoraRelease[] {
  const base: DoraRelease[] = (snapshot.releases ?? []).flatMap((release) => {
    const liveAt = liveAtOf(release);
    return liveAt ? [{ release, liveAt, systemIds: systemsOf(release, snapshot) }] : [];
  });
  return base
    .map((each) => {
      const trouble = troubleOf(each.release, base, snapshot);
      return trouble ? { ...each, trouble } : each;
    })
    .sort((a, b) => b.liveAt.localeCompare(a.liveAt));
}

/** A primeira vez que a tarefa foi para "programando" no registro de etapas. */
function codingStart(taskId: string, flowLog: readonly FlowMark[]): number | undefined {
  let first: number | undefined;
  for (const mark of flowLog) {
    if (mark.taskId !== taskId || mark.step !== 'coding') continue;
    const at = new Date(mark.at).getTime();
    if (first === undefined || at < first) first = at;
  }
  return first;
}

function period(
  all: readonly DoraRelease[],
  snapshot: Pick<Snapshot, 'incidents' | 'flowLog'>,
  from: number,
  to: number,
  systemId: string | null,
): DoraPeriod {
  const inSystem = (ids: readonly string[]): boolean => systemId === null || ids.includes(systemId);
  const releases = all.filter((each) => {
    const at = new Date(each.liveAt).getTime();
    return at >= from && at < to && inSystem(each.systemIds);
  });
  const weeks = (to - from) / (7 * DAY);
  const leads: number[] = [];
  for (const each of releases) {
    const live = new Date(each.liveAt).getTime();
    for (const taskId of each.release.taskIds) {
      const start = codingStart(taskId, snapshot.flowLog ?? []);
      if (start !== undefined && start <= live) leads.push((live - start) / HOUR);
    }
  }
  const troubled = releases.filter((each) => each.trouble).length;
  const restores = (snapshot.incidents ?? [])
    .filter((incident) => {
      const at = new Date(incident.since || incident.detectedAt).getTime();
      return at >= from && at < to && (systemId === null || incident.systemId === undefined || incident.systemId === systemId);
    })
    .flatMap((incident) => {
      const end = incident.clearedAt ?? incident.war?.closedAt;
      if (!end) return [];
      const minutes = (new Date(end).getTime() - new Date(incident.since || incident.detectedAt).getTime()) / 60_000;
      return minutes >= 0 ? [minutes] : [];
    });
  return {
    from: new Date(from).toISOString(),
    to: new Date(to).toISOString(),
    releases,
    perWeek: Math.round((releases.length / weeks) * 10) / 10,
    leadHours: median(leads),
    leadTasks: leads.length,
    failureRate: releases.length > 0 ? troubled / releases.length : null,
    troubled,
    restoreMinutes: median(restores),
    restored: restores.length,
  };
}

/** Os 4 números dos últimos `days` dias e dos `days` antes, no sistema escolhido (null: todos). */
export function doraReport(
  snapshot: Pick<Snapshot, 'releases' | 'incidents' | 'repositories' | 'systems' | 'tasks' | 'flowLog'>,
  now: Date,
  systemId: string | null,
  days = 30,
): DoraReport {
  const all = liveReleases(snapshot);
  const to = now.getTime();
  const current = period(all, snapshot, to - days * DAY, to + 1, systemId);
  const previous = period(all, snapshot, to - 2 * days * DAY, to - days * DAY, systemId);
  return { days, current, previous, empty: current.releases.length === 0 && previous.releases.length === 0 };
}

/** O sistema em que mais Subidas deram problema no período, para a frase embaixo dos números. */
export function worstSystem(report: DoraReport): { systemId: string; troubled: number } | null {
  const counts = new Map<string, number>();
  for (const each of report.current.releases) {
    if (!each.trouble) continue;
    for (const id of each.systemIds) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const [best] = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  return best ? { systemId: best[0], troubled: best[1] } : null;
}
