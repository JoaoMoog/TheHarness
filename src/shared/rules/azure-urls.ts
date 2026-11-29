/**
 * Reconhece de qual repositório no Azure DevOps um clone neste computador é
 * cópia, pelo endereço para onde o "origin" dele aponta. O mesmo repositório
 * se escreve de vários jeitos: o endereço do navegador, com ou sem o usuário na
 * frente, o antigo do visualstudio.com, o do SSH, espaços escritos como %20.
 */

export interface RepositoryKey {
  org: string;
  /** Não aparece na forma curta, em que o repositório tem o nome do projeto. */
  project?: string;
  repo: string;
}

const clean = (part: string): string => {
  let decoded = part;
  try {
    decoded = decodeURIComponent(part);
  } catch {
    // Fica como está escrito.
  }
  return decoded.trim().toLowerCase();
};

const stripGit = (name: string): string => name.replace(/\.git$/i, '');

/** A organização, o projeto e o repositório para onde um endereço aponta, ou null quando não é Azure DevOps. */
export function repositoryKey(address: string): RepositoryKey | null {
  const given = address.trim();

  // SSH: git@ssh.dev.azure.com:v3/org/project/repo, ou org@vs-ssh.visualstudio.com:v3/org/project/repo.
  const ssh = /^(?:ssh:\/\/)?[^@\s]+@(?:ssh\.dev\.azure\.com|vs-ssh\.visualstudio\.com)(?::\d+)?[:/]v3\/([^/]+)\/([^/]+)\/([^/]+?)\/?$/i.exec(given);
  if (ssh) return { org: clean(ssh[1]!), project: clean(ssh[2]!), repo: clean(stripGit(ssh[3]!)) };

  let url: URL;
  try {
    url = new URL(given);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  let parts = url.pathname.split('/').filter(Boolean);
  let org: string | undefined;
  if (host === 'dev.azure.com') {
    org = parts.shift();
  } else {
    const old = /^([a-z0-9][a-z0-9-]*)\.visualstudio\.com$/.exec(host);
    if (!old) return null;
    org = old[1];
    if (parts[0]?.toLowerCase() === 'defaultcollection') parts = parts.slice(1);
  }
  const git = parts.findIndex((part) => part.toLowerCase() === '_git');
  if (!org || git < 0 || !parts[git + 1]) return null;
  const project = git > 0 ? parts[git - 1] : undefined;
  return { org: clean(org), project: project ? clean(project) : undefined, repo: clean(stripGit(parts[git + 1]!)) };
}

/** Se dois endereços apontam para o mesmo repositório no Azure DevOps. */
export function sameRepository(a: string, b: string): boolean {
  const left = repositoryKey(a);
  const right = repositoryKey(b);
  if (!left || !right || left.org !== right.org || left.repo !== right.repo) return false;
  // A forma curta não diz o projeto; nela, o repositório tem o mesmo nome do projeto.
  const projectOf = (key: RepositoryKey): string => key.project ?? key.repo;
  return projectOf(left) === projectOf(right);
}

/** O endereço da organização, a partir do de qualquer repositório dela: uma dica para "Conectar". */
export function organizationOf(address: string): string | null {
  const key = repositoryKey(address);
  return key ? `https://dev.azure.com/${key.org}` : null;
}
