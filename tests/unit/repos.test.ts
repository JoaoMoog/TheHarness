import { mkdir, mkdtemp, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { branchOf, gitDirOf, originOf } from '@shared/rules/git-files';
import { sameRepository } from '@shared/rules/azure-urls';
import { createReposService, usualPlaces } from '../../src/main/connect/repos';

const AZURE = 'https://empresa-exemplo@dev.azure.com/empresa-exemplo/Pagamentos/_git/pagamentos-api';

/** A folder that looks like a clone to anyone reading its files. */
async function clone(folder: string, { remote = AZURE, branch = 'main', fetchedAt }: { remote?: string | null; branch?: string; fetchedAt?: Date } = {}): Promise<void> {
  const git = join(folder, '.git');
  await mkdir(git, { recursive: true });
  const remoteSection = remote ? `[remote "origin"]\n\turl = ${remote}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n` : '';
  await writeFile(join(git, 'config'), `[core]\n\trepositoryformatversion = 0\n${remoteSection}[branch "main"]\n\tremote = origin\n`);
  await writeFile(join(git, 'HEAD'), `ref: refs/heads/${branch}\n`);
  if (fetchedAt) {
    await writeFile(join(git, 'FETCH_HEAD'), '');
    await utimes(join(git, 'FETCH_HEAD'), fetchedAt, fetchedAt);
  }
}

describe("a clone's own files", () => {
  it('say where origin points, even with other remotes around', () => {
    const config = '[core]\n\tbare = false\n[remote "upstream"]\n\turl = https://dev.azure.com/a/b/_git/c\n[remote "origin"]\n  url = "git@ssh.dev.azure.com:v3/org/Proj/repo"\n';
    expect(originOf(config)).toBe('git@ssh.dev.azure.com:v3/org/Proj/repo');
    expect(originOf('[remote "fork"]\n\turl = https://x/y\n')).toBe('https://x/y');
    expect(originOf('[core]\n')).toBeUndefined();
  });

  it('say which branch is checked out, and where a worktree keeps its git folder', () => {
    expect(branchOf('ref: refs/heads/feature/123-extrato\n')).toBe('feature/123-extrato');
    expect(branchOf('3f2a9c1e5b7d4e8f9a0b1c2d3e4f5a6b7c8d9e0f\n')).toBeUndefined();
    expect(gitDirOf('gitdir: ../main/.git/worktrees/hotfix\n')).toBe('../main/.git/worktrees/hotfix');
  });
});

describe('finding clones on this computer', () => {
  it('finds clones a few levels down, with their branch and when code last came from the server', async () => {
    const root = await mkdtemp(join(tmpdir(), 'repos-'));
    const fetchedAt = new Date('2026-11-20T10:00:00Z');
    await clone(join(root, 'pagamentos-api'), { branch: 'develop', fetchedAt });
    await clone(join(root, 'cliente', 'aprovacoes'), { remote: 'https://dev.azure.com/empresa-exemplo/Aprova%C3%A7%C3%B5es/_git/aprovacoes' });
    // Not found: no remote, too deep, inside node_modules, or hidden.
    await clone(join(root, 'rascunho'), { remote: null });
    await clone(join(root, 'a', 'b', 'c', 'fundo-demais'));
    await clone(join(root, 'site', 'node_modules', 'pacote'));
    await clone(join(root, '.cache', 'escondido'));

    const { searched, found } = await createReposService({ depth: 3 }).find({ folder: root });
    expect(searched).toEqual([root]);
    expect(found.map((repository) => repository.path).sort()).toEqual([join(root, 'cliente', 'aprovacoes'), join(root, 'pagamentos-api')]);
    const api = found.find((repository) => repository.path.endsWith('pagamentos-api'))!;
    expect(api).toEqual({ path: join(root, 'pagamentos-api'), remoteUrl: AZURE, branch: 'develop', fetchedAt: fetchedAt.toISOString() });
    // The address is recognized as the repository Azure lists, whatever its spelling.
    expect(sameRepository(api.remoteUrl, 'https://dev.azure.com/empresa-exemplo/Pagamentos/_git/pagamentos-api')).toBe(true);
  });

  it('follows a worktree to the clone it came from', async () => {
    const root = await mkdtemp(join(tmpdir(), 'repos-'));
    await clone(join(root, 'main'));
    const worktreeGit = join(root, 'main', '.git', 'worktrees', 'hotfix');
    await mkdir(worktreeGit, { recursive: true });
    await writeFile(join(worktreeGit, 'commondir'), '../..\n');
    await writeFile(join(worktreeGit, 'HEAD'), 'ref: refs/heads/hotfix/boleto\n');
    await mkdir(join(root, 'hotfix'));
    await writeFile(join(root, 'hotfix', '.git'), `gitdir: ${worktreeGit}\n`);

    const { found } = await createReposService().find({ folder: root });
    const hotfix = found.find((repository) => repository.path.endsWith('hotfix'));
    expect(hotfix).toMatchObject({ remoteUrl: AZURE, branch: 'hotfix/boleto' });
  });

  it('looks only where something exists, and stops at its limits', async () => {
    const home = await mkdtemp(join(tmpdir(), 'home-'));
    await clone(join(home, 'source', 'repos', 'pagamentos-api'));
    const { searched, found } = await createReposService({ home, platform: 'linux' }).find({});
    expect(searched).toEqual([join(home, 'source/repos'), join(home, 'source')]);
    // Found once, even though two places lead to it.
    expect(found).toHaveLength(1);

    const limited = await createReposService({ folderLimit: 1 }).find({ folder: home });
    expect(limited.found).toEqual([]);
    expect(usualPlaces('C:\\Users\\ana', 'win32')).toContain('C:\\src');
  });
});
