import { mkdir, mkdtemp, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { branchOf, gitDirOf, originOf } from '@shared/rules/git-files';
import { sameRepository } from '@shared/rules/azure-urls';
import { findGit, patHeader, runGit } from '../../src/main/connect/git';
import { cloneProblem, createReposService, usualPlaces } from '../../src/main/connect/repos';

const AZURE = 'https://empresa-exemplo@dev.azure.com/empresa-exemplo/Pagamentos/_git/pagamentos-api';

/** Uma pasta que parece um clone para quem lê os arquivos dela. */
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

describe('os arquivos do próprio clone', () => {
  it('dizem para onde o origin aponta, mesmo com outros remotes por perto', () => {
    const config = '[core]\n\tbare = false\n[remote "upstream"]\n\turl = https://dev.azure.com/a/b/_git/c\n[remote "origin"]\n  url = "git@ssh.dev.azure.com:v3/org/Proj/repo"\n';
    expect(originOf(config)).toBe('git@ssh.dev.azure.com:v3/org/Proj/repo');
    expect(originOf('[remote "fork"]\n\turl = https://x/y\n')).toBe('https://x/y');
    expect(originOf('[core]\n')).toBeUndefined();
  });

  it('dizem qual branch está em checkout, e onde um worktree guarda a pasta git dele', () => {
    expect(branchOf('ref: refs/heads/feature/123-extrato\n')).toBe('feature/123-extrato');
    expect(branchOf('3f2a9c1e5b7d4e8f9a0b1c2d3e4f5a6b7c8d9e0f\n')).toBeUndefined();
    expect(gitDirOf('gitdir: ../main/.git/worktrees/hotfix\n')).toBe('../main/.git/worktrees/hotfix');
  });
});

describe('encontrando clones neste computador', () => {
  it('encontra clones alguns níveis abaixo, com a branch deles e quando o código veio do servidor pela última vez', async () => {
    const root = await mkdtemp(join(tmpdir(), 'repos-'));
    const fetchedAt = new Date('2026-11-20T10:00:00Z');
    await clone(join(root, 'pagamentos-api'), { branch: 'develop', fetchedAt });
    await clone(join(root, 'cliente', 'aprovacoes'), { remote: 'https://dev.azure.com/empresa-exemplo/Aprova%C3%A7%C3%B5es/_git/aprovacoes' });
    // Não encontrados: sem remote, fundo demais, dentro de node_modules ou escondidos.
    await clone(join(root, 'rascunho'), { remote: null });
    await clone(join(root, 'a', 'b', 'c', 'fundo-demais'));
    await clone(join(root, 'site', 'node_modules', 'pacote'));
    await clone(join(root, '.cache', 'escondido'));

    const { searched, found } = await createReposService({ depth: 3 }).find({ folder: root });
    expect(searched).toEqual([root]);
    expect(found.map((repository) => repository.path).sort()).toEqual([join(root, 'cliente', 'aprovacoes'), join(root, 'pagamentos-api')]);
    const api = found.find((repository) => repository.path.endsWith('pagamentos-api'))!;
    expect(api).toEqual({ path: join(root, 'pagamentos-api'), remoteUrl: AZURE, branch: 'develop', fetchedAt: fetchedAt.toISOString() });
    // O endereço é reconhecido como o repositório que o Azure lista, seja qual for a grafia.
    expect(sameRepository(api.remoteUrl, 'https://dev.azure.com/empresa-exemplo/Pagamentos/_git/pagamentos-api')).toBe(true);
  });

  it('segue um worktree até o clone de onde ele veio', async () => {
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

  it('procura só onde existe algo, e para nos limites', async () => {
    const home = await mkdtemp(join(tmpdir(), 'home-'));
    await clone(join(home, 'source', 'repos', 'pagamentos-api'));
    const { searched, found } = await createReposService({ home, platform: 'linux' }).find({});
    expect(searched).toEqual([join(home, 'source/repos'), join(home, 'source')]);
    // Encontrado uma vez só, mesmo que dois lugares levem até ele.
    expect(found).toHaveLength(1);

    const limited = await createReposService({ folderLimit: 1 }).find({ folder: home });
    expect(limited.found).toEqual([]);
    expect(usualPlaces('C:\\Users\\ana', 'win32')).toContain('C:\\src');
  });
});

describe('clonar pelo app', () => {
  it('clona com o Git de verdade dentro da pasta do projeto, e reconhece o clone na segunda vez', async () => {
    const root = await mkdtemp(join(tmpdir(), 'harness-clone-'));
    const origin = join(root, 'origem', 'pagamentos-api');
    await mkdir(origin, { recursive: true });
    const git = findGit();
    if (!git) return;
    for (const args of [['init', '--quiet', '-b', 'main'], ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '--quiet', '--allow-empty', '-m', 'primeiro']]) {
      expect((await runGit(git, args, { cwd: origin })).code).toBe(0);
    }
    const service = createReposService({ home: root, git: () => git });
    const into = join(root, 'repos');
    const found = await service.clone!({ remoteUrl: origin, name: 'pagamentos-api', project: 'Pagamentos', folder: into });
    expect(found.path).toBe(join(into, 'pagamentos-api'));
    expect(found.branch).toBe('main');
    const again = await service.clone!({ remoteUrl: origin, name: 'pagamentos-api', project: 'Pagamentos', folder: into });
    expect(again.path).toBe(found.path);
  });

  it('sem o Git, diz isso; e entende o que o Git respondeu', async () => {
    await expect(createReposService({ git: () => null }).clone!({ remoteUrl: AZURE, name: 'x', project: 'P' })).rejects.toMatchObject({ kind: 'git-missing' });
    expect(cloneProblem("fatal: Authentication failed for 'https://dev.azure.com/x'").kind).toBe('auth');
    expect(cloneProblem('fatal: could not read Username for https://dev.azure.com: terminal prompts disabled').kind).toBe('auth');
    expect(cloneProblem('fatal: unable to access: Could not resolve host: dev.azure.com').kind).toBe('offline');
    expect(cloneProblem('fatal: something else').kind).toBe('unexpected');
    expect(patHeader('abc')).toEqual({ 'http.extraHeader': `Authorization: Basic ${Buffer.from(':abc').toString('base64')}` });
  });
});
