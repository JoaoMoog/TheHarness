import type { MaestroApi, Snapshot } from '../../contracts/api';
import { TASK_COMMITS_MAX } from '../../domain/tasks/task-board';
import type { TaskRepoCommits } from '../../domain/tasks/task-board';
import { FixError } from '../ports';
import type { Services } from '../ports';

/**
 * Os commits da tarefa, para a tela "Tarefas": em cada repositório dela, o que
 * a branch tem e a branch de onde ela saiu ainda não. Só lê o Git deste
 * computador; nada vai para o servidor nem para a IA. Um repositório que não
 * dá para ler fica na lista com o motivo, e os outros seguem.
 */

export interface TaskCommitsHost {
  read(): Snapshot;
  services: Services;
  now(): string;
}

export type TaskCommitsActions = Pick<MaestroApi, 'taskCommits'>;

export function taskCommitsActions(host: TaskCommitsHost): TaskCommitsActions {
  return {
    async taskCommits(taskId) {
      const snapshot = host.read();
      const task = snapshot.tasks.find((each) => each.id === taskId);
      const read = host.services.repos?.taskCommits?.bind(host.services.repos);
      const repositories: TaskRepoCommits[] = [];
      for (const entry of task?.repositories ?? []) {
        const repository = snapshot.repositories.find((each) => each.id === entry.repositoryId);
        const base = entry.from ?? repository?.baseBranch;
        const empty = (problem: TaskRepoCommits['problem']): TaskRepoCommits => ({ repositoryId: entry.repositoryId, repository: repository?.name ?? entry.repositoryId, branch: entry.branch, commits: [], problem });
        if (!read) {
          repositories.push(empty('no-git'));
          continue;
        }
        if (!repository?.localPath) {
          repositories.push(empty('no-clone'));
          continue;
        }
        try {
          const found = await read({ path: repository.localPath, branch: entry.branch, ...(base ? { base } : {}), max: TASK_COMMITS_MAX });
          if (!found) {
            repositories.push(empty('no-branch'));
            continue;
          }
          repositories.push({ ...empty(undefined), commits: found.commits, ...(found.base ? { base: found.base } : {}), ...(found.more ? { more: true } : {}) });
        } catch (error) {
          repositories.push(empty(error instanceof FixError && error.kind === 'git-missing' ? 'no-git' : 'unreadable'));
        }
      }
      return { taskId, at: host.now(), repositories: repositories.map(({ problem, ...rest }) => (problem ? { ...rest, problem } : rest)) };
    },
  };
}
