import type { Snapshot } from '../snapshot';
import type { ReviewRequest, ReviewVote } from '../model';
import { cardsProjectOf } from '../connections/cards-project';

/** `<repositório>#<número>`: o mesmo pull request tem o mesmo id a cada leitura. */
export function reviewRequestId(request: Pick<ReviewRequest, 'repository' | 'pullRequestId'>): string {
  return `${request.repository}#${request.pullRequestId}`;
}

/** Os projetos do Azure onde está o código da pessoa: é neles que os pull requests ficam. */
export function reviewRequestProjects(snapshot: Pick<Snapshot, 'repositories' | 'systems'> & Partial<Pick<Snapshot, 'settings'>>): string[] {
  // O projeto que só guarda cards não tem código de ninguém.
  const cardsOnly = snapshot.settings ? cardsProjectOf({ settings: snapshot.settings }) : undefined;
  const projects = [
    ...snapshot.repositories.map((repository) => repository.azureProject),
    ...snapshot.systems.map((system) => system.code.azureProject),
  ].filter((project): project is string => Boolean(project && project.trim()) && project !== cardsOnly);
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

/** O número que o Azure DevOps usa para cada voto. */
export const VOTE_VALUE: Readonly<Record<ReviewVote, number>> = { approved: 10, suggestions: 5, none: 0, waiting: -5, rejected: -10 };

/** O voto que um número do Azure quer dizer. */
export function voteOf(value: number): ReviewVote {
  return value >= 10 ? 'approved' : value > 0 ? 'suggestions' : value <= -10 ? 'rejected' : value < 0 ? 'waiting' : 'none';
}
