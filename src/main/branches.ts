import { watch } from 'node:fs';
import type { FSWatcher } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import type { RepositoryDef } from '@shared/domain';
import { taskOfBranch } from '@shared/rules/branches';
import { branchOf, gitDirOf } from '@shared/rules/git-files';
import { data } from './data';

/**
 * Follows the branch checked out in each of the person's clones. Switching
 * to a branch that belongs to a task (its card number is in the name) makes
 * that task the one they are on. Only a switch counts: opening the app moves
 * nothing. Git's own files are watched; a look every half minute catches what
 * the watching misses (some disks and sync tools do not tell).
 */

const isTest = process.env['HARNESS_TEST'] === '1';
const LOOK_EVERY_MS = (isTest && Number(process.env['HARNESS_BRANCH_LOOK_MS'])) || 30_000;
/** Git writes HEAD in two steps; the branch is read once it has settled. */
const SETTLE_MS = isTest ? 50 : 500;

interface Followed {
  gitDir: string;
  branch?: string;
  watcher?: FSWatcher;
  settling?: ReturnType<typeof setTimeout>;
}

/** The clone's real git folder: `.git` itself, or where a worktree's `.git` file points. */
async function gitFolderOf(folder: string): Promise<string | null> {
  const dotGit = join(folder, '.git');
  const found = await stat(dotGit).catch(() => null);
  if (!found) return null;
  if (found.isDirectory()) return dotGit;
  const pointed = gitDirOf(await readFile(dotGit, 'utf8').catch(() => ''));
  return pointed ? (isAbsolute(pointed) ? pointed : resolve(folder, pointed)) : null;
}

const branchIn = async (gitDir: string): Promise<string | undefined> => branchOf(await readFile(join(gitDir, 'HEAD'), 'utf8').catch(() => ''));

export interface BranchOptions {
  /** The person switched to a task's branch: `taskId` is on now; `leftId` is the task left behind. */
  switched?: (taskId: string, leftId: string | undefined) => void;
}

/** Starts following. Returns what stops it. */
export function followBranches(options: BranchOptions = {}): () => void {
  const followed = new Map<string, Followed>();
  let stopped = false;

  /** The repository the app knows at this folder, with the branch it saw now. */
  const remember = (folder: string, branch: string | undefined): void => {
    const repository = data().getSnapshot().repositories.find((each) => each.localPath === folder);
    if (!repository || repository.localBranch === branch) return;
    const { localBranch: _was, ...rest } = repository;
    const seen: RepositoryDef = branch ? { ...rest, localBranch: branch } : rest;
    void data().saveRepository(seen);
  };

  const look = async (folder: string): Promise<void> => {
    const entry = followed.get(folder);
    if (!entry || stopped) return;
    const branch = await branchIn(entry.gitDir);
    if (branch === entry.branch || stopped) return;
    entry.branch = branch;
    remember(folder, branch);
    const snapshot = data().getSnapshot();
    if (!branch || !snapshot.settings.followBranch) return;
    const taskId = taskOfBranch(snapshot.tasks, branch);
    if (!taskId || snapshot.focus?.taskId === taskId) return;
    const left = snapshot.focus?.taskId;
    await data().focusTask(taskId, 'branch');
    options.switched?.(taskId, left);
  };

  const soon = (folder: string): void => {
    const entry = followed.get(folder);
    if (!entry) return;
    if (entry.settling) clearTimeout(entry.settling);
    entry.settling = setTimeout(() => void look(folder), SETTLE_MS);
  };

  /** Follows the clones the app knows now: new ones from what they are on (no switch), gone ones no more. */
  let syncing: Promise<void> = Promise.resolve();
  const sync = (): void => {
    syncing = syncing.then(async () => {
      const folders = new Set(data().getSnapshot().repositories.map((repository) => repository.localPath).filter(Boolean));
      for (const [folder, entry] of followed) {
        if (folders.has(folder)) continue;
        entry.watcher?.close();
        if (entry.settling) clearTimeout(entry.settling);
        followed.delete(folder);
      }
      for (const folder of folders) {
        if (followed.has(folder) || stopped) continue;
        const gitDir = await gitFolderOf(folder);
        if (!gitDir || stopped) continue;
        const entry: Followed = { gitDir, branch: await branchIn(gitDir) };
        try {
          entry.watcher = watch(gitDir, (_event, name) => {
            if (name === 'HEAD') soon(folder);
          });
          entry.watcher.on('error', () => entry.watcher?.close());
        } catch {
          // Some folders cannot be watched; the look every half minute still sees them.
        }
        followed.set(folder, entry);
        remember(folder, entry.branch);
      }
    });
  };

  let repositories = data().getSnapshot().repositories;
  sync();
  const unsubscribe = data().subscribe(() => {
    const now = data().getSnapshot().repositories;
    if (now === repositories) return;
    repositories = now;
    sync();
  });
  const looking = setInterval(() => {
    for (const folder of followed.keys()) void look(folder);
  }, LOOK_EVERY_MS);

  return () => {
    stopped = true;
    unsubscribe();
    clearInterval(looking);
    for (const entry of followed.values()) {
      entry.watcher?.close();
      if (entry.settling) clearTimeout(entry.settling);
    }
    followed.clear();
  };
}
