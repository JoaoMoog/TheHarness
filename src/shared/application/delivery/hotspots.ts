import type { MaestroApi, Snapshot } from '../../contracts/api';
import { HEAT_DAYS, heatStale, hottest } from '../../domain/delivery/hotspots';
import type { RepoHeat } from '../../domain/delivery/hotspots';
import { changeTask } from '../../domain/connections/connected-state';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { redactSecrets } from '../../kernel/redact';
import { t } from '../../presentation/textos';
import type { Services } from '../ports';

/**
 * Arquivos quentes e quem conhece (`domain/delivery/hotspots`): o Git de cada
 * repositório clonado neste computador, lido de novo quando a leitura passa de
 * algumas horas. Nada vai para a IA nem para fora; só o Git conversa com o
 * servidor, para trazer a branch de produção.
 */

export interface HotspotsHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
}

export type HotspotsActions = Pick<MaestroApi, 'readHotspots' | 'wantReviewer'>;

export function hotspotsActions(host: HotspotsHost): HotspotsActions {
  const { read, write, services } = host;
  let reading: Promise<void> | null = null;

  async function readAll(repositoryIds: readonly string[] | null, force: boolean): Promise<void> {
    const measure = services.repos?.fileHeat?.bind(services.repos);
    if (!measure) return;
    const snapshot = read();
    const now = host.context().now;
    const wanted = snapshot.repositories.filter((repository) => repository.localPath && (!repositoryIds || repositoryIds.includes(repository.id)));
    for (const repository of wanted) {
      const known = (read().hotspots ?? []).find((each) => each.repositoryId === repository.id);
      if (!force && !heatStale(known, now)) continue;
      const branch = repository.environmentBranches.prod || repository.baseBranch;
      let next: RepoHeat;
      try {
        const found = await measure({ path: repository.localPath, branch, days: HEAT_DAYS });
        next = { repositoryId: repository.id, repository: repository.name, readAt: host.context().now, days: HEAT_DAYS, branch: found.branch, files: hottest(found.files) };
      } catch (error) {
        // Sem Git ou sem a branch: a leitura anterior continua valendo, com o motivo.
        next = { ...(known ?? { repositoryId: repository.id, repository: repository.name, days: HEAT_DAYS, branch, files: [] }), readAt: host.context().now, problem: error instanceof Error ? redactSecrets(error.message).slice(0, 200) : String(error) };
      }
      const latest = read();
      write({ ...latest, hotspots: [...(latest.hotspots ?? []).filter((each) => each.repositoryId !== repository.id), next] });
    }
  }

  return {
    async readHotspots({ repositoryIds, force } = {}) {
      // Uma leitura por vez: quem pedir enquanto ela anda espera a mesma.
      if (reading && !force) return reading;
      reading = readAll(repositoryIds ?? null, Boolean(force)).finally(() => {
        reading = null;
      });
      return reading;
    },

    async wantReviewer(taskId, name, wanted) {
      const who = name.trim().slice(0, 120);
      if (!who) return;
      const at = host.context().now;
      write(
        changeTask(read(), taskId, (task) => {
          const current = task.wantedReviewers ?? [];
          const has = current.some((each) => each.toLowerCase() === who.toLowerCase());
          if (wanted === has) return task;
          const next = wanted ? [...current, who].slice(-3) : current.filter((each) => each.toLowerCase() !== who.toLowerCase());
          return {
            ...task,
            wantedReviewers: next.length > 0 ? next : undefined,
            history: [{ at, text: wanted ? t.hotspots.history.wanted(who) : t.hotspots.history.dropped(who) }, ...task.history],
          };
        }),
      );
    },
  };
}
