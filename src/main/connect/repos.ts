import { readFile, readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve, sep } from 'node:path';
import type { FoundRepository, ReposService } from '@shared/engine/services';
import { branchOf, gitDirOf, originOf } from '@shared/rules/git-files';

/**
 * Finds the clones on this computer: in the folder the person named in
 * Ajustes › Administração, or else in the places people usually keep them.
 * Only a few levels deep and for a few seconds: a whole disk is not searched.
 * Git itself is not needed; its files are read directly.
 */

/** Folders that never hold clones worth finding, and can be huge. */
const SKIP = new Set(['node_modules', 'bin', 'obj', 'dist', 'build', 'out', 'target', 'packages', 'vendor', 'appdata', '$recycle.bin', 'windows', 'program files', 'program files (x86)']);

export interface ReposOptions {
  /** The person's own folder. */
  home?: string;
  platform?: NodeJS.Platform;
  /** How deep below a folder to look. */
  depth?: number;
  /** How long a search may take, in all. */
  timeLimitMs?: number;
  /** How many folders a search may open, in all. */
  folderLimit?: number;
}

/** Where people usually keep their clones. Only the ones that exist are searched. */
export function usualPlaces(home: string, platform: NodeJS.Platform): string[] {
  const inHome = ['source/repos', 'source', 'repos', 'git', 'src', 'dev', 'projects', 'Projetos', 'code', 'Documents/GitHub'].map((path) => join(home, path));
  return platform === 'win32' ? [...inHome, 'C:\\src', 'C:\\dev', 'C:\\git', 'C:\\repos', 'C:\\projetos', 'D:\\src', 'D:\\repos', 'D:\\git'] : inHome;
}

const isFolder = (path: string): Promise<boolean> => stat(path).then((found) => found.isDirectory(), () => false);

/** What a clone's own files say, or null when the folder is not a clone with a remote. */
async function readClone(folder: string): Promise<FoundRepository | null> {
  const dotGit = join(folder, '.git');
  const found = await stat(dotGit).catch(() => null);
  if (!found) return null;

  let gitDir = dotGit;
  if (found.isFile()) {
    // A worktree or a submodule: the .git file says where the real folder is.
    const pointed = gitDirOf(await readFile(dotGit, 'utf8').catch(() => ''));
    if (!pointed) return null;
    gitDir = isAbsolute(pointed) ? pointed : resolve(folder, pointed);
  }
  // A worktree shares its config with the clone it came from.
  const common = await readFile(join(gitDir, 'commondir'), 'utf8').then(
    (text) => resolve(gitDir, text.trim()),
    () => gitDir,
  );

  const remoteUrl = originOf(await readFile(join(common, 'config'), 'utf8').catch(() => ''));
  if (!remoteUrl) return null;
  const branch = branchOf(await readFile(join(gitDir, 'HEAD'), 'utf8').catch(() => ''));
  // The last time code came from the server: when FETCH_HEAD was written.
  const fetched = (await stat(join(common, 'FETCH_HEAD')).catch(() => null)) ?? (await stat(join(gitDir, 'FETCH_HEAD')).catch(() => null));
  return {
    path: folder,
    remoteUrl,
    ...(branch ? { branch } : {}),
    ...(fetched ? { fetchedAt: fetched.mtime.toISOString() } : {}),
  };
}

export function createReposService(options: ReposOptions = {}): ReposService {
  const home = options.home ?? homedir();
  const platform = options.platform ?? process.platform;
  const maxDepth = options.depth ?? 3;
  const timeLimitMs = options.timeLimitMs ?? 5000;
  const folderLimit = options.folderLimit ?? 5000;

  return {
    async find({ folder }) {
      const candidates = folder ? [folder] : usualPlaces(home, platform);
      const searched: string[] = [];
      for (const candidate of candidates) if (await isFolder(candidate)) searched.push(candidate);

      const giveUpAt = Date.now() + timeLimitMs;
      let opened = 0;
      const found: FoundRepository[] = [];
      const seen = new Set<string>();

      // Breadth first, so the time limit cuts the deepest folders, not whole places.
      let level: string[] = [...searched];
      for (let depth = 0; depth <= maxDepth && level.length > 0; depth++) {
        const next: string[] = [];
        for (const current of level) {
          if (Date.now() > giveUpAt || opened >= folderLimit) return { searched, found };
          const key = platform === 'win32' ? current.toLowerCase() : current;
          if (seen.has(key)) continue;
          seen.add(key);
          opened++;
          const clone = await readClone(current);
          if (clone) {
            found.push(clone);
            // Nothing worth finding inside a clone.
            continue;
          }
          if (depth === maxDepth) continue;
          const entries = await readdir(current, { withFileTypes: true }).catch(() => []);
          for (const entry of entries) {
            if (!entry.isDirectory() || entry.name.startsWith('.') || SKIP.has(entry.name.toLowerCase())) continue;
            next.push(join(current, entry.name));
          }
        }
        level = next;
      }
      return { searched, found };
    },

    async pathExists(root, path) {
      // Only a plain path inside the clone: nothing that climbs out of it, nothing absolute.
      if (!path || isAbsolute(path) || /^[a-z]:/i.test(path) || path.split(/[\\/]/).includes('..')) return false;
      const full = resolve(root, path);
      const inside = resolve(root);
      if (full !== inside && !full.startsWith(`${inside}${sep}`)) return false;
      return stat(full).then(
        () => true,
        () => false,
      );
    },
  };
}
