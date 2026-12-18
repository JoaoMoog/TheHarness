import type { CardAncestor, CardCategory, EnvironmentId, RepositoryDef } from '../model';

/**
 * O que o time está fazendo: as branches com commits recentes de cada pessoa,
 * lidas do Azure DevOps (não é preciso que os colegas usem o app). Para cada
 * branch, os arquivos que ela muda em relação a produção, o pull request
 * aberto, até onde ela já chegou (dev, homologação) e a última pipeline.
 *
 * Com isso, antes de subir, o app diz quem mais está mexendo nos mesmos
 * arquivos (ou na mesma pasta) e se o trabalho dessa pessoa já está em
 * homologação, onde uma subida por cima pode atrapalhar o teste dela.
 */

/** Quantos dias para trás contam como "trabalhando agora". */
export const TEAM_DAYS = 14;
/** Quantas branches de cada repositório são lidas (as mais recentes). */
export const TEAM_BRANCHES_PER_REPOSITORY = 30;
/** Quantos arquivos de uma branch o app guarda; o resto só é contado. */
export const TEAM_FILES_PER_BRANCH = 300;

export type TeamPipelineStatus = 'running' | 'succeeded' | 'failed' | 'canceled';

export interface TeamBranch {
  /** `repositório:branch`. */
  id: string;
  repositoryId: string;
  repository: string;
  project: string;
  branch: string;
  /** Quem fez o último commit, como o Git diz. */
  author: string;
  authorEmail?: string;
  /** A branch é da própria pessoa (o último commit é dela). */
  mine?: boolean;
  /** ISO. */
  lastCommitAt: string;
  /** A primeira linha da mensagem do último commit. */
  lastCommit: string;
  commit: string;
  /** Quantos commits ela tem que produção não tem. */
  ahead: number;
  /** Os arquivos que ela muda em relação a produção (desde onde saiu dela). */
  files: string[];
  /** Mais arquivos do que os guardados em `files`. */
  filesCut?: boolean;
  /** Os ambientes onde um pull request dela já foi juntado (dev, homologação). */
  reached: EnvironmentId[];
  /** O pull request aberto dela, quando há um. */
  pullRequest?: { id: number; target: string; environment?: EnvironmentId; url: string; title: string };
  /** A última pipeline que rodou nela. */
  pipeline?: { name: string; status: TeamPipelineStatus; at: string; url?: string };
}

export interface TeamActivity {
  /** ISO: quando foi lido por último. */
  checkedAt: string;
  days: number;
  branches: TeamBranch[];
  /** Os repositórios que não deu para ler, com o motivo. */
  problems: Array<{ repository: string; problem: string }>;
  /**
   * Os cards em que o time está (os em andamento com alguém, mexidos nos
   * últimos dias, e os que as branches citam), com a árvore até a Feature.
   * Ausente quando o Azure não foi lido para isso.
   */
  cards?: TeamCard[];
}

/** Quantos cards do time são lidos, no máximo, de todos os projetos juntos. */
export const TEAM_CARDS_MAX = 150;

/** Um card em que alguém do time está trabalhando, lido do Azure DevOps. */
export interface TeamCard {
  id: number;
  project: string;
  type: string;
  title: string;
  state: string;
  category: CardCategory;
  url: string;
  /** ISO: a última mudança no card. */
  changedAt: string;
  /** Com quem o card está, como o Azure mostra o nome. */
  assignedTo?: string;
  /** O e-mail (ou login) de quem tem o card: é por ele que o card encontra os commits da pessoa. */
  assignedToEmail?: string;
  /** A área do card ("Gestão\\Pagamentos"): diz de qual board ele é. */
  area?: string;
  /** Da raiz até o pai (Épico, Feature...). */
  path: CardAncestor[];
}

/**
 * Os números de card que um texto cita: "#4533", "AB#4533", "card 4533" ou um
 * número no nome da branch ("feature/4533-juros", "4533_juros"). Números
 * curtos demais (versões, anos pequenos) ficam de fora.
 */
export function cardRefs(...texts: ReadonlyArray<string | undefined>): number[] {
  const found = new Set<number>();
  for (const text of texts) {
    if (!text) continue;
    for (const match of text.matchAll(/(?:AB)?#(\d{2,7})\b|\bcard\s+(\d{2,7})\b|(?:^|[\/_-])(\d{3,7})(?=[\/_-]|$)/gi)) {
      const value = Number(match[1] ?? match[2] ?? match[3]);
      if (Number.isInteger(value) && value > 0) found.add(value);
    }
  }
  return [...found];
}

/** Os cards que as branches do time citam (no nome, no último commit ou no pull request). */
export function referencedCards(branches: readonly TeamBranch[]): number[] {
  return [...new Set(branches.flatMap((branch) => cardRefs(branch.branch, branch.lastCommit, branch.pullRequest?.title)))];
}

/** Uma branch como o Azure DevOps a diz, antes de saber do pull request e da pipeline. */
export interface FoundBranch {
  branch: string;
  author: string;
  authorEmail?: string;
  mine?: boolean;
  lastCommitAt: string;
  lastCommit: string;
  commit: string;
  ahead: number;
  files: string[];
  filesCut?: boolean;
}

/** Um pull request recente de um projeto (aberto, ou juntado nos últimos dias). */
export interface TeamPullRequest {
  id: number;
  repository: string;
  source: string;
  target: string;
  status: 'active' | 'completed';
  title: string;
  url: string;
  author?: string;
  /** ISO, quando foi juntado. */
  closedAt?: string;
}

/** Uma execução de pipeline recente de um projeto. */
export interface TeamBuild {
  repository: string;
  branch: string;
  name: string;
  status: TeamPipelineStatus;
  /** ISO. */
  at: string;
  url?: string;
}

/** A branch de produção de um repositório: é dela que o trabalho de cada um é comparado. */
export function productionBranch(repository: Pick<RepositoryDef, 'environmentBranches' | 'baseBranch'>): string {
  return repository.environmentBranches.prod || repository.baseBranch;
}

/** As branches de ambiente (dev, homologação, produção) e a base não são trabalho de ninguém. */
export function isEnvironmentBranch(repository: Pick<RepositoryDef, 'environmentBranches' | 'baseBranch'>, branch: string): boolean {
  return branch === repository.baseBranch || Object.values(repository.environmentBranches).includes(branch);
}

/** O ambiente de uma branch de destino, quando ela é a de um ambiente. */
export function environmentOf(repository: Pick<RepositoryDef, 'environmentBranches'>, branch: string): EnvironmentId | undefined {
  return (Object.entries(repository.environmentBranches) as Array<[EnvironmentId, string]>).find(([, name]) => name && name === branch)?.[0];
}

/**
 * Junta o que foi lido de um repositório: as branches, os pull requests e as
 * pipelines do projeto dele. Fica só o que é trabalho (sem as branches de
 * ambiente), dos mais recentes para os mais antigos.
 */
export function assembleBranches(
  repository: Pick<RepositoryDef, 'id' | 'name' | 'azureProject' | 'environmentBranches' | 'baseBranch'>,
  found: readonly FoundBranch[],
  pullRequests: readonly TeamPullRequest[],
  builds: readonly TeamBuild[],
): TeamBranch[] {
  const mine = pullRequests.filter((pr) => pr.repository === repository.name);
  const ran = builds.filter((build) => build.repository === repository.name).sort((a, b) => b.at.localeCompare(a.at));
  return found
    .filter((branch) => !isEnvironmentBranch(repository, branch.branch))
    .map((branch): TeamBranch => {
      const reached = new Set<EnvironmentId>();
      for (const pr of mine) {
        if (pr.source !== branch.branch || pr.status !== 'completed') continue;
        const environment = environmentOf(repository, pr.target);
        if (environment && environment !== 'prod') reached.add(environment);
      }
      // O aberto que vai mais longe (homologação antes de dev) é o que diz mais.
      const open = mine
        .filter((pr) => pr.source === branch.branch && pr.status === 'active')
        .map((pr) => ({ pr, environment: environmentOf(repository, pr.target) }))
        .sort((a, b) => rank(b.environment) - rank(a.environment))[0];
      const build = ran.find((each) => each.branch === branch.branch);
      return {
        id: `${repository.id}:${branch.branch}`,
        repositoryId: repository.id,
        repository: repository.name,
        project: repository.azureProject,
        ...branch,
        reached: (['dev', 'hml'] as const).filter((environment) => reached.has(environment)),
        ...(open
          ? { pullRequest: { id: open.pr.id, target: open.pr.target, url: open.pr.url, title: open.pr.title, ...(open.environment ? { environment: open.environment } : {}) } }
          : {}),
        ...(build ? { pipeline: { name: build.name, status: build.status, at: build.at, ...(build.url ? { url: build.url } : {}) } } : {}),
      };
    })
    .sort((a, b) => b.lastCommitAt.localeCompare(a.lastCommitAt));
}

const rank = (environment: EnvironmentId | undefined): number => (environment === 'prod' ? 3 : environment === 'hml' ? 2 : environment === 'dev' ? 1 : 0);

/** A branch está em homologação (juntada lá) ou a caminho dela (pull request aberto para lá). */
export function inHomologation(branch: Pick<TeamBranch, 'reached' | 'pullRequest'>): boolean {
  return branch.reached.includes('hml') || branch.pullRequest?.environment === 'hml';
}

/* ------------------------------------------------------------ as pessoas */

export interface TeamPerson {
  name: string;
  /** As branches dela, da mais recente para a mais antiga. */
  branches: TeamBranch[];
  /** ISO: o último commit dela. */
  lastAt: string;
  mine: boolean;
}

/** As pessoas do time, cada uma com as suas branches: quem mexeu por último primeiro, a própria pessoa no fim. */
export function teamPeople(team: TeamActivity | undefined, options: { includeMine?: boolean } = {}): TeamPerson[] {
  const people = new Map<string, TeamPerson>();
  for (const branch of team?.branches ?? []) {
    if (branch.mine && !options.includeMine) continue;
    const key = (branch.authorEmail || branch.author).toLowerCase();
    const known = people.get(key) ?? { name: branch.author, branches: [], lastAt: branch.lastCommitAt, mine: Boolean(branch.mine) };
    known.branches.push(branch);
    if (branch.lastCommitAt > known.lastAt) known.lastAt = branch.lastCommitAt;
    people.set(key, known);
  }
  return [...people.values()]
    .map((person) => ({ ...person, branches: [...person.branches].sort((a, b) => b.lastCommitAt.localeCompare(a.lastCommitAt)) }))
    .sort((a, b) => Number(a.mine) - Number(b.mine) || b.lastAt.localeCompare(a.lastAt));
}

/* ----------------------------------------------------- mexendo no mesmo */

/** Um arquivo que vai subir. */
export interface ChangedFile {
  repository: string;
  path: string;
}

export interface TeamOverlap {
  branch: TeamBranch;
  /** Os mesmos arquivos que a subida muda. */
  sameFiles: string[];
  /** Arquivos diferentes, mas na mesma pasta. */
  sameFolder: string[];
  /** Mais forte quando o trabalho da outra pessoa já está em homologação. */
  level: 'high' | 'medium' | 'low';
}

const folderOf = (path: string): string => path.replace(/^\/+/, '').split('/').slice(0, -1).join('/');
const clean = (path: string): string => path.replace(/^\/+/, '');

/**
 * Quem mais está mexendo no que vai subir: as branches dos colegas que mudam
 * os mesmos arquivos (ou a mesma pasta), sem contar as próprias branches da
 * subida. Para homologação, quem já está lá vem primeiro: é o teste dessa
 * pessoa que uma subida por cima pode atrapalhar.
 */
export function teamOverlaps(
  files: readonly ChangedFile[],
  team: TeamActivity | undefined,
  options: { skip?: ReadonlyArray<{ repository: string; branch: string }>; environment?: EnvironmentId } = {},
): TeamOverlap[] {
  if (!team || files.length === 0) return [];
  const byRepository = new Map<string, { paths: Set<string>; folders: Set<string> }>();
  for (const file of files) {
    const entry = byRepository.get(file.repository) ?? { paths: new Set<string>(), folders: new Set<string>() };
    entry.paths.add(clean(file.path));
    const folder = folderOf(file.path);
    if (folder) entry.folders.add(folder);
    byRepository.set(file.repository, entry);
  }
  const skipped = (branch: TeamBranch): boolean => branch.mine === true || (options.skip ?? []).some((each) => each.repository === branch.repository && each.branch === branch.branch);
  const found: TeamOverlap[] = [];
  for (const branch of team.branches) {
    const mine = byRepository.get(branch.repository);
    if (!mine || skipped(branch)) continue;
    const theirs = branch.files.map(clean);
    const sameFiles = theirs.filter((path) => mine.paths.has(path));
    const sameFolder = theirs.filter((path) => !mine.paths.has(path) && mine.folders.has(folderOf(path)));
    if (sameFiles.length === 0 && sameFolder.length === 0) continue;
    const there = options.environment === 'hml' ? inHomologation(branch) : options.environment === 'dev' ? branch.reached.includes('dev') || branch.pullRequest?.environment === 'dev' : false;
    const level: TeamOverlap['level'] = sameFiles.length > 0 ? (there ? 'high' : 'medium') : there ? 'medium' : 'low';
    found.push({ branch, sameFiles, sameFolder, level });
  }
  const weight = { high: 0, medium: 1, low: 2 } as const;
  return found.sort((a, b) => weight[a.level] - weight[b.level] || b.sameFiles.length - a.sameFiles.length || b.branch.lastCommitAt.localeCompare(a.branch.lastCommitAt));
}

/** Os arquivos das branches da própria pessoa (as que o Azure diz que são dela), por repositório: o que ela está mudando agora. */
export function myFiles(team: TeamActivity | undefined, branches?: ReadonlyArray<{ repository: string; branch: string }>): ChangedFile[] {
  return (team?.branches ?? [])
    .filter((branch) => (branches ? branches.some((each) => each.repository === branch.repository && each.branch === branch.branch) : branch.mine))
    .flatMap((branch) => branch.files.map((path) => ({ repository: branch.repository, path })));
}
