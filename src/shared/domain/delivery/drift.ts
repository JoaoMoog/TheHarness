import type { Snapshot } from '../snapshot';
import { ENVIRONMENT_ORDER } from '../model';
import type { EnvironmentId, RepositoryDef } from '../model';

/**
 * A divergência entre os ambientes: um commit que está num ambiente mais
 * adiante (homologação, produção) e não está num de antes. O caso clássico é
 * o hotfix que foi direto para produção e nunca voltou para a dev: na próxima
 * subida, a correção some. O que está em dev e ainda não subiu não é
 * divergência, é só o caminho normal.
 *
 * "Não está" quer dizer que a mudança não está lá, não só o commit: um
 * cherry-pick da release, com outro hash, conta como presente.
 */

/** Um commit que está em `foundIn` e cuja mudança falta em `missingIn`. */
export interface DriftCommit {
  sha: string;
  subject: string;
  author: string;
  /** Quando o commit foi feito (ISO). */
  at: string;
  /** Os ambientes onde ele está, do mais adiante para trás. */
  foundIn: EnvironmentId[];
  /** Os ambientes de antes onde a mudança falta. */
  missingIn: EnvironmentId[];
}

/** O pull request que leva um commit de volta para a dev. */
export interface DriftBringBack {
  status: 'preparing' | 'pr-open' | 'failed';
  branch: string;
  at: string;
  pullRequest?: { id: number; url: string };
  problem?: string;
}

/** O que a última conferida achou num repositório. */
export interface RepositoryDrift {
  repositoryId: string;
  checkedAt: string;
  /** As branches comparadas. */
  branches: Partial<Record<EnvironmentId, string>>;
  /** Os commits fora do lugar, os mais novos primeiro. */
  commits: DriftCommit[];
  /** Por commit (sha): o pull request que leva ele de volta para a dev. */
  bringBack?: Record<string, DriftBringBack>;
  /** Por que a conferida não deu certo da última vez (o que se sabia fica). */
  problem?: string;
}

/** As branches de um repositório que dá para comparar: as definidas e diferentes umas das outras. */
export function driftBranches(repository: Pick<RepositoryDef, 'environmentBranches'>): Partial<Record<EnvironmentId, string>> {
  const seen = new Set<string>();
  const branches: Partial<Record<EnvironmentId, string>> = {};
  for (const environment of ENVIRONMENT_ORDER) {
    const branch = repository.environmentBranches[environment]?.trim();
    if (!branch || seen.has(branch)) continue;
    seen.add(branch);
    branches[environment] = branch;
  }
  return branches;
}

/** Os pares a comparar, do ambiente mais adiante para o de antes. */
export function driftPairs(branches: Partial<Record<EnvironmentId, string>>): Array<{ upper: EnvironmentId; lower: EnvironmentId }> {
  const present = ENVIRONMENT_ORDER.filter((environment) => branches[environment]);
  const pairs: Array<{ upper: EnvironmentId; lower: EnvironmentId }> = [];
  for (let high = present.length - 1; high > 0; high -= 1) for (let low = high - 1; low >= 0; low -= 1) pairs.push({ upper: present[high]!, lower: present[low]! });
  return pairs;
}

/** Os repositórios que dá para conferir: clonados neste computador e com ao menos dois ambientes. */
export function driftCandidates(snapshot: Pick<Snapshot, 'repositories' | 'systems'>): RepositoryDef[] {
  // Só os repositórios que a pessoa escolheu usar num sistema: um clone esquecido no computador não conta.
  const used = new Set(snapshot.systems.flatMap((system) => system.repositoryIds));
  return snapshot.repositories.filter((repository) => used.has(repository.id) && repository.localPath && driftPairs(driftBranches(repository)).length > 0);
}

/** Pede ação: a mudança falta na dev, de onde o trabalho novo sai. Falta só em homologação é o caminho de volta, já andando. */
export const needsBringBack = (commit: DriftCommit): boolean => commit.missingIn.includes('dev');

/** A divergência dos repositórios de um sistema (ou de todos), só dos que têm algo fora do lugar. */
export function driftOf(snapshot: Pick<Snapshot, 'drift' | 'repositories' | 'systems'>, systemId: string | null): Array<RepositoryDrift & { repository: RepositoryDef }> {
  const allowed = systemId === null ? null : new Set(snapshot.systems.find((system) => system.id === systemId)?.repositoryIds ?? []);
  return (snapshot.drift ?? []).flatMap((drift) => {
    const repository = snapshot.repositories.find((candidate) => candidate.id === drift.repositoryId);
    if (!repository || (allowed && !allowed.has(repository.id)) || drift.commits.length === 0) return [];
    return [{ ...drift, repository }];
  });
}

/** Junta o que cada par achou num commit só, com todos os ambientes onde ele está e onde falta. */
export function mergeDrift(found: Array<{ upper: EnvironmentId; lower: EnvironmentId; commits: Array<Omit<DriftCommit, 'foundIn' | 'missingIn'>> }>, presentIn: (sha: string) => EnvironmentId[]): DriftCommit[] {
  const bySha = new Map<string, DriftCommit>();
  for (const { lower, commits } of found) {
    for (const commit of commits) {
      const known = bySha.get(commit.sha) ?? { ...commit, foundIn: presentIn(commit.sha), missingIn: [] };
      if (!known.missingIn.includes(lower)) known.missingIn.push(lower);
      bySha.set(commit.sha, known);
    }
  }
  const order = (list: EnvironmentId[]): EnvironmentId[] => ENVIRONMENT_ORDER.filter((environment) => list.includes(environment));
  return [...bySha.values()]
    .map((commit) => ({ ...commit, foundIn: order(commit.foundIn).reverse(), missingIn: order(commit.missingIn) }))
    .sort((a, b) => b.at.localeCompare(a.at));
}

/** O nome da branch que leva um commit de volta para a dev. */
export const bringBackBranch = (sha: string): string => `volta/${sha.slice(0, 8)}`;
