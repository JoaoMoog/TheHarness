import type { RepositoryDef } from '../model';

/**
 * O que a revisão mostra, por repositório (ideia 3 de dezembro, como os
 * filtros de severidade do Copilot): tudo, trava e atenção, ou só o que trava.
 * O resto não some: fica recolhido numa linha que abre. Nos PRs dos colegas o
 * filtro vale só para a pessoa (é um ajuste deste computador).
 */

export type ReviewShows = 'all' | 'blockers-and-warnings' | 'blockers';
export const REVIEW_SHOWS: readonly ReviewShows[] = ['all', 'blockers-and-warnings', 'blockers'];

type Severity = 'blocker' | 'warning' | 'suggestion';

export const isReviewShows = (value: unknown): value is ReviewShows => REVIEW_SHOWS.includes(value as ReviewShows);

/** O filtro de um repositório, pelo nome ou id; sem escolha, tudo. */
export function reviewShowsOf(repositories: readonly RepositoryDef[], repository: string | undefined): ReviewShows {
  const found = repository ? repositories.find((each) => each.id === repository || each.name === repository) : undefined;
  return found?.reviewShows ?? 'all';
}

/** O mais aberto entre vários repositórios: uma revisão que junta dois não esconde o que um deles quer ver. */
export function widest(levels: readonly ReviewShows[]): ReviewShows {
  if (levels.length === 0) return 'all';
  return REVIEW_SHOWS.find((level) => levels.includes(level)) ?? 'all';
}

const SHOWN: Record<ReviewShows, ReadonlySet<Severity>> = {
  all: new Set(['blocker', 'warning', 'suggestion']),
  'blockers-and-warnings': new Set(['blocker', 'warning']),
  blockers: new Set(['blocker']),
};

/** Separa os achados: os que aparecem e quantos de cada tipo ficaram recolhidos. A ordem é a da revisão. */
export function splitFindings<T extends { severity: Severity }>(findings: readonly T[], shows: ReviewShows): { shown: T[]; hidden: T[]; hiddenWarnings: number; hiddenSuggestions: number } {
  const keep = SHOWN[shows];
  const shown = findings.filter((each) => keep.has(each.severity));
  const hidden = findings.filter((each) => !keep.has(each.severity));
  return {
    shown,
    hidden,
    hiddenWarnings: hidden.filter((each) => each.severity === 'warning').length,
    hiddenSuggestions: hidden.filter((each) => each.severity === 'suggestion').length,
  };
}

/** O repositório com o filtro novo ('all' tira o campo). */
export function withReviewShows(repository: RepositoryDef, shows: ReviewShows): RepositoryDef {
  const { reviewShows: _old, ...rest } = repository;
  return shows === 'all' ? rest : { ...rest, reviewShows: shows };
}
