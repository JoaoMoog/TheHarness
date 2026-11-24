/**
 * Recognizes which repository in Azure DevOps a clone on this computer is a
 * copy of, from the address its "origin" points at. The same repository has
 * many spellings: the address from the browser, with or without the user in
 * front, the old visualstudio.com one, the SSH one, spaces written as %20.
 */

export interface RepositoryKey {
  org: string;
  /** Absent in the short form where the repository has the project's name. */
  project?: string;
  repo: string;
}

const clean = (part: string): string => {
  let decoded = part;
  try {
    decoded = decodeURIComponent(part);
  } catch {
    // Kept as written.
  }
  return decoded.trim().toLowerCase();
};

const stripGit = (name: string): string => name.replace(/\.git$/i, '');

/** The organization, project and repository an address points at, or null when it is not Azure DevOps. */
export function repositoryKey(address: string): RepositoryKey | null {
  const given = address.trim();

  // SSH: git@ssh.dev.azure.com:v3/org/project/repo, or org@vs-ssh.visualstudio.com:v3/org/project/repo.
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

/** Whether two addresses point at the same repository in Azure DevOps. */
export function sameRepository(a: string, b: string): boolean {
  const left = repositoryKey(a);
  const right = repositoryKey(b);
  if (!left || !right || left.org !== right.org || left.repo !== right.repo) return false;
  // The short form names no project; there the repository has the project's own name.
  const projectOf = (key: RepositoryKey): string => key.project ?? key.repo;
  return projectOf(left) === projectOf(right);
}

/** The organization's address, from any of its repositories' addresses: a hint for "Conectar". */
export function organizationOf(address: string): string | null {
  const key = repositoryKey(address);
  return key ? `https://dev.azure.com/${key.org}` : null;
}
