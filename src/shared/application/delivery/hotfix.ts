import { mayActAlone } from '../../domain/control/consent';
import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { Release, ReleaseBranch, Task, TaskRepository } from '../../domain/model';
import { hotfixBranchName, hotfixBranchOf, hotfixRepositories } from '../../domain/delivery/hotfix';
import { productionBranch } from '../../domain/delivery/team';
import { incidentDraft } from '../../domain/delivery/incident';
import { openedWar } from '../../domain/delivery/war-room';
import { freezeReason } from '../../domain/delivery/freeze';
import { freezeRule } from '../../presentation/format/freeze';
import { variableValue } from '../../domain/connections/variables';
import { changeTask } from '../../domain/connections/connected-state';
import * as change from '../../domain/tasks/transitions';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { redactSecrets } from '../../kernel/redact';
import { t } from '../../presentation/textos';
import { NotAvailableError } from '../ports';
import type { Services } from '../ports';

/**
 * O hotfix guiado (`domain/delivery/hotfix`): a branch sai de produção, a
 * correção vai nela, "Subir agora" abre o pull request para produção fora da
 * data (a exceção fica registrada, como no congelamento) e, quando a Subida
 * fica no ar, o pull request de volta para a dev sai sozinho.
 *
 * Depois de aberta, a Subida do hotfix é uma Subida como as outras: o mesmo
 * acompanhamento (pull request, pipeline de produção, saúde, reversão).
 */

export interface HotfixHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** Cria o card da tarefa no board do sistema. */
  createCard(taskId: string): Promise<void>;
}

export type HotfixActions = Pick<MaestroApi, 'startHotfix' | 'shipHotfix' | 'bringBackHotfix'> & {
  /** O "Levar para a dev" dos hotfixes que acabaram de entrar no ar. */
  tick(): Promise<void>;
};

export function hotfixActions(host: HotfixHost): HotfixActions {
  const { read, write, services } = host;
  const orgOf = (): string | undefined => variableValue(read().variables, 'AZURE_DEVOPS_ORG');
  const account = (): string => read().connections.find((connection) => connection.id === 'azure')?.account ?? '';
  let ticking: Promise<void> | null = null;

  /** A tarefa de bug do incidente: a que já existe, ou uma nova (com o card, quando dá). */
  async function taskOfIncident(incidentId: string): Promise<string> {
    const incident = (read().incidents ?? []).find((each) => each.id === incidentId);
    if (!incident) throw new Error(`Unknown incident "${incidentId}".`);
    if (incident.taskId && read().tasks.some((task) => task.id === incident.taskId)) return incident.taskId;
    const context = host.context();
    const draft = incidentDraft(incident);
    const fromDatadog = incident.source === 'datadog';
    const item = change.addInboxItem(read(), { text: draft.summary, from: fromDatadog ? 'Datadog' : 'CloudWatch', source: 'other', ...(draft.systemId ? { systemId: draft.systemId } : {}) }, context);
    const made = change.convertInboxItem(item.snapshot, item.result.id, draft, context);
    const taskId = made.result.id;
    const said = fromDatadog ? t.incidents.history.createdDatadog(incident.alarm) : t.incidents.history.created(incident.alarm);
    write(changeTask(made.snapshot, taskId, (task) => ({ ...task, history: [{ at: context.now, text: said }, ...task.history] })));
    const snapshot = read();
    write({ ...snapshot, incidents: (snapshot.incidents ?? []).map((each) => (each.id === incidentId ? { ...each, taskId, status: 'started' as const, problem: undefined } : each)) });
    if (read().features.cardsCreate && incident.systemId) await host.createCard(taskId).catch(() => undefined);
    return taskId;
  }

  /** O "Levar para a dev" de uma Subida de hotfix: um pull request por repositório, da branch do hotfix para a dev. */
  async function bringBack(release: Release, retry: boolean): Promise<void> {
    const azure = services.azure;
    const org = orgOf();
    if (!release.hotfix || !azure?.createPullRequest || !org) return;
    const task = read().tasks.find((each) => release.taskIds.includes(each.id));
    const entries = release.hotfix.bringBack ?? [];
    const next: NonNullable<NonNullable<Release['hotfix']>['bringBack']> = [];
    for (const branch of release.branches) {
      const known = entries.find((each) => each.repository === branch.repository);
      if (known?.pullRequest || (known && !known.problem) || (known?.problem && !retry)) {
        next.push(known);
        continue;
      }
      const repository = read().repositories.find((each) => each.name === branch.repository);
      const target = repository?.environmentBranches.dev || repository?.baseBranch;
      if (!repository || !target) {
        next.push({ repository: branch.repository, branch: branch.branch, target: target ?? '', problem: t.hotfix.history.backFailed(branch.repository) });
        continue;
      }
      try {
        const pullRequest = await azure.createPullRequest(org, repository.azureProject, repository.name, {
          source: branch.branch,
          target,
          title: t.hotfix.backTitle(task?.title ?? release.name),
          description: t.hotfix.backDescription(release.name),
          ...(task?.cardId !== undefined ? { workItemIds: [task.cardId] } : {}),
        });
        next.push({ repository: branch.repository, branch: branch.branch, target, pullRequest });
        if (task) write(changeTask(read(), task.id, (current) => ({ ...current, history: [{ at: host.context().now, text: t.hotfix.history.back(repository.name, pullRequest.id) }, ...current.history] })));
      } catch (error) {
        next.push({ repository: branch.repository, branch: branch.branch, target, problem: redactSecrets(String((error as Error)?.message ?? error)).slice(0, 300) });
        if (task) write(changeTask(read(), task.id, (current) => ({ ...current, history: [{ at: host.context().now, text: t.hotfix.history.backFailed(repository.name) }, ...current.history] })));
      }
    }
    const snapshot = read();
    write({ ...snapshot, releases: (snapshot.releases ?? []).map((each) => (each.id === release.id && each.hotfix ? { ...each, hotfix: { ...each.hotfix, bringBack: next } } : each)) });
  }

  return {
    async startHotfix({ taskId, incidentId }) {
      const id = taskId ?? (incidentId ? await taskOfIncident(incidentId) : undefined);
      if (!id) throw new Error('A hotfix needs a task or an incident.');
      const snapshot = read();
      const task = snapshot.tasks.find((each) => each.id === id);
      if (!task) throw new Error(`Unknown task "${id}".`);
      if (task.hotfix) return { taskId: id };
      const { ready, noProd } = hotfixRepositories(snapshot, task);
      if (ready.length === 0) throw new Error(noProd.length > 0 ? t.hotfix.noProd(noProd.map((each) => each.name).join(', ')) : t.hotfix.noRepositories);
      const start = services.repos?.startBranch?.bind(services.repos);
      if (!start) throw new NotAvailableError('startHotfix');
      const branch = hotfixBranchName(task);
      for (const repository of ready) {
        if (!repository.localPath) throw new Error(t.releaseWork.notCloned(repository.name));
        await start({ path: repository.localPath, branch, base: productionBranch(repository) });
      }
      const context = host.context();
      const names = ready.map((each) => `${each.name} (${productionBranch(each)})`).join(', ');
      write(
        changeTask(read(), id, (current): Task => {
          const kept = current.repositories.filter((entry) => !ready.some((repository) => repository.id === entry.repositoryId));
          const fresh: TaskRepository[] = ready.map((repository) => {
            const old = current.repositories.find((entry) => entry.repositoryId === repository.id);
            return { repositoryId: repository.id, branch, unsentChanges: old?.branch === branch ? old.unsentChanges : 0, changedFiles: old?.branch === branch ? old.changedFiles : 0 };
          });
          return {
            ...current,
            priority: 1,
            stage: current.stage === 'todo' ? 'doing' : current.stage,
            repositories: [...fresh, ...kept],
            hotfix: { startedAt: context.now, ...(incidentId ? { incidentId } : {}), bases: ready.map((repository) => ({ repositoryId: repository.id, base: productionBranch(repository) })) },
            history: [{ at: context.now, text: t.hotfix.history.started(names) }, ...current.history],
          };
        }),
      );
      if (incidentId) {
        const latest = read();
        write({
          ...latest,
          incidents: (latest.incidents ?? []).map((each) => {
            if (each.id !== incidentId) return each;
            const opened = openedWar(each, context.now, account() || undefined);
            return { ...opened, war: { ...opened.war!, hotfixTaskId: id } };
          }),
        });
      }
      return { taskId: id };
    },

    async shipHotfix({ taskId, reason }) {
      const why = redactSecrets(reason.trim()).slice(0, 500);
      if (!why) throw new Error(t.hotfix.needReason);
      const azure = services.azure;
      const org = orgOf();
      if (!azure?.createPullRequest || !org) throw new NotAvailableError('createPullRequest');
      const snapshot = read();
      const task = snapshot.tasks.find((each) => each.id === taskId);
      if (!task?.hotfix) throw new Error(`Task "${taskId}" is not a hotfix.`);
      if (task.hotfix.releaseId && (snapshot.releases ?? []).some((release) => release.id === task.hotfix!.releaseId && !['failed', 'canceled', 'pipeline-failed'].includes(release.status))) return;
      const context = host.context();
      const push = services.repos?.pushBranch?.bind(services.repos);
      const branches: ReleaseBranch[] = [];
      for (const base of task.hotfix.bases) {
        const repository = snapshot.repositories.find((each) => each.id === base.repositoryId);
        if (!repository) continue;
        const branch = hotfixBranchOf(task, repository);
        if (push && repository.localPath) await push({ path: repository.localPath, branch });
        branches.push({ repository: repository.name, branch, base: base.base, picked: [{ taskId, commits: [] }], leftOut: [] });
      }
      if (branches.length === 0) throw new Error(t.hotfix.noRepositories);
      const by = account();
      const frozenBy = freezeReason(context.now, snapshot.settings.releaseFreeze);
      const incident = task.hotfix.incidentId ? (snapshot.incidents ?? []).find((each) => each.id === task.hotfix!.incidentId) : undefined;
      for (const branch of branches) {
        const repository = snapshot.repositories.find((each) => each.name === branch.repository)!;
        branch.pullRequest = await azure.createPullRequest(org, repository.azureProject, repository.name, {
          source: branch.branch,
          target: branch.base,
          title: t.hotfix.prTitle(task.title),
          description: t.hotfix.prDescription(task.title, why, incident?.alarm),
          ...(task.cardId !== undefined ? { workItemIds: [task.cardId] } : {}),
          autoComplete: true,
        });
      }
      const taken = new Set((read().releases ?? []).map((release) => release.name));
      let name = branches[0]!.branch;
      for (let n = 2; taken.has(name); n += 1) name = `${branches[0]!.branch}-${n}`;
      const release: Release = {
        id: `rel-hf-${new Date(context.now).getTime().toString(36)}-${(read().releases ?? []).length + 1}`,
        name,
        createdAt: context.now,
        status: 'pr-open',
        taskIds: [taskId],
        branches,
        freezeOverride: { reason: why, by, at: context.now, rule: frozenBy ? freezeRule(frozenBy) : t.hotfix.freezeRule },
        hotfix: { reason: why, by, at: context.now, ...(incident ? { incidentId: incident.id } : {}) },
        updatedAt: context.now,
      };
      const pullRequests = branches.map((branch) => ({ repository: branch.repository, ...branch.pullRequest! }));
      const latest = read();
      write(
        changeTask({ ...latest, releases: [release, ...(latest.releases ?? [])] }, taskId, (current) => ({
          ...current,
          hotfix: { ...current.hotfix!, releaseId: release.id, problem: undefined },
          promotions: { ...current.promotions, prod: { ...current.promotions.prod, status: 'pr-open', pullRequests, problem: undefined, scheduledFor: undefined, updatedAt: context.now } },
          history: [{ at: context.now, text: t.hotfix.history.shipped(release.name, why) }, ...current.history],
        })),
      );
    },

    async bringBackHotfix(releaseId) {
      const release = (read().releases ?? []).find((each) => each.id === releaseId);
      if (!release?.hotfix) throw new Error(`Release "${releaseId}" is not a hotfix.`);
      if (release.status !== 'live') throw new Error('Only a hotfix in production can go back to dev.');
      await bringBack(release, true);
    },

    async tick() {
      if (ticking) return ticking;
      ticking = (async () => {
        // Sozinho, só com a volta do hotfix liberada; senão, espera o ok em "Para aprovar" (`domain/control/proposals`).
        if (!mayActAlone(read().settings, 'hotfixBack')) return;
        for (const release of read().releases ?? []) {
          if (release.hotfix && release.status === 'live' && !release.hotfix.bringBack) await bringBack(release, false).catch(() => undefined);
        }
      })().finally(() => {
        ticking = null;
      });
      return ticking;
    },
  };
}
