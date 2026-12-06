import { watch } from 'node:fs';
import type { FSWatcher } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import type { RepositoryDef } from '@shared/domain/model';
import { taskOfBranch } from '@shared/domain/delivery/branches';
import { branchOf, gitDirOf } from '@shared/domain/delivery/git-files';
import { data } from '../app/data';

/**
 * Acompanha a branch em uso em cada clone da pessoa. Trocar para uma branch
 * que pertence a uma tarefa (o número do card está no nome) faz dessa tarefa a
 * tarefa atual. Só a troca conta: abrir o app não muda nada. Os próprios
 * arquivos do Git são vigiados; uma olhada a cada meio minuto pega o que a
 * vigia deixa passar (alguns discos e ferramentas de sincronização não avisam).
 */

const isTest = process.env['HARNESS_TEST'] === '1';
const LOOK_EVERY_MS = (isTest && Number(process.env['HARNESS_BRANCH_LOOK_MS'])) || 30_000;
/** O Git escreve o HEAD em dois passos; a branch é lida depois que ele se assenta. */
const SETTLE_MS = isTest ? 50 : 500;

interface Followed {
  gitDir: string;
  branch?: string;
  watcher?: FSWatcher;
  settling?: ReturnType<typeof setTimeout>;
}

/** A pasta git real do clone: o próprio `.git`, ou para onde aponta o arquivo `.git` de uma worktree. */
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
  /** A pessoa trocou para a branch de uma tarefa: agora `taskId` é a tarefa atual. */
  switched?: (taskId: string) => void;
}

/** Começa a acompanhar. Devolve o que para o acompanhamento. */
export function followBranches(options: BranchOptions = {}): () => void {
  const followed = new Map<string, Followed>();
  let stopped = false;

  /** O repositório que o app conhece nesta pasta, com a branch que acabou de ver. */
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
    await data().focusTask(taskId, 'branch');
    options.switched?.(taskId);
  };

  const soon = (folder: string): void => {
    const entry = followed.get(folder);
    if (!entry) return;
    if (entry.settling) clearTimeout(entry.settling);
    entry.settling = setTimeout(() => void look(folder), SETTLE_MS);
  };

  /** Acompanha os clones conhecidos agora: os novos a partir da branch atual (sem troca); os sumidos, não mais. */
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
          // Algumas pastas não podem ser vigiadas; a olhada a cada meio minuto continua a vê-las.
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
