import type { Snapshot } from '../../contracts/api';
import type { ChatRequest } from '../../domain/chat/model';
import type { Task } from '../../domain/model';
import { keptChatRequests } from '../../domain/chat/requests';
import { changeTask } from '../../domain/connections/connected-state';
import { productionBranch } from '../../domain/delivery/team';
import { deadBranches } from '../../domain/delivery/branch-health';
import type { DeadBranchRepo, ReachRepo, TaskReach } from '../../domain/delivery/branch-health';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import type { Services } from '../ports';

/**
 * O agente que confere onde cada subida está e acha as branches mortas
 * (18/12). Lê o git deste computador; o único passo que escreve lá fora
 * (apagar branches) vira um pedido em "Para aprovar".
 */

export interface BranchHealthHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
}

export interface BranchHealthActions {
  /** Confere, pelo git, se o trabalho de cada tarefa já está na homologação e em produção. */
  checkReach(taskIds: string[]): Promise<void>;
  /** As branches mortas de cada repositório clonado dos sistemas da pessoa. */
  findDeadBranches(): Promise<DeadBranchRepo[]>;
  /** Pede para apagar as branches marcadas: o pedido espera em "Para aprovar". */
  askDeleteBranches(input: { repositoryId: string; branches: Array<{ name: string; sha: string; why: 'merged' | 'old' }> }): Promise<void>;
}

const problemOf = (error: unknown): string => (error instanceof Error ? error.message : String(error)).slice(0, 300);

export function branchHealthActions(host: BranchHealthHost): BranchHealthActions {
  const { read, write, services } = host;
  const now = (): string => host.context().now;
  const running = new Set<string>();

  async function reachOfTask(task: Task): Promise<ReachRepo[]> {
    const repos = services.repos;
    const out: ReachRepo[] = [];
    for (const entry of task.repositories) {
      const repository = read().repositories.find((each) => each.id === entry.repositoryId);
      if (!repository || !entry.branch) continue;
      const row: ReachRepo = { repository: repository.name, branch: entry.branch };
      if (!repos?.branchReach || !repository.localPath) {
        out.push({ ...row, problem: t.subidas.rehearsal.noClone });
        continue;
      }
      const hml = repository.environmentBranches.hml;
      const prod = productionBranch(repository);
      try {
        const found = await repos.branchReach({ path: repository.localPath, branch: entry.branch, targets: [hml, prod].filter(Boolean) });
        out.push({ ...row, ...(found[hml] !== undefined ? { hml: found[hml] } : {}), ...(found[prod] !== undefined ? { prod: found[prod] } : {}) });
      } catch (error) {
        out.push({ ...row, problem: problemOf(error) });
      }
    }
    return out;
  }

  return {
    async checkReach(taskIds) {
      for (const taskId of taskIds) {
        const task = read().tasks.find((each) => each.id === taskId);
        if (!task || running.has(taskId) || !task.repositories.some((entry) => entry.branch)) continue;
        running.add(taskId);
        const at = now();
        const save = (reach: TaskReach): void => write(changeTask(read(), taskId, (each) => ({ ...each, reach })));
        save({ at, status: 'running', repos: task.reach?.repos ?? [] });
        try {
          const repos = await reachOfTask(task);
          save({ at, status: repos.length > 0 && repos.every((repo) => repo.problem) ? 'failed' : 'done', repos });
        } finally {
          running.delete(taskId);
        }
      }
    },

    async findDeadBranches() {
      const snapshot = read();
      const repos = services.repos;
      const out: DeadBranchRepo[] = [];
      // Só os repositórios em uso: os dos sistemas e os das tarefas, clonados aqui.
      const used = new Set(snapshot.tasks.flatMap((task) => task.repositories.map((entry) => entry.repositoryId)));
      for (const repository of snapshot.repositories.filter((each) => each.localPath && (used.has(each.id) || snapshot.systems.some((system) => system.repositoryIds.includes(each.id))))) {
        if (!repos?.remoteBranches) break;
        try {
          const list = await repos.remoteBranches({ path: repository.localPath, production: productionBranch(repository) });
          const branches = deadBranches(list, { repository, tasks: snapshot.tasks, now: new Date(now()) });
          if (branches.length > 0) out.push({ repositoryId: repository.id, repository: repository.name, branches });
        } catch (error) {
          out.push({ repositoryId: repository.id, repository: repository.name, branches: [], problem: problemOf(error) });
        }
      }
      return out;
    },

    async askDeleteBranches({ repositoryId, branches }) {
      const repository = read().repositories.find((each) => each.id === repositoryId);
      if (!repository || branches.length === 0) return;
      const names = branches.map((each) => each.name);
      const request: ChatRequest = {
        kind: 'branch-delete',
        repositoryId,
        repository: repository.name,
        branches: branches.slice(0, 200),
        id: host.context().newId('rq'),
        at: now(),
        asked: t.branches.request.title(repository.name, names),
        status: 'waiting',
        origin: 'dead-branches',
      };
      write({ ...read(), chatRequests: keptChatRequests([request, ...(read().chatRequests ?? [])]) });
    },
  };
}
