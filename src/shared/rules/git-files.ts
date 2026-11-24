/**
 * Reads the few things the app needs from a clone's own files, without
 * running git: where "origin" points, and which branch is checked out.
 */

/** The address a clone's "origin" points at (or its only remote's), from `.git/config`. */
export function originOf(config: string): string | undefined {
  const remotes = new Map<string, string>();
  let current: string | null = null;
  for (const raw of config.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    const section = /^\[\s*remote\s+"([^"]+)"\s*\]$/i.exec(line);
    if (section) {
      current = section[1]!;
      continue;
    }
    if (line.startsWith('[')) {
      current = null;
      continue;
    }
    if (current === null) continue;
    const entry = /^url\s*=\s*(.+)$/i.exec(line);
    if (entry && !remotes.has(current)) remotes.set(current, entry[1]!.trim().replace(/^"(.*)"$/, '$1'));
  }
  return remotes.get('origin') ?? (remotes.size === 1 ? [...remotes.values()][0] : undefined);
}

/** The branch checked out, from `.git/HEAD`; nothing when the clone is not on a branch. */
export function branchOf(head: string): string | undefined {
  return /^ref:\s*refs\/heads\/(.+)$/m.exec(head.trim())?.[1]?.trim();
}

/** Where the real git folder is, from the `.git` file of a worktree or a submodule. */
export function gitDirOf(dotGit: string): string | undefined {
  return /^gitdir:\s*(.+)$/m.exec(dotGit.trim())?.[1]?.trim();
}
