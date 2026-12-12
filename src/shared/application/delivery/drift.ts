import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { DriftBringBack, RepositoryDrift } from '../../domain/delivery/drift';
import { bringBackBranch, driftBranches, driftCandidates } from '../../domain/delivery/drift';
import { variableValue } from '../../domain/connections/variables';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { recordDone } from '../../domain/control/done';
import { t } from '../../presentation/textos';
import { NotAvailableError } from '../ports';
import type { Services } from '../ports';

/**
 * A divergência entre os ambientes, conferida de tempos em tempos em cada
 * repositório clonado: o que está em homologação ou em produção e falta
 * antes. "Levar para a dev" abre um pull request com o cherry-pick do commit
 * para a branch de desenvolvimento; nada entra sem alguém juntar.
 */

export interface DriftHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  everyMs?: number;
}

export type DriftActions = Pick<MaestroApi, 'checkDrift' | 'bringBackDrift'> & {
  /** Confere, se já deu o tempo (ou sempre, com `force`). */
  tick(force?: boolean): Promise<void>;
};

const EVERY_MS = 30 * 60_000;

export function driftActions(host: DriftHost): DriftActions {
  const { read, write, services } = host;
  let checkedAt = 0;
  let checking: Promise<void> | null = null;

  function setDrift(repositoryId: string, change: (known: RepositoryDrift | undefined) => RepositoryDrift | undefined): void {
    const snapshot = read();
    const list = snapshot.drift ?? [];
    const known = list.find((each) => each.repositoryId === repositoryId);
    const next = change(known);
    const rest = list.filter((each) => each.repositoryId !== repositoryId);
    write({ ...snapshot, drift: next ? [...rest, next] : rest });
  }

  async function checkAll(): Promise<void> {
    const look = services.repos?.environmentDrift?.bind(services.repos);
    if (!look) return;
    const candidates = driftCandidates(read());
    const ids = new Set(candidates.map((repository) => repository.id));
    // Um repositório que saiu (ou perdeu as branches) leva junto o que se sabia dele.
    const stale = (read().drift ?? []).filter((each) => !ids.has(each.repositoryId));
    if (stale.length > 0) write({ ...read(), drift: (read().drift ?? []).filter((each) => ids.has(each.repositoryId)) });
    for (const repository of candidates) {
      const branches = driftBranches(repository);
      try {
        const commits = await look({ path: repository.localPath, branches });
        const shas = new Set(commits.map((commit) => commit.sha));
        setDrift(repository.id, (known) => {
          // O que já voltou (o commit não está mais fora do lugar) sai da lista de pull requests.
          const kept = Object.entries(known?.bringBack ?? {}).filter(([sha]) => shas.has(sha));
          return {
            repositoryId: repository.id,
            checkedAt: host.context().now,
            branches,
            commits,
            ...(kept.length > 0 ? { bringBack: Object.fromEntries(kept) } : {}),
          };
        });
      } catch (error) {
        // Sem rede ou sem uma das branches no servidor: fica o que se sabia, com o motivo.
        const problem = error instanceof Error ? error.message : String(error);
        setDrift(repository.id, (known) => ({ repositoryId: repository.id, checkedAt: host.context().now, branches, commits: known?.commits ?? [], ...(known?.bringBack ? { bringBack: known.bringBack } : {}), problem }));
      }
    }
  }

  async function tick(force = false): Promise<void> {
    if (checking) return checking;
    if (!services.repos?.environmentDrift) return;
    if (!force && Date.now() - checkedAt < (host.everyMs ?? EVERY_MS)) return;
    checkedAt = Date.now();
    checking = checkAll().finally(() => {
      checking = null;
    });
    return checking;
  }

  return {
    tick,
    async checkDrift() {
      if (!services.repos?.environmentDrift) throw new NotAvailableError('checkDrift');
      await tick(true);
    },

    async bringBackDrift({ repositoryId, sha }) {
      const prepare = services.repos?.prepareBringBack?.bind(services.repos);
      const azure = services.azure;
      const org = variableValue(read().variables, 'AZURE_DEVOPS_ORG');
      if (!prepare || !azure?.createPullRequest || !org) throw new NotAvailableError('bringBackDrift');
      const repository = read().repositories.find((candidate) => candidate.id === repositoryId);
      const drift = read().drift?.find((each) => each.repositoryId === repositoryId);
      const commit = drift?.commits.find((each) => each.sha === sha);
      if (!repository || !drift || !commit) throw new Error(`Unknown drift "${repositoryId}#${sha}".`);
      const base = drift.branches.dev;
      if (!base || !commit.missingIn.includes('dev')) throw new Error('Only a commit missing in dev can be brought back.');
      const current = drift.bringBack?.[sha];
      if (current && current.status !== 'failed') return;

      const branch = bringBackBranch(sha);
      const set = (value: DriftBringBack): void =>
        setDrift(repositoryId, (known) => (known ? { ...known, bringBack: { ...known.bringBack, [sha]: value } } : known));
      const at = host.context().now;
      set({ status: 'preparing', branch, at });
      try {
        const from = commit.foundIn[0] ?? 'prod';
        await prepare({ path: repository.localPath, base, commit: sha, branch, message: t.drift.commit(commit.subject, t.environment[from]) });
        const pullRequest = await azure.createPullRequest(org, repository.azureProject, repository.name, {
          source: branch,
          target: base,
          title: t.drift.prTitle(commit.subject),
          description: t.drift.description({ sha, subject: commit.subject, author: commit.author, from: t.environment[from], missing: commit.missingIn.map((each) => t.environment[each]) }),
        });
        set({ status: 'pr-open', branch, at, pullRequest });
        write(
          recordDone(
            read(),
            {
              kind: 'drift-pr',
              text: t.done.did.driftPr(pullRequest.id, repository.name, commit.subject),
              url: pullRequest.url,
              undo: { kind: 'abandon-pr', project: repository.azureProject, repository: repository.name, pullRequestId: pullRequest.id },
            },
            host.context(),
          ),
        );
      } catch (error) {
        set({ status: 'failed', branch, at, problem: error instanceof Error ? error.message : String(error) });
      }
    },
  };
}
