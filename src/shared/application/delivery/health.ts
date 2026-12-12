import type { Snapshot } from '../../contracts/api';
import type { HealthLogErrors, Release, ReleaseHealth } from '../../domain/model';
import { firedAfterStart, healthConfig, healthReasons, judgeHealth, shouldStartWatching, startHealth, worse } from '../../domain/delivery/health';
import { changeTask } from '../../domain/connections/connected-state';
import { changesFromRelease, diagnose, mainSuspect } from '../../domain/delivery/diagnosis';
import type { RepositoryChanges } from '../../domain/delivery/diagnosis';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import type { Services } from '../ports';

/**
 * A saúde de produção depois de uma Subida, pela AWS de verdade.
 *
 * Quando uma Subida fica no ar, o app passa a olhar, por uma janela
 * (SAUDE_JANELA_MINUTOS, 30 minutos se ninguém disse outra coisa), os alarmes
 * do CloudWatch (os de nome começando com SAUDE_ALARMES, ou todos) e os erros
 * nos grupos de logs de SAUDE_LOGS. A cada conferida, o que se viu fica na
 * Subida; se produção fica ruim, as tarefas dela ganham uma linha no histórico
 * e a pessoa é avisada uma vez. No fim da janela, fica o resultado.
 *
 * Só lê: nada muda na AWS.
 */

export interface HealthHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
}

export interface HealthActions {
  /** Uma conferida das Subidas no ar dentro da janela. */
  tick(): Promise<void>;
  dispose(): void;
}

/** De quanto em quanto tempo perguntar à AWS durante a janela. */
export const HEALTH_EVERY_MS = 2 * 60_000;
/** Quantos erros de exemplo guardar por grupo. */
const SAMPLES = 3;

export function healthActions(host: HealthHost): HealthActions {
  const { read, write, services } = host;
  let ticking: Promise<void> | null = null;
  let disposed = false;

  /** Muda a saúde de uma Subida sem mexer em quando ela mudou (é por isso que se sabe quando ficou no ar). */
  function setHealth(id: string, health: ReleaseHealth): void {
    const snapshot = read();
    write({ ...snapshot, releases: (snapshot.releases ?? []).map((release) => (release.id === id ? { ...release, health } : release)) });
  }

  /** Uma linha no histórico de cada tarefa da Subida. */
  function tell(release: Release, text: string): void {
    const at = host.context().now;
    let snapshot = read();
    for (const taskId of release.taskIds) snapshot = changeTask(snapshot, taskId, (task) => ({ ...task, history: [{ at, text }, ...task.history] }));
    write(snapshot);
  }

  const reasonsOf = (health: ReleaseHealth): string => healthReasons(health, { alarm: t.health.reasonAlarm, errors: t.health.reasonErrors }).join('; ');

  /**
   * Qual commit da Subida provavelmente piorou produção: lê pelo git os
   * arquivos que cada commit levou e cruza com os alarmes e os erros. Sem o
   * git (ou sem o clone), o diagnóstico fica só pelos títulos dos commits.
   */
  async function diagnoseRelease(id: string, health: ReleaseHealth): Promise<void> {
    const release = (read().releases ?? []).find((each) => each.id === id);
    if (!release) return;
    const { repositories, problems } = await releaseRepositoryChanges(read(), services, release);
    if (disposed) return;
    const diagnosis = diagnose({ release, health, repositories, at: host.context().now, ...(problems.length > 0 ? { problem: problems.join(' · ') } : {}) });
    if (diagnosis.suspects.length === 0) return;
    const snapshot = read();
    write({ ...snapshot, releases: (snapshot.releases ?? []).map((each) => (each.id === id ? { ...each, diagnosis } : each)) });
  }

  async function look(health: ReleaseHealth, now: string): Promise<ReleaseHealth> {
    const aws = services.health!;
    const config = healthConfig(read().variables);
    // O fim da conferida é o fim da janela: o que vem depois não é desta Subida.
    const to = new Date(Math.min(new Date(now).getTime(), new Date(health.endsAt).getTime())).toISOString();
    const [alarms, errors] = await Promise.allSettled([
      aws.alarms(config.alarmPrefixes),
      Promise.all(
        config.logGroups.map(async (group): Promise<HealthLogErrors> => {
          const found = await aws.logErrors({ group, pattern: config.errorPattern, from: health.startedAt, to });
          return { group, count: found.count, samples: found.samples.slice(0, SAMPLES).map((line) => line.slice(0, 300)), ...(found.more ? { more: true } : {}) };
        }),
      ),
    ]);
    const problems = [alarms, errors].flatMap((each) => (each.status === 'rejected' ? [said(each.reason)] : []));
    // O que não deu para ver agora fica como estava na conferida anterior.
    const firing =
      alarms.status === 'fulfilled'
        ? alarms.value.filter((alarm) => alarm.state === 'ALARM').map((alarm) => ({ name: alarm.name, ...(alarm.reason ? { reason: alarm.reason.slice(0, 300) } : {}), ...(alarm.since ? { since: alarm.since } : {}) }))
        : health.firing;
    const next: ReleaseHealth = {
      ...health,
      firing,
      firedAfter: [...new Set([...health.firedAfter, ...firing.filter((alarm) => firedAfterStart(alarm, health.startedAt)).map((alarm) => alarm.name)])],
      ...(alarms.status === 'fulfilled' ? { alarmsWatched: alarms.value.length } : {}),
      errors: errors.status === 'fulfilled' ? errors.value : health.errors,
      problem: problems.length > 0 ? problems.join(' · ') : undefined,
    };
    if (problems.length === 2) return next;
    const verdict = judgeHealth({ firing: next.firing, errors: next.errors, startedAt: next.startedAt, errorLimit: config.errorLimit });
    return { ...next, checkedAt: now, checks: next.checks + 1, verdict, worst: worse(next.worst, verdict) };
  }

  async function checkOnce(): Promise<void> {
    const now = host.context().now;
    const at = new Date(now).getTime();
    for (const { id } of read().releases ?? []) {
      if (disposed) return;
      const release = (read().releases ?? []).find((each) => each.id === id);
      if (!release) continue;
      const available = Boolean(services.health?.available());

      if (shouldStartWatching(release, now, healthConfig(read().variables).minutes)) {
        const started = startHealth(release, healthConfig(read().variables).minutes, available);
        setHealth(id, started);
        tell(release, available ? t.health.history.started(release.name, started.minutes) : t.health.history.unavailable(release.name));
        if (!available) continue;
      }

      let health = (read().releases ?? []).find((each) => each.id === id)?.health;
      // A AWS conectada no meio da janela: ainda dá para olhar o resto dela.
      if (health?.status === 'unavailable' && available && at < new Date(health.endsAt).getTime()) {
        health = { ...health, status: 'watching' };
        setHealth(id, health);
      }
      if (!health || health.status !== 'watching') continue;
      if (!services.health?.available()) {
        setHealth(id, { ...health, status: 'unavailable' });
        continue;
      }
      const ending = at >= new Date(health.endsAt).getTime();
      if (!ending && health.checkedAt && at - new Date(health.checkedAt).getTime() < HEALTH_EVERY_MS - 5_000) continue;

      let next: ReleaseHealth;
      try {
        next = await look(health, now);
      } catch (error) {
        next = { ...health, problem: said(error) };
      }
      if (disposed) return;
      const warning = next.verdict === 'bad' && !next.warnedAt;
      // Na primeira vez que fica ruim, e no fim da janela (com mais erros vistos), o diagnóstico de qual commit causou.
      if (warning || (ending && next.worst === 'bad')) {
        await diagnoseRelease(id, next).catch(() => undefined);
        if (disposed) return;
      }
      if (warning) {
        next = { ...next, warnedAt: now };
        const suspect = mainSuspect((read().releases ?? []).find((each) => each.id === id)?.diagnosis);
        tell(release, t.health.history.bad(release.name, reasonsOf(next)) + (suspect ? ` ${t.diagnosis.history(suspect.sha, suspect.subject)}` : ''));
      }
      if (ending) {
        next = { ...next, status: 'done' };
        tell(release, t.health.history.done(release.name, next.worst, next.minutes));
      }
      setHealth(id, next);
    }
  }

  return {
    async tick() {
      if (ticking) return ticking;
      ticking = checkOnce().finally(() => {
        ticking = null;
      });
      return ticking;
    },
    dispose() {
      disposed = true;
    },
  };
}

/**
 * Os commits que uma Subida levou, com os arquivos de cada um, lidos pelo git
 * do clone; sem o git (ou sem o clone), pelos títulos dos commits. É o que o
 * diagnóstico de qual commit piorou produção cruza com os alarmes e os erros.
 */
export async function releaseRepositoryChanges(
  snapshot: Pick<Snapshot, 'repositories'>,
  services: Services,
  release: Release,
): Promise<{ repositories: RepositoryChanges[]; problems: string[] }> {
  const changesOf = services.repos?.releaseChanges?.bind(services.repos);
  const problems: string[] = [];
  const repositories: RepositoryChanges[] = [];
  const fallback = changesFromRelease(release);
  for (const branch of release.branches) {
    const local = snapshot.repositories.find((each) => each.name === branch.repository)?.localPath;
    const merge = branch.pullRequest?.mergeCommit;
    if (changesOf && local && merge) {
      try {
        const changes = await changesOf({ path: local, base: branch.base, commit: merge });
        if (changes.length > 0) {
          repositories.push({ repository: branch.repository, changes });
          continue;
        }
      } catch (error) {
        problems.push(`${branch.repository}: ${said(error)}`);
      }
    } else if (merge || branch.picked.length > 0) {
      problems.push(t.diagnosis.noFiles(branch.repository));
    }
    const own = fallback.find((each) => each.repository === branch.repository);
    if (own) repositories.push(own);
  }
  return { repositories, problems };
}

function said(error: unknown): string {
  return String((error as Error)?.message ?? error).slice(0, 300);
}
