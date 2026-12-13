import type { MaestroApi, Snapshot } from '../../contracts/api';
import { testCommandOf } from '../../domain/quality/test-command';
import type { DependencyReport, DependencyUpdate, RepositoryDef } from '../../domain/model';
import { defaultBumps, sortDependencies, updateBranchName, wantsCheck } from '../../domain/delivery/dependencies';
import { variableValue } from '../../domain/connections/variables';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import { NotAvailableError } from '../ports';
import type { Services } from '../ports';

/**
 * As bibliotecas velhas ou com falha conhecida, por sistema, e o agente que
 * as atualiza.
 *
 * Uma vez por dia (ou com "Conferir agora"), cada repositório dos sistemas
 * que está neste computador é lido: as bibliotecas, a versão mais nova de
 * cada uma e as falhas conhecidas. "Atualizar com o agente" faz uma branch à
 * parte, aplica uma atualização por vez, roda os testes e só guarda as que
 * passam; no fim, abre o pull request no Azure DevOps para a pessoa revisar.
 */

export interface DependenciesHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
}

export type DependencyActions = Pick<MaestroApi, 'checkDependencies' | 'updateDependencies'> & {
  /** Confere sozinho o repositório que está há mais tempo sem conferir, um por vez. */
  tick(): Promise<void>;
  dispose(): void;
};

/** Os repositórios que algum sistema usa, na ordem dos sistemas. */
export function repositoriesInUse(snapshot: Pick<Snapshot, 'systems' | 'repositories'>): RepositoryDef[] {
  const ids = [...new Set(snapshot.systems.flatMap((system) => system.repositoryIds))];
  return ids.flatMap((id) => snapshot.repositories.filter((repository) => repository.id === id));
}

export function dependencyActions(host: DependenciesHost): DependencyActions {
  const { read, write, services } = host;
  const checking = new Map<string, Promise<void>>();
  const updating = new Set<string>();
  let disposed = false;

  const reportOf = (repositoryId: string): DependencyReport | undefined => (read().dependencies ?? []).find((each) => each.repositoryId === repositoryId);

  function put(repositoryId: string, change: (report: DependencyReport | undefined) => DependencyReport): void {
    const snapshot = read();
    const list = snapshot.dependencies ?? [];
    const next = change(list.find((each) => each.repositoryId === repositoryId));
    write({ ...snapshot, dependencies: [...list.filter((each) => each.repositoryId !== repositoryId), next] });
  }

  function setUpdate(repositoryId: string, runId: string, change: (update: DependencyUpdate) => DependencyUpdate): void {
    put(repositoryId, (report) => (report?.update?.runId === runId ? { ...report, update: change(report.update) } : report!));
  }

  async function check(repository: RepositoryDef): Promise<void> {
    const service = services.dependencies;
    if (!service) throw new NotAvailableError('checkDependencies');
    const now = host.context().now;
    if (!repository.localPath) {
      put(repository.id, (report) => ({ ...(report ?? { items: [] }), repositoryId: repository.id, repository: repository.name, status: 'not-cloned', checkedAt: now }));
      return;
    }
    put(repository.id, (report) => ({ ...(report ?? { items: [] }), repositoryId: repository.id, repository: repository.name, status: 'checking' }));
    try {
      const found = await service.check({ path: repository.localPath });
      if (disposed) return;
      put(repository.id, (report) => ({
        ...(report?.update ? { update: report.update } : {}),
        repositoryId: repository.id,
        repository: repository.name,
        status: 'done',
        checkedAt: host.context().now,
        items: sortDependencies(found.items),
        manifests: found.manifests,
      }));
    } catch (error) {
      put(repository.id, (report) => ({ ...(report ?? { items: [] }), repositoryId: repository.id, repository: repository.name, status: 'failed', checkedAt: host.context().now, problem: said(error) }));
    }
  }

  function checkOne(repository: RepositoryDef): Promise<void> {
    let running = checking.get(repository.id);
    if (!running) {
      running = check(repository).finally(() => checking.delete(repository.id));
      checking.set(repository.id, running);
    }
    return running;
  }

  return {
    async tick() {
      if (!services.dependencies) return;
      const now = new Date(host.context().now);
      const due = repositoriesInUse(read())
        .filter((repository) => repository.localPath && wantsCheck(reportOf(repository.id), now))
        .sort((a, b) => (reportOf(a.id)?.checkedAt ?? '').localeCompare(reportOf(b.id)?.checkedAt ?? ''));
      if (due[0]) await checkOne(due[0]).catch(() => undefined);
    },

    async checkDependencies(repositoryId) {
      const all = repositoriesInUse(read());
      const wanted = repositoryId ? all.filter((repository) => repository.id === repositoryId) : all;
      await Promise.all(wanted.map(checkOne));
    },

    async updateDependencies(repositoryId, names) {
      const update = services.repos?.updateDependencies?.bind(services.repos);
      if (!update) throw new NotAvailableError('updateDependencies');
      const snapshot = read();
      const repository = snapshot.repositories.find((each) => each.id === repositoryId);
      const report = reportOf(repositoryId);
      if (!repository?.localPath || !report) throw new NotAvailableError('updateDependencies');
      if (updating.has(repositoryId)) return;
      const bumps = defaultBumps(report, names);
      if (bumps.length === 0) return;
      updating.add(repositoryId);
      const context = host.context();
      const runId = context.newId('dep');
      const branch = updateBranchName(new Date(context.now));
      const base = repository.environmentBranches.dev || repository.baseBranch;
      put(repositoryId, (current) => ({ ...current!, update: { runId, status: 'running', startedAt: context.now, branch, progress: t.dependencies.progress.preparing, applied: [], leftOut: [] } }));
      const progress = (text: string): void => setUpdate(repositoryId, runId, (current) => (current.status === 'running' ? { ...current, progress: text } : current));
      try {
        const command = testCommandOf(read(), repository);
        const result = await update({ path: repository.localPath, base, branch, bumps, ...(command ? { testCommand: command } : {}), progress });
        const applied = result.applied.map((each) => ({ name: each.name, from: each.from, to: each.to }));
        const leftOut = result.leftOut.map((each) => ({ name: each.name, from: each.from, to: each.to, why: each.why }));
        const told = { applied, leftOut, ...(result.testCommand ? { testCommand: result.testCommand } : {}) };
        if (result.problem) {
          setUpdate(repositoryId, runId, (current) => ({ ...current, ...told, status: 'failed', progress: undefined, finishedAt: host.context().now, problem: t.dependencies.problem[result.problem!] ?? result.problem }));
          return;
        }
        let pullRequest: DependencyUpdate['pullRequest'];
        const org = variableValue(read().variables, 'AZURE_DEVOPS_ORG');
        const createPullRequest = services.azure?.createPullRequest?.bind(services.azure);
        if (result.pushed && org && createPullRequest) {
          progress(t.dependencies.progress.sending);
          const words = t.dependencies.pr;
          const vulnerable = new Set(report.items.filter((item) => item.vulnerabilities.length > 0).map((item) => item.name));
          const description = [
            words.intro,
            '',
            words.applied,
            ...applied.map((each) => words.line(each.name, each.from, each.to, vulnerable.has(each.name) ? t.dependencies.severity.unknown.toLowerCase() : undefined)),
            ...(leftOut.length > 0 ? ['', words.leftOut, ...leftOut.map((each) => words.line(each.name, each.from, each.to))] : []),
            ...(result.testCommand ? ['', words.tested(result.testCommand)] : []),
            '',
            words.footer,
          ].join('\n');
          const created = await createPullRequest(org, repository.azureProject, repository.name, { source: branch, target: base, title: words.title(applied.length), description });
          pullRequest = { id: created.id, url: created.url };
        }
        setUpdate(repositoryId, runId, (current) => ({ ...current, ...told, status: 'done', progress: undefined, finishedAt: host.context().now, ...(pullRequest ? { pullRequest } : {}) }));
      } catch (error) {
        setUpdate(repositoryId, runId, (current) => ({ ...current, status: 'failed', progress: undefined, finishedAt: host.context().now, problem: said(error) }));
      } finally {
        updating.delete(repositoryId);
      }
    },

    dispose() {
      disposed = true;
    },
  };
}

function said(error: unknown): string {
  return String((error as Error)?.message ?? error).slice(0, 300);
}
