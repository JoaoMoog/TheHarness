import type { RepositoryDef, Task } from '../model';

/**
 * Onde está cada subida e as branches mortas (18/12, pedido do João: "um
 * agente para verificar se aquela subida já está na branch de homologação ou
 * ela já subiu para produção" e "verificar branches mortas, que não são mais
 * utilizadas").
 *
 * As duas coisas leem o git deste computador (fetch e merge-base): nada é
 * escrito no servidor. Apagar uma branch morta é um pedido em "Para aprovar".
 */

/* ------------------------------------------------------------ onde está */

export interface ReachRepo {
  repository: string;
  branch: string;
  /** Todo o trabalho da branch já está na branch de homologação. */
  hml?: boolean;
  /** Todo o trabalho da branch já está em produção. */
  prod?: boolean;
  problem?: string;
}

export interface TaskReach {
  at: string;
  status: 'running' | 'done' | 'failed';
  repos: ReachRepo[];
}

/** Onde a tarefa está, juntando os repositórios: `true` só quando todos têm; `undefined` quando não deu para saber. */
export function reachOf(reach: TaskReach | undefined, where: 'hml' | 'prod'): boolean | undefined {
  if (!reach || reach.status !== 'done') return undefined;
  const known = reach.repos.filter((repo) => repo[where] !== undefined);
  if (known.length === 0) return undefined;
  return known.every((repo) => repo[where] === true);
}

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown, max = 300): string | undefined => (typeof value === 'string' && value ? value.slice(0, max) : undefined);
const flag = (value: unknown): boolean | undefined => (typeof value === 'boolean' ? value : undefined);

export function readTaskReach(value: unknown): TaskReach | undefined {
  if (!isRecord(value)) return undefined;
  const at = text(value['at'], 40);
  if (!at || !Array.isArray(value['repos'])) return undefined;
  const repos = value['repos'].flatMap((entry): ReachRepo[] => {
    if (!isRecord(entry)) return [];
    const repository = text(entry['repository'], 200);
    const branch = text(entry['branch'], 300);
    if (!repository || !branch) return [];
    const hml = flag(entry['hml']);
    const prod = flag(entry['prod']);
    const problem = text(entry['problem']);
    return [{ repository, branch, ...(hml !== undefined ? { hml } : {}), ...(prod !== undefined ? { prod } : {}), ...(problem ? { problem } : {}) }];
  });
  // Uma conferida que ficou rodando com o app fechado não diz nada.
  const status = value['status'] === 'done' ? 'done' : 'failed';
  return { at, status, repos };
}

/* -------------------------------------------------------- branches mortas */

export interface RemoteBranch {
  name: string;
  /** O commit da ponta, para apagar só se ninguém mexeu depois. */
  sha: string;
  /** ISO. */
  lastCommitAt: string;
  author: string;
  /** Tudo o que tem já está em produção. */
  merged: boolean;
}

/** Por que a branch parece morta: já foi toda para produção, ou ninguém mexe há muito tempo. */
export type DeadWhy = 'merged' | 'old';

export interface DeadBranch extends RemoteBranch {
  why: DeadWhy;
  /** Dias desde o último commit. */
  days: number;
}

export interface DeadBranchRepo {
  repositoryId: string;
  repository: string;
  branches: DeadBranch[];
  problem?: string;
}

/** Sem commit há mais disto, a branch parece abandonada. */
export const DEAD_DAYS = 60;

/** Branches que nunca entram na lista: as dos ambientes, as de release e as de quem está trabalhando nelas agora. */
const KEEP = /^(main|master|develop|dev|homolog\w*|hml|staging|release|production|prod)$|^release\//i;

/**
 * As branches mortas de um repositório: as que já estão todas em produção e
 * as sem commit há mais de `DEAD_DAYS` dias. Ficam de fora as dos ambientes,
 * as de release e as das tarefas abertas da pessoa.
 */
export function deadBranches(list: readonly RemoteBranch[], input: { repository: Pick<RepositoryDef, 'id' | 'environmentBranches'>; tasks: readonly Task[]; now: Date; days?: number }): DeadBranch[] {
  const limit = input.days ?? DEAD_DAYS;
  const environment = new Set(Object.values(input.repository.environmentBranches ?? {}).filter(Boolean).map((name) => name.toLowerCase()));
  const working = new Set(
    input.tasks.filter((task) => task.stage !== 'done').flatMap((task) => task.repositories.filter((entry) => entry.repositoryId === input.repository.id).map((entry) => entry.branch)),
  );
  return list
    .filter((branch) => !KEEP.test(branch.name) && !environment.has(branch.name.toLowerCase()) && !working.has(branch.name))
    .flatMap((branch): DeadBranch[] => {
      const days = Math.max(0, Math.floor((input.now.getTime() - new Date(branch.lastCommitAt).getTime()) / 86_400_000));
      if (branch.merged) return [{ ...branch, why: 'merged', days }];
      if (days > limit) return [{ ...branch, why: 'old', days }];
      return [];
    })
    .sort((a, b) => Number(b.why === 'merged') - Number(a.why === 'merged') || b.days - a.days);
}
