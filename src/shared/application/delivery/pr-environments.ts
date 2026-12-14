import { mayActAlone } from '../../domain/control/consent';
import type { MaestroApi, Snapshot } from '../../contracts/api';
import { variableValue } from '../../domain/connections/variables';
import {
  PR_ENV_KEEP,
  canStart,
  envKey,
  envName,
  envUrl,
  isLive,
  monthSpent,
  prEnvCandidates,
  stopReasonOf,
} from '../../domain/delivery/pr-environments';
import type { PrEnvStop, PrEnvironment, PrEnvSettings } from '../../domain/delivery/pr-environments';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { redactSecrets } from '../../kernel/redact';
import { t } from '../../presentation/textos';
import { ConnectError, NotAvailableError } from '../ports';
import type { Services } from '../ports';

/**
 * Ambiente de teste por PR. O Maestro não cria nada na nuvem: ele roda a
 * pipeline do time com `action=create` (ou `destroy`), mede quanto tempo o
 * ambiente fica ligado e desliga sozinho o que não está em uso, passou do
 * tempo, teve o PR fechado, chegou no fim do dia ou estourou o teto do mês.
 */

export interface PrEnvironmentsHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
}

export type PrEnvironmentsActions = Pick<MaestroApi, 'startPrEnvironment' | 'stopPrEnvironment' | 'keepPrEnvironment'> & {
  /** Uma conferida: o que a pipeline terminou e o que deve desligar sozinho. */
  tick(): Promise<void>;
};

function saidOf(error: unknown): string {
  if (error instanceof ConnectError) return error.detail?.replace(/^\d{3}\s*/, '') || t.prEnv.offline;
  return redactSecrets(error instanceof Error ? error.message : String(error));
}

export function prEnvironmentsActions(host: PrEnvironmentsHost): PrEnvironmentsActions {
  const { read, write, services } = host;
  const now = (): string => host.context().now;
  const orgOf = (): string | undefined => variableValue(read().variables, 'AZURE_DEVOPS_ORG');
  const settingsOf = (): PrEnvSettings | undefined => read().settings.prEnvironments;
  const envs = (): PrEnvironment[] => read().prEnvironments ?? [];

  function save(list: PrEnvironment[]): void {
    // Os ligados ficam sempre; dos desligados, os mais novos (para o custo do mês e o histórico).
    const live = list.filter(isLive);
    const rest = list.filter((env) => !isLive(env)).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    write({ ...read(), prEnvironments: [...live, ...rest].slice(0, Math.max(PR_ENV_KEEP, live.length)) });
  }

  function change(id: string, edit: (env: PrEnvironment) => PrEnvironment): void {
    save(envs().map((env) => (env.id === id ? edit(env) : env)));
  }

  function pipelineFor(repositoryId: string): { org: string; project: string; azureId: number } {
    const org = orgOf();
    const repo = settingsOf()?.repos.find((each) => each.repositoryId === repositoryId);
    const pipeline = read().pipelines.find((each) => each.id === repo?.pipelineId);
    if (!org || !services.azure?.runPipelineWith || !pipeline || pipeline.azureId === undefined) throw new NotAvailableError('runPipelineWith');
    return { org, project: pipeline.azureProject, azureId: pipeline.azureId };
  }

  async function stop(id: string, reason: PrEnvStop): Promise<void> {
    const env = envs().find((each) => each.id === id);
    if (!env || (!isLive(env) && env.status !== 'failed')) return;
    if (env.status === 'stopping' && !env.stopFailed) return;
    // Ainda criando e sem execução: não há o que desligar na nuvem.
    if (env.runId === undefined) {
      change(id, (current) => ({ ...current, status: 'down', stoppedAt: now(), stopReason: reason, stopFailed: undefined }));
      return;
    }
    try {
      const where = pipelineFor(env.repositoryId);
      const run = await services.azure!.runPipelineWith!(where.org, where.project, where.azureId, {
        branch: env.branch,
        parameters: { action: 'destroy', name: env.name, branch: env.branch },
      });
      change(id, (current) => ({ ...current, status: 'stopping', stopRunId: run.id, stopReason: reason, problem: undefined, stopFailed: undefined }));
    } catch (error) {
      // O custo segue contando: melhor dizer que pode estar ligado do que esconder.
      change(id, (current) => ({ ...current, status: 'failed', stopReason: reason, stopFailed: true, problem: t.prEnv.stopFailed(saidOf(error)) }));
    }
  }

  return {
    async startPrEnvironment(key) {
      const settings = settingsOf();
      const snapshot = read();
      const candidate = prEnvCandidates({ settings, repositories: snapshot.repositories, tasks: snapshot.tasks, reviewRequests: snapshot.reviewRequests }).find(
        (each) => each.key === key,
      );
      if (!settings || !candidate) return { ok: false, reason: 'not-configured' };
      const check = canStart(envs(), settings, candidate, now());
      if (!check.ok) return { ok: false, reason: check.reason };
      const repo = settings.repos.find((each) => each.repositoryId === candidate.repositoryId)!;
      const name = envName(candidate.branch, candidate.pullRequestId);
      const at = now();
      const id = `pre-${Date.parse(at).toString(36)}-${name}`;
      const env: PrEnvironment = {
        id,
        repositoryId: candidate.repositoryId,
        branch: candidate.branch,
        name,
        title: candidate.title,
        status: 'creating',
        startedAt: at,
        usedAt: at,
        hourlyCost: repo.hourlyCost,
        ...(candidate.taskId ? { taskId: candidate.taskId } : {}),
        ...(candidate.pullRequestId !== undefined ? { pullRequestId: candidate.pullRequestId } : {}),
      };
      try {
        const where = pipelineFor(candidate.repositoryId);
        const run = await services.azure!.runPipelineWith!(where.org, where.project, where.azureId, {
          branch: candidate.branch,
          parameters: { action: 'create', name, branch: candidate.branch },
        });
        save([{ ...env, runId: run.id, runUrl: run.url }, ...envs()]);
        return { ok: true };
      } catch (error) {
        if (error instanceof NotAvailableError) return { ok: false, reason: 'not-configured' };
        return { ok: false, reason: 'refused', said: saidOf(error) };
      }
    },

    async stopPrEnvironment(id) {
      await stop(id, 'manual');
    },

    async keepPrEnvironment(id) {
      change(id, (env) => (env.status === 'up' || env.status === 'creating' ? { ...env, usedAt: now() } : env));
    },

    async tick() {
      const settings = settingsOf();
      const list = envs();
      if (list.length === 0) return;
      const org = orgOf();
      const azure = services.azure;
      // O que a pipeline terminou: ligou, desligou ou falhou.
      if (org && azure?.pipelineRun) {
        for (const env of list) {
          const runId = env.status === 'creating' ? env.runId : env.status === 'stopping' ? env.stopRunId : undefined;
          if (runId === undefined) continue;
          const project = read().pipelines.find((each) => each.id === settings?.repos.find((repo) => repo.repositoryId === env.repositoryId)?.pipelineId)?.azureProject;
          if (!project) continue;
          const state = await azure.pipelineRun(org, project, runId).catch(() => undefined);
          if (!state || state.status === 'running') continue;
          const at = now();
          if (env.status === 'creating') {
            const pattern = settings?.repos.find((repo) => repo.repositoryId === env.repositoryId)?.urlPattern;
            const url = envUrl(pattern, env.name);
            change(env.id, (current) =>
              state.status === 'succeeded'
                ? { ...current, status: 'up', upAt: at, ...(url ? { url } : {}) }
                : // A criação falhou no meio: pode ter sobrado algo ligado, então manda desligar também.
                  { ...current, status: 'failed', problem: t.prEnv.createFailed },
            );
            if (state.status !== 'succeeded') await stop(env.id, 'manual');
          } else {
            change(env.id, (current) =>
              state.status === 'succeeded'
                ? { ...current, status: 'down', stoppedAt: at, stopFailed: undefined, problem: undefined }
                : { ...current, status: 'failed', stopFailed: true, problem: t.prEnv.stopFailed(t.prEnv.pipelineFailed) },
            );
          }
        }
      }
      // O que deve desligar: sozinho, só com isso liberado; senão, espera o ok em "Para aprovar" (`domain/control/proposals`).
      if (!settings || !mayActAlone(read().settings, 'prEnvOff')) return;
      const snapshot = read();
      const open = new Set(
        prEnvCandidates({ settings, repositories: snapshot.repositories, tasks: snapshot.tasks, reviewRequests: snapshot.reviewRequests }).map((each) => each.key),
      );
      const at = now();
      const spent = monthSpent(envs(), at);
      for (const env of envs()) {
        if (env.status !== 'up') continue;
        const reason = stopReasonOf(env, settings, at, open.has(envKey(env)), spent);
        if (reason) await stop(env.id, reason);
      }
    },
  };
}
