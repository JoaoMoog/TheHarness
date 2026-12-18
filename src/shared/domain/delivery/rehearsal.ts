import type { Task } from '../model';
import type { TeamActivity } from './team';
import { inHomologation, myFiles, teamOverlaps } from './team';

/**
 * O ensaio (18/12, plano da visão de subidas): antes de juntar uma tarefa na
 * homologação, o Maestro junta, numa pasta à parte deste computador (um
 * worktree do Git), a homologação como está agora no servidor com a branch da
 * tarefa, e roda os testes ali. Antes da Subida, o mesmo com produção e só as
 * tarefas daquela Subida, juntas. Nada vai para o servidor: é um ensaio.
 *
 * Também aqui: a fila da homologação (um por vez em cada repositório) e o
 * aviso de "testada junto com outra que fica".
 */

export type RehearsalEnvironment = 'hml' | 'prod';

export type RehearsalStatus = 'running' | 'passed' | 'failed' | 'conflict' | 'not-run';

/** Os testes do ensaio num repositório, como voltaram da pasta à parte. */
export interface RehearsalTests {
  status: 'passed' | 'failed' | 'not-run';
  command?: string;
  /** Por que não rodou: o repositório não diz como testar, ou passou do tempo. */
  reason?: 'no-command' | 'timeout' | 'not-checked-out';
  /** O fim do que os testes escreveram. */
  output?: string[];
  seconds?: number;
}

/** O ensaio num repositório: a base, as branches juntadas em cima, o que deu conflito e os testes. */
export interface RehearsalRepo {
  repository: string;
  base: string;
  branches: string[];
  /** A branch que não entrou limpa, e em quais arquivos. Parou nela. */
  conflicts: Array<{ branch: string; files: string[] }>;
  tests?: RehearsalTests;
  /** O que deu errado antes de juntar (a rede, o Git), em palavras simples. */
  problem?: string;
}

export interface Rehearsal {
  environment: RehearsalEnvironment;
  at: string;
  finishedAt?: string;
  status: RehearsalStatus;
  repos: RehearsalRepo[];
  /** No ensaio da Subida: as outras tarefas que foram juntas (os títulos). */
  together?: string[];
}

/** Os ensaios de uma tarefa: o da homologação e o da produção. */
export type TaskRehearsals = Partial<Record<RehearsalEnvironment, Rehearsal>>;

/** Como o ensaio acabou, pelo que voltou de cada repositório. */
export function rehearsalStatus(repos: readonly RehearsalRepo[]): Exclude<RehearsalStatus, 'running'> {
  if (repos.some((repo) => repo.conflicts.length > 0)) return 'conflict';
  if (repos.some((repo) => repo.tests?.status === 'failed')) return 'failed';
  // Sem clone ou sem como rodar: o ensaio não diz nada (o portão fica em atenção, a fila segue).
  if (repos.some((repo) => repo.problem)) return 'not-run';
  if (repos.length === 0 || repos.every((repo) => !repo.tests || repo.tests.status === 'not-run')) return 'not-run';
  return 'passed';
}

/** O ensaio que ainda vale: o de agora, desde que ninguém tenha juntado algo depois dele (`since`). */
export function rehearsalOf(task: Pick<Task, 'rehearsal'>, environment: RehearsalEnvironment): Rehearsal | undefined {
  return task.rehearsal?.[environment];
}

/* ------------------------------------------------------------------ a fila */

/** Quem está na frente na fila da homologação: entrando lá agora, nos mesmos repositórios. */
export interface QueueAhead {
  title: string;
  owner?: string;
  /** A própria pessoa (outra tarefa dela). */
  mine: boolean;
}

/** As etapas de uma subida para homologação que ainda não terminaram: quem está nelas ocupa a fila. */
const ENTERING = new Set(['reviewing', 'review-blocked', 'pr-open', 'waiting-pipeline', 'pipeline-running']);

/**
 * Quem está na frente de uma tarefa na fila da homologação: as outras tarefas
 * da pessoa entrando lá nos mesmos repositórios, e os pull requests abertos
 * dos colegas para a homologação desses repositórios (o Azure diz). Vazio: a
 * vez é dela.
 */
/** Outra tarefa que entrou na fila antes desta (a desta pode nem estar na fila ainda). */
function queuedBefore(other: Task, task: Task): boolean {
  const theirs = other.promotions.hml.queued;
  const mine = task.promotions.hml.queued;
  return Boolean(theirs && (!mine || theirs < mine || (theirs === mine && other.id < task.id)));
}

export function queueAhead(
  state: { tasks: readonly Task[]; team?: TeamActivity; repositories: ReadonlyArray<{ id: string; name: string }> },
  taskId: string,
): QueueAhead[] {
  const task = state.tasks.find((each) => each.id === taskId);
  if (!task) return [];
  const names = new Set(task.repositories.map((entry) => state.repositories.find((repository) => repository.id === entry.repositoryId)?.name).filter((name): name is string => Boolean(name)));
  const ids = new Set(task.repositories.map((entry) => entry.repositoryId));
  const own = state.tasks
    .filter((other) => other.id !== taskId && other.stage !== 'done' && (ENTERING.has(other.promotions.hml.status) || queuedBefore(other, task)) && other.repositories.some((entry) => ids.has(entry.repositoryId)))
    .map((other) => ({ title: other.title, mine: true }));
  const ownBranches = new Set(state.tasks.flatMap((each) => each.repositories.map((entry) => entry.branch)));
  const team = (state.team?.branches ?? [])
    .filter((branch) => !branch.mine && !ownBranches.has(branch.branch) && names.has(branch.repository) && branch.pullRequest?.environment === 'hml' && !branch.reached.includes('hml'))
    .map((branch) => ({ title: branch.pullRequest?.title || branch.branch, owner: branch.author, mine: false }));
  return [...own, ...team];
}

/* -------------------------------------------------------- testada junto */

/** Uma tarefa da Subida que foi testada em homologação junto com outra que mexe nos mesmos arquivos e não vai subir agora. */
export interface TestedTogether {
  taskId: string;
  title: string;
  /** A outra: título (ou branch) e de quem é. */
  other: string;
  owner?: string;
  files: string[];
}

/**
 * Antes da Subida: cada tarefa dela que mexe nos mesmos arquivos de outra que
 * está em homologação e fica (de um colega, ou da própria pessoa fora desta
 * Subida). O que passou no teste passou com as duas juntas; sozinha, pode se
 * comportar diferente.
 */
export function testedTogether(
  state: { tasks: readonly Task[]; team?: TeamActivity; repositories: ReadonlyArray<{ id: string; name: string }> },
  taskIds: readonly string[],
): TestedTogether[] {
  const inRelease = new Set(taskIds);
  const nameOf = (id: string): string => state.repositories.find((repository) => repository.id === id)?.name ?? id;
  const releaseBranches = state.tasks.filter((task) => inRelease.has(task.id)).flatMap((task) => task.repositories.map((entry) => ({ repository: nameOf(entry.repositoryId), branch: entry.branch })));
  const found: TestedTogether[] = [];
  for (const task of state.tasks.filter((each) => inRelease.has(each.id))) {
    const branches = task.repositories.map((entry) => ({ repository: nameOf(entry.repositoryId), branch: entry.branch }));
    const files = myFiles(state.team, branches);
    if (files.length === 0) continue;
    // Os colegas (e as branches da própria pessoa fora da Subida) que estão em homologação.
    const team = state.team ? { ...state.team, branches: state.team.branches.map((branch) => ({ ...branch, mine: false })) } : undefined;
    for (const overlap of teamOverlaps(files, team, { skip: releaseBranches, environment: 'hml' })) {
      if (overlap.sameFiles.length === 0 || !inHomologation(overlap.branch) || !overlap.branch.reached.includes('hml')) continue;
      const owner = state.tasks.find((each) => !inRelease.has(each.id) && each.repositories.some((entry) => entry.branch === overlap.branch.branch));
      found.push({
        taskId: task.id,
        title: task.title,
        other: owner?.title ?? (overlap.branch.pullRequest?.title || overlap.branch.branch),
        ...(owner ? {} : { owner: overlap.branch.author }),
        files: overlap.sameFiles.slice(0, 5),
      });
    }
  }
  return found;
}

/* --------------------------------------------------------- ler do arquivo */

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown, max = 400): string | undefined => (typeof value === 'string' && value.length > 0 ? value.slice(0, max) : undefined);
const words = (value: unknown, max = 50): string[] => (Array.isArray(value) ? value.filter((each): each is string => typeof each === 'string').slice(0, max).map((each) => each.slice(0, 400)) : []);

function readTests(value: unknown): RehearsalTests | undefined {
  if (!isRecord(value)) return undefined;
  const status = value['status'] === 'passed' || value['status'] === 'failed' ? value['status'] : 'not-run';
  const reason = value['reason'] === 'no-command' || value['reason'] === 'timeout' || value['reason'] === 'not-checked-out' ? value['reason'] : undefined;
  const command = text(value['command']);
  const output = words(value['output'], 40);
  return {
    status,
    ...(reason ? { reason } : {}),
    ...(command ? { command } : {}),
    ...(output.length > 0 ? { output } : {}),
    ...(typeof value['seconds'] === 'number' ? { seconds: value['seconds'] } : {}),
  };
}

function readOne(value: unknown, closed: string): Rehearsal | undefined {
  if (!isRecord(value) || (value['environment'] !== 'hml' && value['environment'] !== 'prod') || typeof value['at'] !== 'string') return undefined;
  const repos: RehearsalRepo[] = (Array.isArray(value['repos']) ? value['repos'] : []).filter(isRecord).slice(0, 20).map((repo) => {
    const tests = readTests(repo['tests']);
    const problem = text(repo['problem']);
    return {
      repository: text(repo['repository'], 200) ?? '',
      base: text(repo['base'], 200) ?? '',
      branches: words(repo['branches'], 30),
      conflicts: (Array.isArray(repo['conflicts']) ? repo['conflicts'] : [])
        .filter(isRecord)
        .slice(0, 20)
        .map((conflict) => ({ branch: text(conflict['branch'], 200) ?? '', files: words(conflict['files'], 30) })),
      ...(tests ? { tests } : {}),
      ...(problem ? { problem } : {}),
    };
  });
  const known = ['passed', 'failed', 'conflict', 'not-run'] as const;
  const status = (known as readonly unknown[]).includes(value['status']) ? (value['status'] as RehearsalStatus) : 'not-run';
  const together = words(value['together'], 20);
  // Um ensaio que estava rodando quando o app fechou volta como "não rodou", com o motivo.
  const interrupted = value['status'] === 'running';
  return {
    environment: value['environment'],
    at: value['at'],
    status,
    repos: interrupted ? [...repos, { repository: '', base: '', branches: [], conflicts: [], problem: closed }] : repos,
    ...(text(value['finishedAt']) ? { finishedAt: text(value['finishedAt'])! } : {}),
    ...(together.length > 0 ? { together } : {}),
  };
}

/** Lê os ensaios de uma tarefa do arquivo de dados. */
export function readRehearsals(value: unknown, closed: string): TaskRehearsals | undefined {
  if (!isRecord(value)) return undefined;
  const hml = readOne(value['hml'], closed);
  const prod = readOne(value['prod'], closed);
  return hml || prod ? { ...(hml ? { hml } : {}), ...(prod ? { prod } : {}) } : undefined;
}
