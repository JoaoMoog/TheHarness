import type { Snapshot } from '../../contracts/api';
import type { RepositoryDef, Task } from '../../domain/model';
import { changeTask } from '../../domain/connections/connected-state';
import { productionBranch } from '../../domain/delivery/team';
import { rehearsalStatus } from '../../domain/delivery/rehearsal';
import type { Rehearsal, RehearsalEnvironment, RehearsalRepo } from '../../domain/delivery/rehearsal';
import { DEFECTS_MAX, defectTotals } from '../../domain/quality/defects';
import type { DefectScore } from '../../domain/quality/defects';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import type { Services } from '../ports';

/**
 * O ensaio e a nota dos testes (18/12, plano da visão de subidas). Os dois
 * rodam só neste computador, numa pasta à parte de cada clone, e nada vai
 * para o servidor: o resultado fica na tarefa e aparece nos portões do quadro
 * das subidas e no "Subir para Homologação".
 */

export interface RehearsalHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
}

export interface RehearsalActions {
  /** O ensaio da junção (homologação) ou da Subida (produção, com as tarefas juntas). */
  rehearse(input: { taskIds: string[]; environment: RehearsalEnvironment }): Promise<Rehearsal | undefined>;
  /** Planta defeitos nas linhas que a tarefa mudou e vê quantos os testes pegam. */
  plantDefects(taskId: string): Promise<DefectScore | undefined>;
}

const problemOf = (error: unknown): string => (error instanceof Error ? error.message : String(error)).slice(0, 300);

/** Os repositórios das tarefas e as branches de cada um, na ordem das tarefas. */
function placesOf(snapshot: Snapshot, tasks: readonly Task[]): Array<{ repository: RepositoryDef; branches: string[] }> {
  const places = new Map<string, { repository: RepositoryDef; branches: string[] }>();
  for (const task of tasks) {
    for (const entry of task.repositories) {
      const repository = snapshot.repositories.find((each) => each.id === entry.repositoryId);
      if (!repository || !entry.branch) continue;
      const place = places.get(repository.id) ?? { repository, branches: [] };
      if (!place.branches.includes(entry.branch)) place.branches.push(entry.branch);
      places.set(repository.id, place);
    }
  }
  return [...places.values()];
}

export function rehearsalActions(host: RehearsalHost): RehearsalActions {
  const { read, write, services } = host;
  const now = (): string => host.context().now;
  const running = new Set<string>();

  function setRehearsal(taskIds: readonly string[], environment: RehearsalEnvironment, rehearsal: Rehearsal, history?: string): void {
    let next = read();
    for (const taskId of taskIds) {
      next = changeTask(next, taskId, (task) => ({
        ...task,
        rehearsal: { ...task.rehearsal, [environment]: rehearsal },
        ...(history ? { history: [{ at: now(), text: history }, ...task.history] } : {}),
      }));
    }
    write(next);
  }

  async function rehearse({ taskIds, environment }: { taskIds: string[]; environment: RehearsalEnvironment }): Promise<Rehearsal | undefined> {
    const snapshot = read();
    const tasks = taskIds.map((id) => snapshot.tasks.find((task) => task.id === id)).filter((task): task is Task => task !== undefined);
    const key = `${environment}:${taskIds.join(',')}`;
    if (tasks.length === 0 || running.has(key)) return undefined;
    const repos = services.repos;
    const together = environment === 'prod' && tasks.length > 1 ? tasks.map((task) => task.title) : undefined;
    const started: Rehearsal = { environment, at: now(), status: 'running', repos: [], ...(together ? { together } : {}) };
    running.add(key);
    setRehearsal(taskIds, environment, started);
    try {
      const results: RehearsalRepo[] = [];
      for (const { repository, branches } of placesOf(snapshot, tasks)) {
        const base = environment === 'hml' ? repository.environmentBranches.hml || productionBranch(repository) : productionBranch(repository);
        const repo: RehearsalRepo = { repository: repository.name, base, branches, conflicts: [] };
        if (!repos?.rehearseMerge || !repository.localPath) {
          results.push({ ...repo, problem: t.subidas.rehearsal.noClone });
          continue;
        }
        try {
          const done = await repos.rehearseMerge({ path: repository.localPath, base, branches, ...(repository.testCommand ? { command: repository.testCommand } : {}) });
          results.push({
            ...repo,
            conflicts: done.conflicts,
            ...(done.tests ? { tests: { status: done.tests.status, ...(done.tests.command ? { command: done.tests.command } : {}), ...(done.tests.output ? { output: done.tests.output } : {}), ...(done.tests.seconds !== undefined ? { seconds: done.tests.seconds } : {}), ...(done.tests.reason ? { reason: done.tests.reason } : {}) } } : {}),
          });
        } catch (error) {
          results.push({ ...repo, problem: problemOf(error) });
        }
      }
      const status = rehearsalStatus(results);
      const finished: Rehearsal = { ...started, status, repos: results, finishedAt: now() };
      setRehearsal(taskIds, environment, finished, t.subidas.rehearsal.history(environment, status));
      return finished;
    } finally {
      running.delete(key);
    }
  }

  async function plantDefects(taskId: string): Promise<DefectScore | undefined> {
    const snapshot = read();
    const task = snapshot.tasks.find((each) => each.id === taskId);
    if (!task || running.has(`defects:${taskId}`)) return undefined;
    const repos = services.repos;
    const save = (score: DefectScore, history?: string): void =>
      write(changeTask(read(), taskId, (each) => ({ ...each, defects: score, ...(history ? { history: [{ at: now(), text: history }, ...each.history] } : {}) })));
    const at = now();
    running.add(`defects:${taskId}`);
    save({ at, status: 'running', runs: [] });
    try {
      const runs: DefectScore['runs'] = [];
      let problem: string | undefined;
      for (const { repository, branches } of placesOf(snapshot, [task])) {
        const branch = branches[0];
        if (!branch) continue;
        if (!repos?.plantDefects || !repository.localPath) {
          problem = t.subidas.rehearsal.noClone;
          continue;
        }
        try {
          const run = await repos.plantDefects({ path: repository.localPath, branch, base: productionBranch(repository), max: DEFECTS_MAX, ...(repository.testCommand ? { command: repository.testCommand } : {}) });
          runs.push({ ...run, repository: repository.name });
        } catch (error) {
          problem = problemOf(error);
        }
      }
      const score: DefectScore = { at, status: runs.length === 0 && problem ? 'failed' : 'done', runs, ...(problem ? { problem } : {}) };
      const { planted, caught } = defectTotals(score);
      save(score, t.subidas.defects.history(planted, caught));
      return score;
    } finally {
      running.delete(`defects:${taskId}`);
    }
  }

  return { rehearse, plantDefects };
}
