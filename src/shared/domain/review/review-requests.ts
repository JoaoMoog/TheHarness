import type { Snapshot } from '../snapshot';
import type { ReviewRequest } from '../model';

/** `<repositório>#<número>`: o mesmo pull request tem o mesmo id a cada leitura. */
export function reviewRequestId(request: Pick<ReviewRequest, 'repository' | 'pullRequestId'>): string {
  return `${request.repository}#${request.pullRequestId}`;
}

/** Os projetos do Azure onde está o código da pessoa: é neles que os pull requests ficam. */
export function reviewRequestProjects(snapshot: Pick<Snapshot, 'repositories' | 'systems'>): string[] {
  const projects = [
    ...snapshot.repositories.map((repository) => repository.azureProject),
    ...snapshot.systems.map((system) => system.code.azureProject),
  ].filter((project): project is string => Boolean(project && project.trim()));
  return [...new Set(projects)];
}

/**
 * O que ainda espera a pessoa: os que ela não aprovou nem recusou, o mais
 * antigo primeiro (é o que mais segura alguém). Filtrado pelo sistema quando
 * um está escolhido.
 */
export function waitingReviews(snapshot: Pick<Snapshot, 'reviewRequests' | 'repositories' | 'systems'>, systemId: string | null): ReviewRequest[] {
  const used = new Set(snapshot.systems.flatMap((system) => system.repositoryIds));
  const inSystem = (request: ReviewRequest): boolean => {
    const repository = snapshot.repositories.find((candidate) => candidate.name === request.repository);
    // Um repositório conhecido que a pessoa deixou de fora dos sistemas não aparece em lugar nenhum.
    if (systemId === null) return !repository || used.has(repository.id);
    return Boolean(repository && snapshot.systems.find((system) => system.id === systemId)?.repositoryIds.includes(repository.id));
  };
  return (snapshot.reviewRequests ?? [])
    .filter((request) => request.vote !== 'approved' && request.vote !== 'rejected' && inSystem(request))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
