import type { MaestroApi, Snapshot } from '../../contracts/api';
import { modelFor } from '../../domain/ai/ai-provider';
import { healthConfig } from '../../domain/delivery/health';
import { stageForEnvironment } from '../../domain/delivery/pipeline';
import type { RiskFacts } from '../../domain/delivery/risk';
import { draftRunbook, readRunbook, readRunbookAnswer, reflow, validRunbook } from '../../domain/delivery/runbook';
import type { ReleaseRunbook, RunbookFacts } from '../../domain/delivery/runbook';
import { monthAllowance } from '../../domain/costs/budget';
import { withOutsideSpend } from '../../domain/costs/spend-log';
import { changeTask } from '../../domain/connections/connected-state';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { redactSecrets } from '../../kernel/redact';
import { t } from '../../presentation/textos';
import { aiOf } from '../ai/ai';
import type { Services } from '../ports';

/**
 * O passo a passo da Subida (`domain/delivery/runbook`): o que o Git diz que
 * sobe (o mesmo da nota de risco) vira a ordem e a hora de cada passo pelas
 * regras; com a IA ligada, o Copilot da pessoa confere a ordem, a duração e
 * diz o porquê de cada um. Nada sai do app aqui: o passo a passo vai junto
 * quando a pessoa agenda, e ela pode mudar depois, até a hora.
 */

export interface RunbookHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  assessRisk(input: { taskIds: string[]; environment: 'prod' }): Promise<RiskFacts>;
}

export type RunbookActions = Pick<MaestroApi, 'runbookFor' | 'saveRunbook' | 'markRunbookStep'>;

const RUNBOOK_TIMEOUT_MS = 60_000;

/** Os repositórios com pipeline de produção que o app sabe rodar. */
export function reposWithPipeline(snapshot: Pick<Snapshot, 'repositories' | 'pipelines'>): string[] {
  return snapshot.repositories
    .filter((repository) => snapshot.pipelines.some((pipeline) => pipeline.repositoryId === repository.id && pipeline.azureId !== undefined && stageForEnvironment(pipeline, 'prod')))
    .map((repository) => repository.name);
}

export function runbookActions(host: RunbookHost): RunbookActions {
  const { read, write, services } = host;

  function facts(snapshot: Snapshot, taskIds: readonly string[], risk: RiskFacts, premortem: boolean): RunbookFacts {
    const health = healthConfig(snapshot.variables);
    return {
      tasks: snapshot.tasks
        .filter((task) => taskIds.includes(task.id))
        .map((task) => ({
          id: task.id,
          title: task.title,
          ...(task.cardId !== undefined ? { cardId: task.cardId } : {}),
          repositories: task.repositories.filter((entry) => entry.branch).flatMap((entry) => snapshot.repositories.filter((repository) => repository.id === entry.repositoryId).map((repository) => repository.name)),
        })),
      files: risk.files,
      withPipeline: reposWithPipeline(snapshot),
      healthMinutes: health.alarmPrefixes.length > 0 || health.logGroups.length > 0 ? health.minutes : null,
      premortem,
    };
  }

  return {
    async runbookFor({ taskIds, premortem = true }) {
      const snapshot = read();
      const at = host.context().now;
      const risk = await host.assessRisk({ taskIds, environment: 'prod' }).catch((): RiskFacts => ({ files: [], bugFixes: {}, historyDays: 0, unmeasured: [] }));
      const known = facts(snapshot, taskIds, risk, premortem);
      const draft = draftRunbook(known, t.runbook.words, at);
      const ai = snapshot.features.ai ? aiOf(services, snapshot)?.service : undefined;
      if (!ai?.assist || monthAllowance(snapshot, new Date(at))?.over || draft.steps.length <= 2) return draft;
      try {
        const answer = await ai.assist(
          {
            kind: 'runbook',
            tasks: known.tasks.map((task) => ({ title: redactSecrets(task.title), repositories: task.repositories, ...(task.cardId ? { card: task.cardId } : {}) })),
            steps: draft.steps.map((step) => ({
              id: step.id,
              kind: step.kind,
              title: step.title,
              minutes: step.minutes,
              ...(step.repository ? { repository: step.repository } : {}),
              ...(step.detail ? { detail: step.detail } : {}),
            })),
            files: risk.files
              .slice()
              .sort((a, b) => b.added + b.removed - (a.added + a.removed))
              .slice(0, 40)
              .map((file) => `${file.repository}:${file.path} (${file.added + file.removed} linhas)`),
            model: modelFor(snapshot, 'writer'),
          },
          AbortSignal.timeout(RUNBOOK_TIMEOUT_MS),
        );
        if (answer.credits > 0) {
          const latest = read();
          write(withOutsideSpend({ ...latest, aiUsage: { ...latest.aiUsage, used: latest.aiUsage.used + Math.ceil(answer.credits) } }, 'assist', answer.credits, host.context().now));
        }
        const steps = readRunbookAnswer(answer.answer, draft);
        if (!steps) return draft;
        return { steps, by: 'ai', at, credits: answer.credits, ...(answer.model ? { model: answer.model } : {}) };
      } catch {
        return draft;
      }
    },

    async saveRunbook({ releaseId, runbook }) {
      const snapshot = read();
      const release = (snapshot.releases ?? []).find((each) => each.id === releaseId);
      if (!release) throw new Error(`Unknown release "${releaseId}".`);
      if (!['scheduled', 'preparing', 'armed', 'missed', 'conflict'].includes(release.status)) throw new Error(`The runbook of release "${releaseId}" cannot change now (${release.status}).`);
      const read_ = readRunbook(runbook);
      if (!read_) throw new Error('An empty runbook.');
      const steps = reflow(read_.steps);
      const problem = validRunbook(steps);
      if (problem) throw new Error(`Invalid runbook (${problem}).`);
      // Os passos que já estavam feitos continuam feitos.
      const kept = steps.map((step) => {
        const before = release.runbook?.steps.find((each) => each.id === step.id);
        return before?.done ? { ...step, done: before.done } : step;
      });
      const now = host.context().now;
      let next: Snapshot = { ...snapshot, releases: (snapshot.releases ?? []).map((each) => (each.id === releaseId ? { ...each, runbook: { ...read_, steps: kept, checkedAt: now }, updatedAt: now } : each)) };
      for (const taskId of release.taskIds) next = changeTask(next, taskId, (task) => ({ ...task, history: [{ at: now, text: t.runbook.history.saved(release.name) }, ...task.history] }));
      write(next);
    },

    async markRunbookStep({ releaseId, stepId, done }) {
      const snapshot = read();
      const release = (snapshot.releases ?? []).find((each) => each.id === releaseId);
      const step = release?.runbook?.steps.find((each) => each.id === stepId);
      if (!release?.runbook || !step) throw new Error(`Unknown runbook step "${stepId}".`);
      const now = host.context().now;
      const by = snapshot.connections.find((connection) => connection.id === 'azure')?.account ?? '';
      const steps = release.runbook.steps.map((each) => {
        if (each.id !== stepId) return each;
        if (!done) {
          const { done: _undo, ...rest } = each;
          return rest;
        }
        return { ...each, done: { at: now, by } };
      });
      let next: Snapshot = { ...snapshot, releases: (snapshot.releases ?? []).map((each) => (each.id === releaseId ? { ...each, runbook: { ...release.runbook!, steps }, updatedAt: now } : each)) };
      if (done) for (const taskId of release.taskIds) next = changeTask(next, taskId, (task) => ({ ...task, history: [{ at: now, text: t.runbook.history.done(step.title, release.name) }, ...task.history] }));
      write(next);
    },
  };
}

export type { ReleaseRunbook };
