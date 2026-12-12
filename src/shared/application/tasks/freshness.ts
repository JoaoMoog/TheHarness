import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { BranchFreshness, Task } from '../../domain/model';
import { changeTask } from '../../domain/connections/connected-state';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { NotAvailableError } from '../ports';
import { SecretsFoundError, allowedOf, checkSecrets, secretAlert, withSecretScan } from '../review/secret-guard';
import { addAlerts } from '../../domain/control/alerts';
import { t } from '../../presentation/textos';
import type { Services } from '../ports';

/**
 * A branch de cada tarefa em andamento comparada com a de desenvolvimento: o
 * quanto ela ficou para trás e se juntar daria conflito. Conferido de tempos
 * em tempos, sem mexer em nada; "Atualizar com a dev" junta só neste
 * computador, e só quando dá sem conflito e sem misturar com o que a pessoa
 * está mudando.
 */

export interface FreshnessHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  everyMs?: number;
}

export type FreshnessActions = Pick<MaestroApi, 'updateTaskBranch' | 'sendTaskChanges'> & {
  /** Confere as branches, se já deu o tempo (ou sempre, com `force`). */
  tick(force?: boolean): Promise<void>;
  /** Conta o trabalho de cada tarefa em andamento, só neste computador: arquivos mudados e o que falta enviar. */
  trackWork(): Promise<void>;
};

const EVERY_MS = 15 * 60_000;

export function freshnessActions(host: FreshnessHost): FreshnessActions {
  const { read, write, services } = host;
  let checkedAt = 0;
  let checking: Promise<void> | null = null;

  /** Cada repositório da tarefa que está neste computador, com a branch de desenvolvimento dele. */
  function placesOf(snapshot: Snapshot, task: Task) {
    return task.repositories.flatMap((entry) => {
      const repository = snapshot.repositories.find((candidate) => candidate.id === entry.repositoryId && candidate.localPath);
      const base = repository ? repository.environmentBranches.dev || repository.baseBranch : '';
      return repository && base && entry.branch && entry.branch !== base ? [{ entry, repository, base }] : [];
    });
  }

  function setFreshness(taskId: string, repositoryId: string, freshness: BranchFreshness | undefined): void {
    write(
      changeTask(read(), taskId, (task) => ({
        ...task,
        repositories: task.repositories.map((entry) => {
          if (entry.repositoryId !== repositoryId) return entry;
          const { freshness: _old, ...rest } = entry;
          return freshness ? { ...rest, freshness } : rest;
        }),
      })),
    );
  }

  async function checkTask(taskId: string): Promise<void> {
    const freshness = services.repos?.branchFreshness?.bind(services.repos);
    const task = read().tasks.find((candidate) => candidate.id === taskId);
    if (!freshness || !task) return;
    for (const { entry, repository, base } of placesOf(read(), task)) {
      try {
        const found = await freshness({ path: repository.localPath, branch: entry.branch, base });
        setFreshness(taskId, repository.id, { checkedAt: host.context().now, base, behind: found.behind, conflicts: found.conflicts });
      } catch {
        // Sem rede ou sem a branch no servidor: fica o que se sabia.
      }
    }
  }

  async function checkAll(): Promise<void> {
    const doing = read().tasks.filter((task) => task.stage === 'doing' && task.repositories.length > 0);
    for (const task of doing) await checkTask(task.id);
  }

  async function trackWork(): Promise<void> {
    const work = services.repos?.branchWork?.bind(services.repos);
    if (!work) return;
    for (const task of read().tasks.filter((candidate) => candidate.stage === 'doing' && candidate.repositories.length > 0)) {
      for (const { entry, repository, base } of placesOf(read(), task)) {
        try {
          const found = await work({ path: repository.localPath, branch: entry.branch, base });
          if (found.changedFiles === entry.changedFiles && found.unsent === entry.unsentChanges) continue;
          write(
            changeTask(read(), task.id, (current) => ({
              ...current,
              repositories: current.repositories.map((each) =>
                each.repositoryId === repository.id ? { ...each, changedFiles: found.changedFiles, unsentChanges: found.unsent } : each,
              ),
            })),
          );
        } catch {
          // Um clone que sumiu ou um Git que falhou: fica o que se sabia.
        }
      }
    }
  }

  return {
    trackWork,
    async sendTaskChanges(taskId) {
      const push = services.repos?.pushBranch?.bind(services.repos);
      if (!push) throw new NotAvailableError('sendTaskChanges');
      const task = read().tasks.find((candidate) => candidate.id === taskId);
      if (!task) throw new Error(`Unknown task "${taskId}".`);
      // Antes de enviar, o que vai sair passa pela procura de segredos.
      const places = placesOf(read(), task);
      const check = await checkSecrets(services, read(), places.map(({ entry, repository, base }) => ({ repository: repository.name, path: repository.localPath, branch: entry.branch, base })), allowedOf(task));
      const now = host.context().now;
      write(changeTask(read(), taskId, (current) => withSecretScan(current, check, 'send', now)));
      if (check.findings.length > 0) write(addAlerts(read(), [secretAlert(task, check, t.app.secrets.where.send)], host.context()));
      if (check.blocked) {
        write(changeTask(read(), taskId, (current) => ({ ...current, history: [{ at: now, text: t.app.secrets.history.blocked(t.app.secrets.where.send) }, ...current.history] })));
        throw new SecretsFoundError(check.findings.length);
      }
      const results: Array<{ repository: string; uncommitted: number }> = [];
      for (const { entry, repository } of places) {
        const { uncommitted } = await push({ path: repository.localPath, branch: entry.branch });
        results.push({ repository: repository.name, uncommitted });
      }
      await trackWork();
      return results;
    },
    async tick(force = false) {
      if (checking) return checking;
      if (!services.repos?.branchFreshness) return;
      if (!force && Date.now() - checkedAt < (host.everyMs ?? EVERY_MS)) return;
      checkedAt = Date.now();
      checking = checkAll().finally(() => {
        checking = null;
      });
      return checking;
    },

    async updateTaskBranch(taskId) {
      const update = services.repos?.updateBranch?.bind(services.repos);
      if (!update) throw new NotAvailableError('updateTaskBranch');
      const task = read().tasks.find((candidate) => candidate.id === taskId);
      if (!task) throw new Error(`Unknown task "${taskId}".`);
      const results: Array<{ repository: string; result: 'merged' | 'up-to-date' | 'conflict' | 'dirty'; conflicts: string[] }> = [];
      for (const { entry, repository, base } of placesOf(read(), task)) {
        const done = await update({ path: repository.localPath, branch: entry.branch, base });
        results.push({ repository: repository.name, ...done });
      }
      await checkTask(taskId);
      return results;
    },
  };
}
