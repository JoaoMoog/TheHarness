import type { MaestroApi, Snapshot, StartTaskInput, StartTaskResult } from '../../contracts/api';
import type { RepositoryDef } from '../../domain/model';
import { startBaseOf } from '../../domain/tasks/naming';
import * as change from '../../domain/tasks/transitions';
import type { ChangeContext } from '../../domain/tasks/transitions';
import type { Services } from '../ports';

/**
 * "Começar": a branch com o nome certo em cada repositório marcado, a partir
 * da branch escolhida (produção, por padrão) como está no servidor, o checkout feito e o
 * VS Code aberto neles. O card vai para "em andamento" pelo foco, que a tela
 * pede logo depois. Sem a conexão das pastas, começar é só dizer "estou nela".
 */

export interface StartHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
}

export type StartActions = Pick<MaestroApi, 'startTask' | 'openTaskInEditor'>;


export function startActions(host: StartHost): StartActions {
  const { read, write, services } = host;
  const repos = services.repos;

  const clonesOf = (snapshot: Snapshot, ids: readonly string[]): RepositoryDef[] =>
    ids.flatMap((id) => snapshot.repositories.filter((repository) => repository.id === id && repository.localPath));

  async function open(paths: string[]): Promise<StartTaskResult['editor']> {
    if (paths.length === 0 || !repos?.openEditor) return 'none';
    return repos.openEditor(paths).catch(() => 'none' as const);
  }

  return {
    async startTask(input: StartTaskInput) {
      const branch = input.branch.trim();
      const clones = repos?.startBranch && branch ? clonesOf(read(), input.repositoryIds) : [];
      const keptChanges: string[] = [];
      const bases: Record<string, string> = {};
      // Um repositório por vez: se o Git recusar um, o erro chega à tela e a tarefa ainda não começou.
      for (const repository of clones) {
        const base = startBaseOf(repository, input.from);
        if (!base) throw new Error(`No branch to start "${repository.name}" from.`);
        const { result } = await repos!.startBranch!({ path: repository.localPath, branch, base });
        bases[repository.id] = base;
        if (result === 'kept-changes') keptChanges.push(repository.name);
      }
      // Sem a conexão das pastas não há branch criada: a tarefa só começa.
      const repositoryIds = clones.map((repository) => repository.id);
      write(change.startTask(read(), { ...input, branch, repositoryIds }, host.context(), bases));
      const editor = await open(clones.map((repository) => repository.localPath));
      return { keptChanges, editor };
    },

    async openTaskInEditor(taskId) {
      const snapshot = read();
      const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
      if (!task) throw new Error(`Unknown task "${taskId}".`);
      return open(clonesOf(snapshot, task.repositories.map((entry) => entry.repositoryId)).map((repository) => repository.localPath));
    },
  };
}
