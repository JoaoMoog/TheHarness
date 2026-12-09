import { mkdir, mkdtemp, readFile, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { branchOf, gitDirOf, originOf } from '@shared/domain/delivery/git-files';
import { sameRepository } from '@shared/domain/connections/azure-urls';
import { authHeader, findGit, runGit } from '../../src/main/adapters/git/git';
import { cloneProblem, createReposService, sameLocalRemote, usualPlaces } from '../../src/main/adapters/git/repos';

/** O texto com fins de linha do Linux: no Windows, o git pode trocá-los ao fazer o checkout. */
const lf = (text: string): string => text.replace(/\r\n/g, '\n');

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

  it('um remote que é uma pasta deste computador é reconhecido do jeito que o Git o guardou', () => {
    expect(sameLocalRemote('C:/Users/RUNNER~1/Temp/x/origem/api', 'C:\\Users\\RUNNER~1\\Temp\\x\\origem\\api', 'win32')).toBe(true);
    expect(sameLocalRemote('c:/users/a/api/', 'C:\\Users\\A\\api', 'win32')).toBe(true);
    expect(sameLocalRemote('/home/a/Api', '/home/a/api', 'linux')).toBe(false);
    expect(sameLocalRemote('/home/a/api/', '/home/a/api', 'linux')).toBe(true);
  });

  it('sem o Git, diz isso; e entende o que o Git respondeu', async () => {
    await expect(createReposService({ git: () => null }).clone!({ remoteUrl: AZURE, name: 'x', project: 'P' })).rejects.toMatchObject({ kind: 'git-missing' });
    expect(cloneProblem("fatal: Authentication failed for 'https://dev.azure.com/x'").kind).toBe('auth');
    expect(cloneProblem('fatal: could not read Username for https://dev.azure.com: terminal prompts disabled').kind).toBe('auth');
    expect(cloneProblem('fatal: unable to access: Could not resolve host: dev.azure.com').kind).toBe('offline');
    expect(cloneProblem('fatal: something else').kind).toBe('unexpected');
    expect(authHeader('Bearer abc')).toEqual({ 'http.extraHeader': 'Authorization: Bearer abc' });
  });
});

describe('a branch da correção', () => {
  it('nasce da base no servidor numa pasta à parte, grava e envia só o que mudou, sem tocar no clone da pessoa', async () => {
    const git = findGit();
    if (!git) return;
    const root = await mkdtemp(join(tmpdir(), 'harness-fix-'));
    const origin = join(root, 'origem.git');
    const mine = join(root, 'meu', 'portal-api');
    const run = async (args: string[], cwd?: string) => {
      const ran = await runGit(git, ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd });
      expect(ran.code, ran.stderr).toBe(0);
      return ran;
    };
    await run(['init', '--quiet', '--bare', '-b', 'main', origin]);
    await mkdir(mine, { recursive: true });
    await run(['clone', '--quiet', origin, mine]);
    await writeFile(join(mine, 'Limites.cs'), 'decimal Noturno = 1000m;\n');
    await run(['add', '-A'], mine);
    await run(['commit', '--quiet', '-m', 'primeiro'], mine);
    await run(['push', '--quiet', 'origin', 'HEAD:main'], mine);
    // A pessoa está no meio de outra coisa no clone dela.
    await writeFile(join(mine, 'rascunho.txt'), 'meu trabalho');

    const service = createReposService({ home: root, git: () => git, worktrees: join(root, 'correcoes') });
    const { worktree } = await service.prepareFix!({ path: mine, base: 'main', branch: 'fix/4521-20261125' });
    expect(worktree).toBe(join(root, 'correcoes', 'portal-api-fix-4521-20261125'));
    // Nada a enviar ainda.
    expect(await service.publishFix!({ worktree, branch: 'fix/4521-20261125', message: '#4521 Limite' })).toEqual({ changedFiles: [] });

    await writeFile(join(worktree, 'Limites.cs'), 'decimal Noturno = 2000m;\n');
    const sent = await service.publishFix!({ worktree, branch: 'fix/4521-20261125', message: '#4521 Limite do PIX\n\nSubi o limite.' });
    expect(sent.changedFiles).toEqual(['Limites.cs']);
    const onServer = await run(['show', 'fix/4521-20261125:Limites.cs'], origin);
    expect(onServer.stdout).toContain('2000m');
    const subject = await run(['log', '-1', '--format=%s', 'fix/4521-20261125'], origin);
    expect(subject.stdout.trim()).toBe('#4521 Limite do PIX');
    // O clone da pessoa continua como ela deixou.
    expect((await run(['status', '--porcelain'], mine)).stdout).toContain('rascunho.txt');
    expect((await run(['rev-parse', '--abbrev-ref', 'HEAD'], mine)).stdout.trim()).toBe('main');

    // Continuar a mesma correção usa a mesma pasta.
    expect((await service.prepareFix!({ path: mine, base: 'main', branch: 'fix/4521-20261125' })).worktree).toBe(worktree);
    // Uma base que não existe no servidor é dita como tal.
    await expect(service.prepareFix!({ path: mine, base: 'nao-existe', branch: 'fix/x' })).rejects.toMatchObject({ kind: 'no-base' });
  });
});

describe('a revisão de um pull request', () => {
  it('traz as branches do servidor, deixa a da tarefa numa pasta à parte e devolve só o que ela muda sobre o ambiente', async () => {
    const git = findGit();
    if (!git) return;
    const root = await mkdtemp(join(tmpdir(), 'harness-review-'));
    const origin = join(root, 'origem.git');
    const mine = join(root, 'meu', 'portal-api');
    const run = async (args: string[], cwd?: string) => {
      const ran = await runGit(git, ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd });
      expect(ran.code, ran.stderr).toBe(0);
      return ran;
    };
    const commit = async (file: string, text: string, message: string) => {
      await writeFile(join(mine, file), text);
      await run(['add', '-A'], mine);
      await run(['commit', '--quiet', '-m', message], mine);
    };
    await run(['init', '--quiet', '--bare', '-b', 'main', origin]);
    await mkdir(mine, { recursive: true });
    await run(['clone', '--quiet', origin, mine]);
    await commit('Limites.cs', 'decimal Noturno = 1000m;\n', 'primeiro');
    await run(['push', '--quiet', 'origin', 'HEAD:develop'], mine);
    await run(['checkout', '--quiet', '-b', 'fix/4521'], mine);
    await commit('Limites.cs', 'decimal Noturno = 2000m;\n', 'limite');
    await run(['push', '--quiet', 'origin', 'HEAD:fix/4521'], mine);
    // Depois que a tarefa saiu, develop andou com outra coisa: não é desta revisão.
    await run(['checkout', '--quiet', 'develop'], mine);
    await commit('Outro.cs', 'x\n', 'outra tarefa');
    await run(['push', '--quiet', 'origin', 'HEAD:develop'], mine);

    const service = createReposService({ home: root, git: () => git, worktrees: join(root, 'pastas') });
    const checkout = await service.reviewCheckout!({ path: mine, source: 'fix/4521', target: 'develop' });
    expect(checkout.files).toEqual(['Limites.cs']);
    expect(checkout.diff).toContain('+decimal Noturno = 2000m;');
    expect(checkout.truncated).toBe(false);
    expect(checkout.worktree).toBe(join(root, 'pastas', 'portal-api-revisao-fix-4521'));
    expect(await readFile(join(checkout.worktree, 'Limites.cs'), 'utf8')).toContain('2000m');
    // O clone da pessoa fica onde estava; de novo, a pasta é refeita do zero.
    expect((await run(['rev-parse', '--abbrev-ref', 'HEAD'], mine)).stdout.trim()).toBe('develop');
    expect((await service.reviewCheckout!({ path: mine, source: 'fix/4521', target: 'develop' })).files).toEqual(['Limites.cs']);
    await expect(service.reviewCheckout!({ path: mine, source: 'nao-existe', target: 'develop' })).rejects.toMatchObject({ kind: 'no-base' });
  }, 30_000);
});

describe('a branch da tarefa atrás da de desenvolvimento', () => {
  it('conta o que falta, acha o conflito sem mexer em nada, e atualiza só quando dá', async () => {
    const git = findGit();
    if (!git) return;
    const root = await mkdtemp(join(tmpdir(), 'harness-fresh-'));
    const origin = join(root, 'origem.git');
    const mine = join(root, 'meu', 'portal-api');
    const run = async (args: string[], cwd?: string) => {
      const ran = await runGit(git, ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd });
      expect(ran.code, ran.stderr).toBe(0);
      return ran;
    };
    const commit = async (file: string, text: string, message: string) => {
      await writeFile(join(mine, file), text);
      await run(['add', '-A'], mine);
      await run(['commit', '--quiet', '-m', message], mine);
    };
    await run(['init', '--quiet', '--bare', '-b', 'main', origin]);
    await mkdir(mine, { recursive: true });
    await run(['clone', '--quiet', origin, mine]);
    await run(['config', 'user.name', 't'], mine);
    await run(['config', 'user.email', 't@t'], mine);
    await commit('Limites.cs', 'decimal Noturno = 1000m;\n', 'primeiro');
    await run(['push', '--quiet', 'origin', 'HEAD:develop'], mine);
    await run(['checkout', '--quiet', '-b', 'tarefa/4521'], mine);
    await commit('Limites.cs', 'decimal Noturno = 2000m;\n', 'limite');
    // Na develop, outra pessoa mexe em outro arquivo (dois commits).
    await run(['checkout', '--quiet', 'develop'], mine);
    await commit('Outro.cs', 'x\n', 'outra 1');
    await commit('Outro.cs', 'y\n', 'outra 2');
    await run(['push', '--quiet', 'origin', 'HEAD:develop'], mine);
    await run(['reset', '--quiet', '--hard', 'HEAD~2'], mine);
    await run(['checkout', '--quiet', 'tarefa/4521'], mine);

    const service = createReposService({ home: root, git: () => git, worktrees: join(root, 'pastas') });
    expect(await service.branchFreshness!({ path: mine, branch: 'tarefa/4521', base: 'develop' })).toEqual({ behind: 2, conflicts: [] });

    // Com um arquivo mudado e a branch aberta, não mexe.
    await writeFile(join(mine, 'Limites.cs'), 'rascunho\n');
    expect((await service.updateBranch!({ path: mine, branch: 'tarefa/4521', base: 'develop' })).result).toBe('dirty');
    await run(['checkout', '--quiet', '--', 'Limites.cs'], mine);

    // Limpa, junta ali mesmo; de novo, já está em dia.
    expect(await service.updateBranch!({ path: mine, branch: 'tarefa/4521', base: 'develop' })).toEqual({ result: 'merged', conflicts: [] });
    expect(lf(await readFile(join(mine, 'Outro.cs'), 'utf8'))).toBe('y\n');
    expect((await service.updateBranch!({ path: mine, branch: 'tarefa/4521', base: 'develop' })).result).toBe('up-to-date');

    // Agora a develop muda a mesma linha: conflito, achado antes e sem estragar nada ao tentar.
    await run(['checkout', '--quiet', '-b', 'outra', 'origin/develop'], mine);
    await commit('Limites.cs', 'decimal Noturno = 500m;\n', 'conflita');
    await run(['push', '--quiet', 'origin', 'HEAD:develop'], mine);
    expect(await service.branchFreshness!({ path: mine, branch: 'tarefa/4521', base: 'develop' })).toEqual({ behind: 1, conflicts: ['Limites.cs'] });
    // Fora da branch aberta, numa pasta à parte.
    const tried = await service.updateBranch!({ path: mine, branch: 'tarefa/4521', base: 'develop' });
    expect(tried).toEqual({ result: 'conflict', conflicts: ['Limites.cs'] });
    expect((await run(['rev-parse', '--abbrev-ref', 'HEAD'], mine)).stdout.trim()).toBe('outra');
    expect((await run(['show', 'tarefa/4521:Limites.cs'], mine)).stdout).toContain('2000m');
  });
});

describe('começar a branch de uma tarefa', () => {
  it('nasce da dev do servidor e faz o checkout; com arquivo mudado, cria e deixa o checkout; uma do servidor é continuada', async () => {
    const git = findGit();
    if (!git) return;
    const root = await mkdtemp(join(tmpdir(), 'harness-start-'));
    const origin = join(root, 'origem.git');
    const mine = join(root, 'meu', 'portal-api');
    const run = async (args: string[], cwd?: string) => {
      const ran = await runGit(git, ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd });
      expect(ran.code, ran.stderr).toBe(0);
      return ran;
    };
    const commit = async (file: string, text: string, message: string) => {
      await writeFile(join(mine, file), text);
      await run(['add', '-A'], mine);
      await run(['commit', '--quiet', '-m', message], mine);
    };
    await run(['init', '--quiet', '--bare', '-b', 'main', origin]);
    await mkdir(mine, { recursive: true });
    await run(['clone', '--quiet', origin, mine]);
    await commit('A.cs', 'main\n', 'main');
    await run(['push', '--quiet', 'origin', 'HEAD:main'], mine);
    // A develop do servidor anda à frente do que este computador tem.
    await commit('A.cs', 'dev\n', 'dev');
    await run(['push', '--quiet', 'origin', 'HEAD:develop'], mine);
    await run(['reset', '--quiet', '--hard', 'HEAD~1'], mine);
    await run(['update-ref', '-d', 'refs/remotes/origin/develop'], mine);

    const service = createReposService({ home: root, git: () => git });
    expect(await service.startBranch!({ path: mine, branch: 'feature/4521-limite', base: 'develop' })).toEqual({ result: 'checked-out' });
    expect((await run(['rev-parse', '--abbrev-ref', 'HEAD'], mine)).stdout.trim()).toBe('feature/4521-limite');
    expect(lf(await readFile(join(mine, 'A.cs'), 'utf8'))).toBe('dev\n');
    // De novo, já está nela.
    expect(await service.startBranch!({ path: mine, branch: 'feature/4521-limite', base: 'develop' })).toEqual({ result: 'checked-out' });

    // Arquivo mudado: a branch nasce, o checkout espera, e o arquivo continua como estava.
    await writeFile(join(mine, 'A.cs'), 'rascunho\n');
    expect(await service.startBranch!({ path: mine, branch: 'feature/4600-outra', base: 'develop' })).toEqual({ result: 'kept-changes' });
    expect((await run(['rev-parse', '--abbrev-ref', 'HEAD'], mine)).stdout.trim()).toBe('feature/4521-limite');
    expect(lf(await readFile(join(mine, 'A.cs'), 'utf8'))).toBe('rascunho\n');
    expect((await run(['rev-parse', 'feature/4600-outra'], mine)).stdout.trim()).toBe((await run(['rev-parse', 'origin/develop'], mine)).stdout.trim());
    await run(['checkout', '--quiet', '--', 'A.cs'], mine);

    // Uma branch que alguém já começou no servidor é continuada, com o que ela tem.
    await run(['checkout', '--quiet', '-b', 'tmp', 'origin/develop'], mine);
    await commit('B.cs', 'colega\n', 'colega');
    await run(['push', '--quiet', 'origin', 'HEAD:feature/4700-colega'], mine);
    await run(['checkout', '--quiet', 'feature/4521-limite'], mine);
    await run(['branch', '--quiet', '-D', 'tmp'], mine);
    expect(await service.startBranch!({ path: mine, branch: 'feature/4700-colega', base: 'develop' })).toEqual({ result: 'checked-out' });
    expect(lf(await readFile(join(mine, 'B.cs'), 'utf8'))).toBe('colega\n');
  });
});

describe('o trabalho na branch, os testes e o envio', () => {
  it('conta arquivos e o que falta enviar, roda os testes só com a branch aberta, revisa a branch local e envia', async () => {
    const git = findGit();
    if (!git) return;
    const root = await mkdtemp(join(tmpdir(), 'harness-work-'));
    const origin = join(root, 'origem.git');
    const mine = join(root, 'meu', 'portal-api');
    const run = async (args: string[], cwd?: string) => {
      const ran = await runGit(git, ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd });
      expect(ran.code, ran.stderr).toBe(0);
      return ran;
    };
    await run(['init', '--quiet', '--bare', '-b', 'main', origin]);
    await mkdir(mine, { recursive: true });
    await run(['clone', '--quiet', origin, mine]);
    await run(['config', 'user.name', 't'], mine);
    await run(['config', 'user.email', 't@t'], mine);
    await writeFile(join(mine, 'package.json'), JSON.stringify({ scripts: { test: 'node -e "process.exit(require(\'fs\').existsSync(\'quebra\') ? 1 : 0)"' } }));
    await run(['add', '-A'], mine);
    await run(['commit', '--quiet', '-m', 'base'], mine);
    await run(['push', '--quiet', 'origin', 'HEAD:develop'], mine);
    await run(['fetch', '--quiet', 'origin'], mine);
    await run(['checkout', '--quiet', '-b', 'feature/1'], mine);
    await writeFile(join(mine, 'A.cs'), 'a\n');
    await run(['add', '-A'], mine);
    await run(['commit', '--quiet', '-m', 'a'], mine);
    await writeFile(join(mine, 'B.cs'), 'rascunho\n');

    const service = createReposService({ home: root, git: () => git, worktrees: join(root, 'pastas') });
    // Um arquivo com commit (ainda não enviado) e um sem commit.
    expect(await service.branchWork!({ path: mine, branch: 'feature/1', base: 'develop' })).toEqual({ changedFiles: 2, unsent: 2 });

    // A revisão lê a branch deste computador, sem ela estar no servidor.
    const checkout = await service.reviewCheckout!({ path: mine, source: 'feature/1', target: 'develop', local: true });
    expect(checkout.files).toEqual(['A.cs']);

    // Os testes rodam no clone, com o comando do package.json.
    expect(await service.runTests!({ path: mine, branch: 'feature/1' })).toMatchObject({ status: 'passed', command: 'npm test' });
    await writeFile(join(mine, 'quebra'), 'x');
    expect((await service.runTests!({ path: mine, branch: 'feature/1' })).status).toBe('failed');
    expect(await service.runTests!({ path: mine, branch: 'outra' })).toEqual({ status: 'not-run', reason: 'not-checked-out' });

    // Enviar leva o commit; os arquivos sem commit ficam e são contados.
    expect(await service.pushBranch!({ path: mine, branch: 'feature/1' })).toEqual({ uncommitted: 2 });
    expect((await run(['ls-remote', origin, 'refs/heads/feature/1'])).stdout).toContain('refs/heads/feature/1');
    expect(await service.branchWork!({ path: mine, branch: 'feature/1', base: 'develop' })).toEqual({ changedFiles: 3, unsent: 2 });
  });
});

describe('a branch de release', () => {
  it('sai de produção e leva só os commits da tarefa, mesmo com outras tarefas em homologação e merges no meio', async () => {
    const git = findGit();
    if (!git) return;
    const root = await mkdtemp(join(tmpdir(), 'harness-release-'));
    const origin = join(root, 'origem.git');
    const mine = join(root, 'meu', 'portal-api');
    const run = async (args: string[], cwd?: string) => {
      const ran = await runGit(git, ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd });
      expect(ran.code, ran.stderr).toBe(0);
      return ran;
    };
    const commit = async (file: string, text: string, message: string) => {
      await writeFile(join(mine, file), text);
      await run(['add', '-A'], mine);
      await run(['commit', '--quiet', '-m', message], mine);
    };
    const merge = async (branch: string, into: string) => {
      await run(['checkout', '--quiet', into], mine);
      await run(['merge', '--quiet', '--no-ff', '--no-edit', branch], mine);
    };
    await run(['init', '--quiet', '--bare', '-b', 'main', origin]);
    await mkdir(mine, { recursive: true });
    await run(['clone', '--quiet', origin, mine]);
    await commit('app.txt', 'v1\n', 'produção');
    await run(['branch', 'develop'], mine);
    await run(['branch', 'homologation'], mine);

    // Tarefa B, de outra pessoa: entra em develop e homologação, não em produção.
    await run(['checkout', '--quiet', '-b', 'fix/b', 'develop'], mine);
    await commit('b.txt', 'b\n', 'B: relatório');
    await merge('fix/b', 'develop');
    await merge('fix/b', 'homologation');
    // Tarefa A: um commit, a develop trazida para dentro dela (com o de B), e outro commit.
    await run(['checkout', '--quiet', '-b', 'fix/a', 'main'], mine);
    await commit('a.txt', 'a1\n', 'A: limite');
    await run(['merge', '--quiet', '--no-ff', '--no-edit', 'develop'], mine);
    await commit('a.txt', 'a1\na2\n', 'A: texto do aviso');
    await merge('fix/a', 'develop');
    await merge('fix/a', 'homologation');
    // Tarefa C: só em homologação; e E, que mexe num arquivo que só C criou.
    await run(['checkout', '--quiet', '-b', 'fix/c', 'develop'], mine);
    await commit('c.txt', 'c\n', 'C: nova tela');
    await merge('fix/c', 'develop');
    await merge('fix/c', 'homologation');
    await run(['checkout', '--quiet', '-b', 'fix/e', 'develop'], mine);
    await commit('c.txt', 'c\ne\n', 'E: ajuste na tela de C');
    await run(['checkout', '--quiet', 'main'], mine);
    await run(['push', '--quiet', 'origin', 'main', 'develop', 'homologation', 'fix/a', 'fix/b', 'fix/c', 'fix/e'], mine);

    const service = createReposService({ home: root, git: () => git, worktrees: join(root, 'correcoes') });
    const built = await service.buildRelease!({
      path: mine,
      name: 'release/2026-11-30-2000',
      prod: 'main',
      hml: 'homologation',
      base: 'develop',
      tasks: [{ taskId: 't-a', branch: 'fix/a' }],
    });
    expect(built.pushed).toBe(true);
    expect(built.conflict).toBeUndefined();
    const headOfA = (await run(['rev-parse', 'fix/a'], origin)).stdout.trim();
    expect(built.picked).toEqual([{ taskId: 't-a', commits: [expect.objectContaining({ subject: 'A: limite' }), expect.objectContaining({ subject: 'A: texto do aviso' })], head: headOfA }]);
    // O commit guardado é a ponta da branch de release no servidor.
    expect(built.commit).toBe((await run(['rev-parse', 'release/2026-11-30-2000'], origin)).stdout.trim());
    expect(built.leftOut.map((each) => each.subject).sort()).toEqual(['B: relatório', 'C: nova tela']);
    // No servidor: produção + A, e nada de B nem de C.
    const files = (await run(['ls-tree', '--name-only', 'release/2026-11-30-2000'], origin)).stdout.split('\n').filter(Boolean).sort();
    expect(files).toEqual(['a.txt', 'app.txt']);
    expect((await run(['show', 'release/2026-11-30-2000:a.txt'], origin)).stdout).toBe('a1\na2\n');
    // O clone da pessoa não saiu de onde estava.
    expect((await run(['rev-parse', '--abbrev-ref', 'HEAD'], mine)).stdout.trim()).toBe('main');

    // Montar de novo começa do zero, a partir de produção como está agora.
    const again = await service.buildRelease!({ path: mine, name: 'release/2026-11-30-2000', prod: 'main', hml: 'homologation', base: 'develop', tasks: [{ taskId: 't-a', branch: 'fix/a' }] });
    expect(again.picked[0]?.commits).toHaveLength(2);

    // A tarefa recebe outro commit depois do agendamento: montada de novo com a ponta guardada, ele fica de fora.
    await run(['checkout', '--quiet', 'fix/a'], mine);
    await commit('a.txt', 'a1\na2\na3\n', 'A: depois do agendamento');
    await run(['checkout', '--quiet', 'main'], mine);
    await run(['push', '--quiet', 'origin', 'fix/a'], mine);
    const pinned = await service.buildRelease!({ path: mine, name: 'release/2026-11-30-2000', prod: 'main', hml: 'homologation', base: 'develop', tasks: [{ taskId: 't-a', branch: 'fix/a', head: headOfA }] });
    expect(pinned.picked[0]).toMatchObject({ head: headOfA, commits: [{ subject: 'A: limite' }, { subject: 'A: texto do aviso' }] });
    expect((await run(['show', 'release/2026-11-30-2000:a.txt'], origin)).stdout).toBe('a1\na2\n');
    // Sem a ponta guardada, a montagem pega a branch como está agora (com o commit novo).
    const fresh = await service.buildRelease!({ path: mine, name: 'release/2026-11-30-2200', prod: 'main', hml: 'homologation', base: 'develop', tasks: [{ taskId: 't-a', branch: 'fix/a' }] });
    expect(fresh.picked[0]?.head).toBe((await run(['rev-parse', 'fix/a'], origin)).stdout.trim());
    expect(fresh.picked[0]?.head).not.toBe(headOfA);

    // E depende de C, que não está em produção: não entra limpo, e nada é enviado.
    const conflicted = await service.buildRelease!({ path: mine, name: 'release/2026-11-30-2100', prod: 'main', hml: 'homologation', base: 'develop', tasks: [{ taskId: 't-e', branch: 'fix/e' }] });
    expect(conflicted).toMatchObject({ pushed: false, conflict: { taskId: 't-e', commit: { subject: 'E: ajuste na tela de C' }, files: ['c.txt'] } });
    expect((await runGit(git, ['rev-parse', '--verify', '--quiet', 'refs/heads/release/2026-11-30-2100'], { cwd: origin })).code).not.toBe(0);
    // O Git no Windows é bem mais lento para criar tantos commits e worktrees.
  }, 120_000);
});

describe('a reversão de uma Subida', () => {
  it('desfaz o merge da Subida numa branch nova a partir de produção, sem mexer na pasta da pessoa', async () => {
    const git = findGit();
    if (!git) return;
    const root = await mkdtemp(join(tmpdir(), 'harness-revert-'));
    const origin = join(root, 'origem.git');
    const mine = join(root, 'meu', 'portal-api');
    const run = async (args: string[], cwd?: string) => {
      const ran = await runGit(git, ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd });
      expect(ran.code, ran.stderr).toBe(0);
      return ran;
    };
    await run(['init', '--quiet', '--bare', '-b', 'main', origin]);
    await mkdir(mine, { recursive: true });
    await run(['clone', '--quiet', origin, mine]);
    await writeFile(join(mine, 'app.txt'), 'v1\n');
    await run(['add', '-A'], mine);
    await run(['commit', '--quiet', '-m', 'produção'], mine);
    await run(['checkout', '--quiet', '-b', 'release/x'], mine);
    await writeFile(join(mine, 'app.txt'), 'v2\n');
    await run(['commit', '--quiet', '-am', 'subida'], mine);
    await run(['checkout', '--quiet', 'main'], mine);
    await run(['merge', '--quiet', '--no-ff', '--no-edit', 'release/x'], mine);
    await run(['push', '--quiet', 'origin', 'main'], mine);
    const merged = (await run(['rev-parse', 'HEAD'], mine)).stdout.trim();

    const service = createReposService({ home: root, git: () => git, worktrees: join(root, 'pastas') });
    await service.prepareRevert!({ path: mine, base: 'main', commit: merged, branch: 'revert/x', message: 'Reverte a release/x (mharness)' });

    const shown = await run(['show', 'revert/x:app.txt'], origin);
    expect(shown.stdout).toBe('v1\n');
    expect((await run(['log', '-1', '--format=%s', 'revert/x'], origin)).stdout.trim()).toBe('Reverte a release/x (mharness)');
    // A pasta da pessoa continua onde estava, e a pasta de trabalho temporária sumiu.
    expect((await run(['rev-parse', '--abbrev-ref', 'HEAD'], mine)).stdout.trim()).toBe('main');
    expect((await run(['worktree', 'list'], mine)).stdout.trim().split('\n')).toHaveLength(1);
  }, 60_000);
});

describe('"explica pra mim": o que um commit ou um pull request muda', () => {
  it('lê um commit (até um que só está no servidor) e um pull request, sem criar pastas nem mudar a branch aberta', async () => {
    const git = findGit();
    if (!git) return;
    const root = await mkdtemp(join(tmpdir(), 'harness-explica-'));
    const origin = join(root, 'origem.git');
    const mine = join(root, 'meu', 'portal-api');
    const colleague = join(root, 'colega', 'portal-api');
    const run = async (args: string[], cwd?: string) => {
      const ran = await runGit(git, ['-c', 'user.name=Ana', '-c', 'user.email=ana@t', ...args], { cwd });
      expect(ran.code, ran.stderr).toBe(0);
      return ran;
    };
    const commit = async (where: string, file: string, text: string, message: string) => {
      await writeFile(join(where, file), text);
      await run(['add', '-A'], where);
      await run(['commit', '--quiet', '-m', message], where);
      return (await run(['rev-parse', 'HEAD'], where)).stdout.trim();
    };
    await run(['init', '--quiet', '--bare', '-b', 'main', origin]);
    await mkdir(mine, { recursive: true });
    await run(['clone', '--quiet', origin, mine]);
    const first = await commit(mine, 'Limites.cs', 'decimal Noturno = 1000m;\n', 'primeiro');
    await run(['push', '--quiet', 'origin', 'HEAD:develop'], mine);
    const limit = await commit(mine, 'Limites.cs', 'decimal Noturno = 2000m;\n', 'Sobe o limite noturno\n\nPedido do cliente.');

    // Um colega envia uma branch que este clone ainda não viu.
    await mkdir(colleague, { recursive: true });
    await run(['clone', '--quiet', '-b', 'develop', origin, colleague]);
    await run(['checkout', '--quiet', '-b', 'feature/77'], colleague);
    const theirs = await commit(colleague, 'Pix.cs', 'bool Ligado = true;\n', 'Liga o Pix');
    await run(['push', '--quiet', 'origin', 'HEAD:feature/77'], colleague);

    const service = createReposService({ home: root, git: () => git, worktrees: join(root, 'pastas') });
    const own = await service.changeDiff!({ path: mine, commit: limit });
    expect(own).toMatchObject({ author: 'Ana', files: ['Limites.cs'], truncated: false });
    expect(lf(own.message ?? '')).toBe('Sobe o limite noturno\n\nPedido do cliente.');
    expect(own.diff).toContain('+decimal Noturno = 2000m;');
    expect((await service.changeDiff!({ path: mine, commit: first })).files).toEqual(['Limites.cs']);

    const remote = await service.changeDiff!({ path: mine, commit: theirs });
    expect(remote.files).toEqual(['Pix.cs']);

    const pr = await service.changeDiff!({ path: mine, source: 'feature/77', target: 'develop' });
    expect(pr.files).toEqual(['Pix.cs']);
    expect(pr.message).toBeUndefined();

    await expect(service.changeDiff!({ path: mine, commit: '--output=x' })).rejects.toMatchObject({ kind: 'unexpected' });
    await expect(service.changeDiff!({ path: mine, commit: 'deadbeefdeadbeef' })).rejects.toMatchObject({ kind: 'no-base' });
    expect((await run(['rev-parse', '--abbrev-ref', 'HEAD'], mine)).stdout.trim()).toBe('main');
  }, 30_000);
});

describe('os commits que uma Subida levou', () => {
  it('lê os commits do merge da Subida, com os arquivos, e o próprio commit de um squash', async () => {
    const git = findGit();
    if (!git) return;
    const root = await mkdtemp(join(tmpdir(), 'harness-changes-'));
    const origin = join(root, 'origem.git');
    const mine = join(root, 'meu', 'portal-api');
    const other = join(root, 'outro', 'portal-api');
    const run = async (args: string[], cwd?: string) => {
      const ran = await runGit(git, ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd });
      expect(ran.code, ran.stderr).toBe(0);
      return ran;
    };
    await run(['init', '--quiet', '--bare', '-b', 'main', origin]);
    await mkdir(mine, { recursive: true });
    await run(['clone', '--quiet', origin, mine]);
    await writeFile(join(mine, 'app.txt'), 'v1\n');
    await run(['add', '-A'], mine);
    await run(['commit', '--quiet', '-m', 'produção'], mine);
    await run(['push', '--quiet', 'origin', 'main'], mine);
    // O clone da pessoa fica para trás: o merge só existe no servidor.
    await mkdir(other, { recursive: true });
    await run(['clone', '--quiet', origin, other]);
    await run(['checkout', '--quiet', '-b', 'release/x'], mine);
    await mkdir(join(mine, 'src'), { recursive: true });
    await writeFile(join(mine, 'src', 'Juros.cs'), 'a\nb\n');
    await run(['add', '-A'], mine);
    await run(['commit', '--quiet', '-m', 'Juros novos'], mine);
    await writeFile(join(mine, 'app.txt'), 'v2\n');
    await run(['commit', '--quiet', '-am', 'Texto novo'], mine);
    await run(['checkout', '--quiet', 'main'], mine);
    await run(['merge', '--quiet', '--no-ff', '--no-edit', 'release/x'], mine);
    await run(['push', '--quiet', 'origin', 'main'], mine);
    const merged = (await run(['rev-parse', 'HEAD'], mine)).stdout.trim();

    const service = createReposService({ home: root, git: () => git, worktrees: join(root, 'pastas') });
    const changes = await service.releaseChanges!({ path: other, base: 'main', commit: merged });
    expect(changes.map((each) => each.subject)).toEqual(['Juros novos', 'Texto novo']);
    expect(changes[0]!.files).toEqual([{ path: 'src/Juros.cs', added: 2, removed: 0 }]);
    expect(changes[1]!.files).toEqual([{ path: 'app.txt', added: 1, removed: 1 }]);

    const squash = (await run(['rev-parse', 'HEAD^2'], mine)).stdout.trim();
    expect((await service.releaseChanges!({ path: mine, base: 'main', commit: squash })).map((each) => each.subject)).toEqual(['Texto novo']);
  }, 60_000);
});
