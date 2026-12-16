import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { RepositoryDef } from '../../domain/model';
import { TEAM_DAYS, assembleBranches, productionBranch, referencedCards } from '../../domain/delivery/team';
import type { TeamActivity, TeamBranch, TeamBuild, TeamPullRequest } from '../../domain/delivery/team';
import { noticeProjects } from '../../domain/delivery/homolog-notice';
import type { HomologNotice } from '../../domain/delivery/homolog-notice';
import { variableValue } from '../../domain/connections/variables';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import { NotAvailableError } from '../ports';
import type { Services } from '../ports';

/**
 * O time: o que cada pessoa está fazendo (as branches, lidas do Azure DevOps)
 * e os avisos de homologação (cards no Azure DevOps). Lidos de tempos em
 * tempos, a cada conferida do app; um commit novo, um pull request ou uma
 * pipeline aparecem na próxima. Os arquivos de uma branch só são lidos de
 * novo quando o commit dela muda.
 */

export interface TeamHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** De quanto em quanto tempo ler o time. */
  everyMs?: number;
}

export type TeamActions = Pick<MaestroApi, 'refreshTeam' | 'createHomologNotice' | 'endHomologNotice'> & {
  /** Lê, se já deu o tempo (ou sempre, com `force`). */
  tick(force?: boolean): Promise<void>;
};

const EVERY_MS = 3 * 60_000;

export function teamActions(host: TeamHost): TeamActions {
  const { read, write, services } = host;
  let readAt = 0;
  let reading: Promise<void> | null = null;

  const orgOf = (): string | undefined => variableValue(read().variables, 'AZURE_DEVOPS_ORG');
  const said = (error: unknown): string => (error instanceof Error ? error.message : String(error)).slice(0, 200);

  /** Os repositórios dos sistemas da pessoa. */
  function watched(snapshot: Snapshot): RepositoryDef[] {
    const ids = new Set(snapshot.systems.flatMap((system) => system.repositoryIds));
    return snapshot.repositories.filter((repository) => ids.has(repository.id) && repository.azureProject);
  }

  async function readTeam(org: string): Promise<void> {
    const azure = services.azure;
    if (!azure?.teamBranches) return;
    const snapshot = read();
    const now = new Date(host.context().now);
    const since = new Date(now.getTime() - TEAM_DAYS * 86_400_000).toISOString();
    const repositories = watched(snapshot);
    const projects = [...new Set(repositories.map((repository) => repository.azureProject))];
    const pullRequests = new Map<string, TeamPullRequest[]>();
    const builds = new Map<string, TeamBuild[]>();
    for (const project of projects) {
      pullRequests.set(project, (await azure.teamPullRequests?.(org, project, since).catch(() => [])) ?? []);
      builds.set(project, (await azure.teamBuilds?.(org, project, since).catch(() => [])) ?? []);
    }
    // As pipelines de cada sistema podem morar noutro projeto.
    for (const system of snapshot.systems) {
      const project = system.pipelines.azureProject;
      if (!project || builds.has(project)) continue;
      builds.set(project, (await azure.teamBuilds?.(org, project, since).catch(() => [])) ?? []);
    }
    const allBuilds = [...builds.values()].flat();
    const before = snapshot.team?.branches ?? [];
    const branches: TeamBranch[] = [];
    const problems: TeamActivity['problems'] = [];
    for (const repository of repositories) {
      const known = Object.fromEntries(
        before
          .filter((branch) => branch.repositoryId === repository.id)
          .map((branch) => [branch.branch, { commit: branch.commit, files: branch.files, ...(branch.filesCut ? { filesCut: true } : {}) }]),
      );
      try {
        const found = await azure.teamBranches(org, repository.azureProject, repository.name, { base: productionBranch(repository), since, known });
        branches.push(...assembleBranches(repository, found, pullRequests.get(repository.azureProject) ?? [], allBuilds));
      } catch (error) {
        // Sem a branch de produção, sem permissão: fica o que se sabia desse repositório.
        problems.push({ repository: repository.name, problem: said(error) });
        branches.push(...before.filter((branch) => branch.repositoryId === repository.id));
      }
    }
    branches.sort((a, b) => b.lastCommitAt.localeCompare(a.lastCommitAt));
    // Os cards em que cada um está (e os que as branches citam): é o que vira o resumo por pessoa.
    // Sem resposta do Azure, ficam os que se sabia.
    let cards = snapshot.team?.cards;
    if (azure.teamWorkCards && snapshot.features.cards) {
      const cardProjects = [...new Set([...projects, ...(snapshot.settings.cardsProject ? [snapshot.settings.cardsProject] : [])])];
      cards = await azure.teamWorkCards(org, cardProjects, { since, ids: referencedCards(branches) }).catch(() => cards);
    }
    write({ ...read(), team: { checkedAt: host.context().now, days: TEAM_DAYS, branches, problems, ...(cards ? { cards } : {}) } });
  }

  async function readNotices(org: string): Promise<void> {
    const azure = services.azure;
    if (!azure?.homologNotices) return;
    const found: HomologNotice[] = [];
    const failed: string[] = [];
    for (const { project } of noticeProjects(read().systems)) {
      try {
        found.push(...(await azure.homologNotices(org, project)));
      } catch {
        failed.push(project);
      }
    }
    // Um projeto que não respondeu fica com os avisos que se sabia dele: um aviso não some por uma falha de rede.
    const kept = (read().homologNotices ?? []).filter((notice) => failed.includes(notice.project));
    write({ ...read(), homologNotices: [...found, ...kept].sort((a, b) => a.start.localeCompare(b.start)) });
  }

  async function readAll(): Promise<void> {
    const org = orgOf();
    if (!org || !services.azure) return;
    await readNotices(org).catch(() => undefined);
    await readTeam(org).catch(() => undefined);
  }

  async function tick(force = false): Promise<void> {
    if (reading) return reading;
    if (!services.azure?.teamBranches && !services.azure?.homologNotices) return;
    if (!force && Date.now() - readAt < (host.everyMs ?? EVERY_MS)) return;
    readAt = Date.now();
    reading = readAll().finally(() => {
      reading = null;
    });
    return reading;
  }

  return {
    tick,

    async refreshTeam() {
      if (!services.azure?.teamBranches || !orgOf()) throw new NotAvailableError('refreshTeam');
      await tick(true);
    },

    async createHomologNotice({ project, start, end, reason }) {
      const azure = services.azure;
      const org = orgOf();
      if (!azure?.createHomologNotice || !org) throw new NotAvailableError('createHomologNotice');
      if (!(new Date(end).getTime() > new Date(start).getTime())) throw new Error(t.team.notice.badWindow);
      const notice = await azure.createHomologNotice(org, project, { start, end, reason: reason.trim() });
      const rest = (read().homologNotices ?? []).filter((each) => each.id !== notice.id);
      write({ ...read(), homologNotices: [...rest, notice].sort((a, b) => a.start.localeCompare(b.start)) });
    },

    async endHomologNotice(noticeId) {
      const azure = services.azure;
      const org = orgOf();
      const notice = read().homologNotices?.find((each) => each.id === noticeId);
      if (!azure?.endHomologNotice || !org) throw new NotAvailableError('endHomologNotice');
      if (!notice) throw new Error(`Unknown notice "${noticeId}".`);
      await azure.endHomologNotice(org, notice.project, notice.cardId, t.team.notice.endedComment);
      write({ ...read(), homologNotices: (read().homologNotices ?? []).map((each) => (each.id === noticeId ? { ...each, ended: true } : each)) });
    },
  };
}
