import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { RepositoryDef, Task } from '../../domain/model';
import { alertsForTask } from '../../domain/quality/security-alerts';
import type { SecurityAlert, TaskSecurity } from '../../domain/quality/security-alerts';
import { changeTask } from '../../domain/connections/connected-state';
import { variableValue } from '../../domain/connections/variables';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import type { Services } from '../ports';

/**
 * Os alertas de segurança do Azure na aba Qualidade (`domain/quality/security-alerts`):
 * "Conferir" lê os alertas abertos dos repositórios da tarefa e guarda os que
 * importam para ela; "Pedir correção" só marca o alerta, que vai para "Para
 * aprovar". Nada é escrito no Azure aqui.
 */

export interface SecurityHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
}

export type SecurityActions = Pick<MaestroApi, 'checkSecurityAlerts' | 'askSecurityFix' | 'cancelSecurityFix'>;

export function securityActions(host: SecurityHost): SecurityActions {
  const { read, write, services } = host;
  const checking = new Map<string, Promise<void>>();

  function repositoriesOf(snapshot: Snapshot, task: Task): Array<{ repository: RepositoryDef; branch?: string }> {
    const fromTask = task.repositories.flatMap((entry) => {
      const repository = snapshot.repositories.find((candidate) => candidate.id === entry.repositoryId);
      return repository ? [{ repository, branch: entry.branch }] : [];
    });
    if (fromTask.length > 0) return fromTask;
    // Ainda sem branch: os repositórios do sistema da tarefa.
    const system = snapshot.systems.find((candidate) => candidate.id === task.systemId);
    return snapshot.repositories.filter((repository) => system?.repositoryIds.includes(repository.id)).map((repository) => ({ repository }));
  }

  async function check(taskId: string): Promise<void> {
    const snapshot = read();
    const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
    if (!task) throw new Error(`Unknown task "${taskId}".`);
    const org = variableValue(snapshot.variables, 'AZURE_DEVOPS_ORG');
    const securityAlerts = services.azure?.securityAlerts?.bind(services.azure);
    if (!org || !securityAlerts) return;
    const places = repositoriesOf(snapshot, task);
    const alerts: SecurityAlert[] = [];
    const off: string[] = [];
    const changed = new Map<string, string[]>();
    let total = 0;
    let problem: string | undefined;
    for (const { repository, branch } of places) {
      try {
        const found = await securityAlerts(org, repository.azureProject, repository.name);
        if (!found) {
          off.push(repository.name);
          continue;
        }
        alerts.push(...found.alerts);
        total += found.total;
      } catch (error) {
        problem = String((error as Error)?.message ?? error).slice(0, 300);
        continue;
      }
      // Os arquivos que a branch da tarefa muda: os alertas de código fora deles não são desta tarefa.
      const target = repository.environmentBranches.dev || repository.baseBranch;
      if (branch && repository.localPath && services.repos?.workingChanges && target) {
        const work = await services.repos.workingChanges({ path: repository.localPath, branch, base: target }).catch(() => null);
        if (work && work.files.length > 0) changed.set(repository.name, work.files);
      }
    }
    const before = read().tasks.find((candidate) => candidate.id === taskId)?.security;
    const security: TaskSecurity = {
      at: host.context().now,
      alerts: alertsForTask(alerts, changed).slice(0, 50),
      total,
      off,
      ...(problem ? { problem } : {}),
      ...(before?.ask ? { ask: before.ask } : {}),
    };
    write(changeTask(read(), taskId, (current) => ({ ...current, security })));
  }

  return {
    async checkSecurityAlerts(taskId) {
      const running = checking.get(taskId);
      if (running) return running;
      const work = check(taskId).finally(() => checking.delete(taskId));
      checking.set(taskId, work);
      return work;
    },
    async askSecurityFix(taskId, repository, alertId) {
      const at = host.context().now;
      write(
        changeTask(read(), taskId, (current) =>
          current.security
            ? {
                ...current,
                security: { ...current.security, ask: { alertId, repository, at } },
                history: [{ at, text: t.security.history.asked(current.security.alerts.find((alert) => alert.id === alertId)?.title ?? String(alertId)) }, ...current.history],
              }
            : current,
        ),
      );
    },
    async cancelSecurityFix(taskId) {
      write(
        changeTask(read(), taskId, (current) => {
          if (!current.security?.ask) return current;
          const { ask: _ask, ...rest } = current.security;
          return { ...current, security: rest };
        }),
      );
    },
  };
}
