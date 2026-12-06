import type { Snapshot } from '../snapshot';
import { ENVIRONMENT_ORDER } from '../model';
import type { AuditEntry, EnvironmentId, PipelineRun, PromotionStatus, SystemDef, Task } from '../model';

/**
 * O painel de ambientes: o que está em Desenvolvimento, em Homologação e em
 * Produção, lado a lado, sistema por sistema. Tudo sai do que o app já sabe:
 * a subida de cada tarefa, as execuções de pipeline e o histórico.
 */

/** O que está a caminho de um ambiente: marcado, com o pull request aberto ou com a pipeline rodando. */
export const MOVING: readonly PromotionStatus[] = ['scheduled', 'reviewing', 'review-blocked', 'pr-open', 'waiting-pipeline', 'pipeline-running', 'pipeline-failed'];

export interface EnvironmentBranch {
  repository: string;
  /** Vazio quando ninguém disse qual é a branch deste ambiente. */
  branch: string;
  /** A última execução de pipeline nessa branch que o app viu. */
  run?: PipelineRun;
}

export interface EnvironmentColumn {
  environment: EnvironmentId;
  branches: EnvironmentBranch[];
  /** As tarefas no ar aqui, as que subiram por último primeiro. */
  live: Array<{ task: Task; at?: string }>;
  /** As que estão subindo para cá agora, ou que falharam no caminho. */
  moving: Array<{ task: Task; status: PromotionStatus; at?: string; scheduledFor?: string }>;
  /** No ar no ambiente anterior, e ainda não aqui. Vazio em Desenvolvimento. */
  waiting: Task[];
  /** A última vez que algo chegou aqui, segundo o histórico; ou, sem histórico, segundo as tarefas. */
  lastLanding?: { at: string; entry?: AuditEntry };
}

export interface SystemEnvironments {
  /** Ausente para as tarefas que não dizem de qual sistema são. */
  system?: SystemDef;
  columns: EnvironmentColumn[];
}

const newest = (a?: string, b?: string): number => (b ?? '').localeCompare(a ?? '');

/** Os ambientes lado a lado, de cada sistema (ou só de `systemId`), e das tarefas sem sistema quando há alguma subindo ou no ar. */
export function environmentsBoard(snapshot: Pick<Snapshot, 'systems' | 'repositories' | 'tasks' | 'pipelines' | 'runs' | 'audit'>, systemId: string | null = null): SystemEnvironments[] {
  const systems: Array<SystemDef | undefined> = snapshot.systems.filter((system) => systemId === null || system.id === systemId);
  const known = new Set(snapshot.systems.map((system) => system.id));
  if (systemId === null && snapshot.tasks.some((task) => !task.systemId || !known.has(task.systemId))) systems.push(undefined);

  const boards: SystemEnvironments[] = [];
  for (const system of systems) {
    const tasks = snapshot.tasks.filter((task) => (system ? task.systemId === system.id : !task.systemId || !known.has(task.systemId)));
    const repositories = system ? snapshot.repositories.filter((repository) => system.repositoryIds.includes(repository.id)) : [];
    const columns = ENVIRONMENT_ORDER.map((environment, index): EnvironmentColumn => {
      const previous = index > 0 ? ENVIRONMENT_ORDER[index - 1] : undefined;
      const live = tasks
        .filter((task) => task.promotions[environment]?.status === 'live')
        .map((task) => ({ task, ...(task.promotions[environment].updatedAt ? { at: task.promotions[environment].updatedAt } : {}) }))
        .sort((a, b) => newest(a.at, b.at));
      const moving = tasks
        .filter((task) => MOVING.includes(task.promotions[environment]?.status))
        .map((task) => {
          const promotion = task.promotions[environment];
          return {
            task,
            status: promotion.status,
            ...(promotion.updatedAt ? { at: promotion.updatedAt } : {}),
            ...(promotion.scheduledFor ? { scheduledFor: promotion.scheduledFor } : {}),
          };
        })
        .sort((a, b) => (a.scheduledFor ?? a.at ?? '').localeCompare(b.scheduledFor ?? b.at ?? ''));
      const waiting = previous
        ? tasks.filter(
            (task) =>
              task.stage !== 'done' &&
              task.promotions[previous]?.status === 'live' &&
              task.promotions[environment]?.status !== 'live' &&
              !MOVING.includes(task.promotions[environment]?.status),
          )
        : [];
      const branches = repositories.map((repository): EnvironmentBranch => {
        const branch = repository.environmentBranches[environment] ?? '';
        const pipelineIds = new Set(snapshot.pipelines.filter((pipeline) => pipeline.repositoryId === repository.id).map((pipeline) => pipeline.id));
        const run = branch
          ? snapshot.runs.filter((each) => pipelineIds.has(each.pipelineId) && each.branch === branch).sort((a, b) => newest(a.startedAt, b.startedAt))[0]
          : undefined;
        return { repository: repository.name, branch, ...(run ? { run } : {}) };
      });
      const entry = (snapshot.audit ?? []).find(
        (each) => each.environment === environment && each.status === 'live' && (system ? each.systemId === system.id || each.tasks.some((task) => tasks.some((mine) => mine.id === task.id)) : each.tasks.some((task) => tasks.some((mine) => mine.id === task.id))),
      );
      const fromTasks = live[0]?.at;
      const lastLanding = entry && (!fromTasks || entry.at >= fromTasks) ? { at: entry.at, entry } : fromTasks ? { at: fromTasks } : undefined;
      return { environment, branches, live, moving, waiting, ...(lastLanding ? { lastLanding } : {}) };
    });
    if (system || columns.some((column) => column.live.length + column.moving.length > 0)) boards.push({ ...(system ? { system } : {}), columns });
  }
  return boards;
}
