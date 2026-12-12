import type { MaestroApi, Snapshot } from '../../contracts/api';
import { MANIFESTS_MAX, allPackageChanges } from '../../domain/delivery/release-contents';
import type { ReleaseRepoContents } from '../../domain/delivery/release-contents';
import type { Services } from '../ports';

/**
 * "O que sobe": para cada repositório de uma Subida, o Git deste computador diz
 * o que a branch de release muda sobre produção e quais pacotes de dependência
 * mudam. Nada vai para a IA. Um repositório que não dá para ler fica na lista
 * com o motivo, e os outros seguem.
 */

export interface ReleaseContentsHost {
  read(): Snapshot;
  services: Services;
  now(): string;
}

export type ReleaseContentsActions = Pick<MaestroApi, 'releaseContents'>;

export function releaseContentsActions(host: ReleaseContentsHost): ReleaseContentsActions {
  return {
    async releaseContents(releaseId) {
      const snapshot = host.read();
      const release = (snapshot.releases ?? []).find((each) => each.id === releaseId);
      if (!release) return { releaseId, at: host.now(), repositories: [] };
      const read = host.services.repos?.releaseContents?.bind(host.services.repos);
      const repositories: ReleaseRepoContents[] = [];
      for (const branch of release.branches) {
        const repository = snapshot.repositories.find((candidate) => candidate.name === branch.repository);
        const empty = (problem: ReleaseRepoContents['problem']): ReleaseRepoContents => ({ repository: branch.repository, files: [], packages: [], problem });
        if (!read) {
          repositories.push(empty('no-git'));
          continue;
        }
        if (!repository?.localPath) {
          repositories.push(empty('no-clone'));
          continue;
        }
        try {
          const found = await read({ path: repository.localPath, repository: branch.repository, base: branch.base, branch: branch.branch, head: branch.pullRequest?.mergeCommit ?? branch.commit });
          repositories.push({ repository: branch.repository, files: found.files, packages: allPackageChanges(found.manifests.slice(0, MANIFESTS_MAX)), ...(found.scripts?.length ? { scripts: found.scripts } : {}) });
        } catch {
          // Sem rede, sem a branch ou sem Git: o detalhe mostra o resto e diz o que faltou.
          repositories.push(empty('unreadable'));
        }
      }
      return { releaseId, at: host.now(), repositories };
    },
  };
}
