import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, stat, symlink, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, isAbsolute, join, resolve, sep } from 'node:path';
import { CloneError, FixError } from '@shared/application/ports';
import type { FoundRepository, ReleaseBuildResult, ReposService } from '@shared/application/ports';
import type { CommitRef } from '@shared/domain/model';
import type { SessionCommit } from '@shared/domain/vscode/sessions';
import { sameRepository } from '@shared/domain/connections/azure-urls';
import { authHeader, runGit } from './git';
import { branchOf, gitDirOf, originOf } from '@shared/domain/delivery/git-files';
import { parseNumstatLog } from '@shared/domain/delivery/diagnosis';
import { bumpManifest } from '@shared/domain/delivery/dependencies';
import { trimDiff } from '@shared/domain/review/pr-review';
import { testCommandSuggestions } from '@shared/domain/quality/test-command';
import type { TestFolder } from '@shared/domain/quality/test-command';
import { countBugFixes, parseNumstat } from '@shared/domain/delivery/risk';
import { parseHeatLog } from '@shared/domain/delivery/hotspots';
import { parseCommitLog } from '@shared/domain/tasks/task-board';
import { DB_SCRIPT_CHARS, MANIFESTS_MAX, databaseFiles, isManifest } from '@shared/domain/delivery/release-contents';
import type { ManifestPair } from '@shared/domain/delivery/release-contents';
import { quickTestCommand } from '@shared/domain/quality/quick-tests';
import { safeTestPath } from '@shared/domain/quality/acceptance';
import { changedLines, planDefects } from '@shared/domain/quality/defects';
import { codeFolders, nodeCommands, nodeRunner, pipelineFiles, readmeSummary, stacksOf, usualCommands } from '@shared/domain/brain/repo-facts';

/**
 * Acha os clones neste computador: na pasta que a pessoa indicou em
 * Ajustes › Administração, ou então nos lugares onde as pessoas costumam
 * guardá-los. Só alguns níveis abaixo e por alguns segundos: um disco inteiro
 * não é vasculhado. O Git em si não é preciso; os arquivos dele são lidos direto.
 */

/** Pastas que nunca têm clones que valha a pena achar, e podem ser enormes. */
const SKIP = new Set(['node_modules', 'bin', 'obj', 'dist', 'build', 'out', 'target', 'packages', 'vendor', 'appdata', '$recycle.bin', 'windows', 'program files', 'program files (x86)']);

export interface ReposOptions {
  /** A pasta da própria pessoa. */
  home?: string;
  platform?: NodeJS.Platform;
  /** Quantos níveis abaixo de uma pasta procurar. */
  depth?: number;
  /** Quanto tempo uma busca pode levar, no total. */
  timeLimitMs?: number;
  /** Quantas pastas uma busca pode abrir, no total. */
  folderLimit?: number;
  /** O Git deste computador, para clonar; null quando não há. */
  git?: () => string | null;
  /** O cabeçalho Authorization para o Azure Repos (o login da pessoa ou o token pessoal), ou nada: o git usa o que já tem. */
  authorization?: (signal?: AbortSignal) => Promise<string | undefined>;
  /** O proxy de Administração, quando há um. */
  proxy?: () => string | undefined;
  /** Onde ficam as pastas das correções (worktrees do Git), fora dos clones da pessoa. */
  worktrees?: string;
  /** Abre pastas no editor da pessoa. */
  openEditor?: (paths: string[]) => Promise<'vscode' | 'folder'>;
  /** Quanto os testes de um repositório podem levar. */
  testTimeoutMs?: number;
}

/** Os scripts de banco lidos por Subida, e quanto de cada um: o bastante para a IA sugerir a volta. */
const SCRIPTS_MAX = 20;
const SCRIPT_CHARS = DB_SCRIPT_CHARS;
/** "Explica pra mim": o diff que vai para a IA, menor que o da revisão (a resposta é curta e vai sem ferramentas). */
const EXPLAIN_DIFF_CHARS = 60_000;

/** Quantas linhas do fim da saída dos testes ficam guardadas. */
const TEST_OUTPUT_LINES = 60;

/** Como o repositório se testa, pelo que está na raiz dele; null quando não dá para saber. */
export async function testCommandIn(path: string, platform: NodeJS.Platform = process.platform): Promise<string | null> {
  const names = new Set(await readdir(path).catch(() => [] as string[]));
  if (names.has('package.json')) {
    const scripts = (JSON.parse(await readFile(join(path, 'package.json'), 'utf8').catch(() => '{}')) as { scripts?: Record<string, string> }).scripts ?? {};
    const test = scripts['test'];
    // O "test" que o npm init deixa só falha: não é um teste.
    if (test && !/no test specified/.test(test)) return names.has('pnpm-lock.yaml') ? 'pnpm test' : names.has('yarn.lock') ? 'yarn test' : 'npm test';
  }
  if ([...names].some((name) => /\.(sln|csproj)$/i.test(name))) return 'dotnet test';
  if (names.has('pom.xml')) return 'mvn -q test';
  if (names.has('gradlew') || names.has('gradlew.bat')) return platform === 'win32' ? 'gradlew.bat test' : './gradlew test';
  if (names.has('build.gradle') || names.has('build.gradle.kts')) return 'gradle test';
  if (names.has('go.mod')) return 'go test ./...';
  if (names.has('pytest.ini') || names.has('pyproject.toml') || names.has('setup.cfg')) return 'python -m pytest -q';
  return null;
}

/** Roda um comando como a pessoa rodaria no terminal, na pasta dada, guardando só o fim da saída. */
function runShell(command: string, cwd: string, signal: AbortSignal | undefined, timeoutMs: number): Promise<{ code: number | null; output: string; timedOut: boolean }> {
  return new Promise((resolve) => {
    const child = spawn(command, { cwd, shell: true, windowsHide: true, env: { ...process.env, CI: 'true' } });
    let output = '';
    let timedOut = false;
    const keep = (chunk: Buffer): void => {
      output = (output + chunk.toString('utf8')).slice(-64_000);
    };
    child.stdout?.on('data', keep);
    child.stderr?.on('data', keep);
    const stop = (): void => {
      child.kill();
    };
    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, timeoutMs);
    signal?.addEventListener('abort', stop, { once: true });
    child.once('error', (error) => {
      clearTimeout(timer);
      resolve({ code: 1, output: `${output}\n${error.message}`, timedOut });
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      resolve({ code, output, timedOut });
    });
  });
}

/** O que o Git disse, do jeito que a tela sabe dizer. O texto dele não sai do computador inteiro: só o começo, para o diagnóstico. */
export function cloneProblem(stderr: string): CloneError {
  const said = stderr.trim().split(/\r?\n/).slice(-2).join(' ').slice(0, 300);
  if (/authentication failed|could not read username|terminal prompts disabled|\b40[13]\b|access denied|not authorized/i.test(stderr)) return new CloneError('auth', said);
  if (/could not resolve host|unable to access|timed out|proxy|connection (refused|reset)|ssl|certificate/i.test(stderr)) return new CloneError('offline', said);
  return new CloneError('unexpected', said);
}

/** O que o Git disse ao falar com o servidor, numa correção. */
export function fixProblem(stderr: string, otherwise: 'no-base' | 'push-failed'): FixError {
  const said = stderr.trim().split(/\r?\n/).slice(-2).join(' ').slice(0, 300);
  if (/could not resolve host|unable to access|timed out|connection (refused|reset)/i.test(stderr)) return new FixError('offline', said);
  if (otherwise === 'no-base' && !/couldn't find remote ref|not our ref|invalid refspec/i.test(stderr)) return new FixError('unexpected', said);
  return new FixError(otherwise, said);
}

/**
 * Dois remotes que são a mesma pasta neste computador. No Windows, o Git guarda
 * o caminho com barras dobradas no config, e letras maiúsculas e minúsculas
 * não fazem diferença.
 */
export function sameLocalRemote(a: string, b: string, platform: NodeJS.Platform = process.platform): boolean {
  const plain = (path: string): string => {
    const slashes = path.replace(/\\+/g, '/').replace(/\/+$/, '');
    return platform === 'win32' ? slashes.toLowerCase() : slashes;
  };
  return a === b || plain(a) === plain(b);
}

/** Onde as pessoas costumam guardar os clones. Só os lugares que existem são vasculhados. */
export function usualPlaces(home: string, platform: NodeJS.Platform): string[] {
  const inHome = ['source/repos', 'source', 'repos', 'git', 'src', 'dev', 'projects', 'Projetos', 'code', 'Documents/GitHub'].map((path) => join(home, path));
  return platform === 'win32' ? [...inHome, 'C:\\src', 'C:\\dev', 'C:\\git', 'C:\\repos', 'C:\\projetos', 'D:\\src', 'D:\\repos', 'D:\\git'] : inHome;
}

const isFolder = (path: string): Promise<boolean> => stat(path).then((found) => found.isDirectory(), () => false);

/** O que os próprios arquivos de um clone dizem, ou null quando a pasta não é um clone com remote. */
async function readClone(folder: string): Promise<FoundRepository | null> {
  const dotGit = join(folder, '.git');
  const found = await stat(dotGit).catch(() => null);
  if (!found) return null;

  let gitDir = dotGit;
  if (found.isFile()) {
    // Um worktree ou um submódulo: o arquivo .git diz onde está a pasta de verdade.
    const pointed = gitDirOf(await readFile(dotGit, 'utf8').catch(() => ''));
    if (!pointed) return null;
    gitDir = isAbsolute(pointed) ? pointed : resolve(folder, pointed);
  }
  // Um worktree divide a config com o clone de onde veio.
  const common = await readFile(join(gitDir, 'commondir'), 'utf8').then(
    (text) => resolve(gitDir, text.trim()),
    () => gitDir,
  );

  const remoteUrl = originOf(await readFile(join(common, 'config'), 'utf8').catch(() => ''));
  if (!remoteUrl) return null;
  const branch = branchOf(await readFile(join(gitDir, 'HEAD'), 'utf8').catch(() => ''));
  // A última vez que veio código do servidor: quando o FETCH_HEAD foi gravado.
  const fetched = (await stat(join(common, 'FETCH_HEAD')).catch(() => null)) ?? (await stat(join(gitDir, 'FETCH_HEAD')).catch(() => null));
  return {
    path: folder,
    remoteUrl,
    ...(branch ? { branch } : {}),
    ...(fetched ? { fetchedAt: fetched.mtime.toISOString() } : {}),
  };
}

/**
 * As dependências já instaladas no clone da pessoa (node_modules), ligadas na
 * pasta à parte: sem isso, os testes de um projeto Node não rodam ali. Outras
 * linguagens (dotnet, maven, go) baixam o que falta sozinhas.
 */
async function linkDependencies(from: string, to: string): Promise<void> {
  for (const name of ['node_modules']) {
    const source = join(from, name);
    const target = join(to, name);
    if (!(await stat(source).then((info) => info.isDirectory(), () => false))) continue;
    if (await stat(target).then(() => true, () => false)) continue;
    await symlink(source, target, process.platform === 'win32' ? 'junction' : 'dir').catch(() => undefined);
  }
}

export function createReposService(options: ReposOptions = {}): ReposService {
  const home = options.home ?? homedir();
  const platform = options.platform ?? process.platform;
  const maxDepth = options.depth ?? 3;
  const timeLimitMs = options.timeLimitMs ?? 5000;
  const folderLimit = options.folderLimit ?? 5000;
  /** O token no cabeçalho e o proxy, para o que fala com o servidor. Nunca na URL nem no .git/config. */
  const remoteConfig = async (signal?: AbortSignal): Promise<Record<string, string>> => {
    const authorization = await options.authorization?.(signal);
    const proxy = options.proxy?.();
    return { ...(authorization ? authHeader(authorization) : {}), ...(proxy ? { 'http.proxy': proxy } : {}) };
  };

  /** Uma pasta à parte, solta (sem branch), em `start`: para ensaiar sem mexer no clone da pessoa. Uma de antes, com o mesmo nome, é refeita. */
  const scratchWorktree = async (git: string, path: string, name: string, start: string, signal?: AbortSignal): Promise<string> => {
    const folder = join(options.worktrees ?? join(home, '.maestro', 'worktrees'), `${basename(path)}-${name.replace(/[^\w.-]+/g, '-')}`);
    if (await stat(folder).then(() => true, () => false)) await runGit(git, ['worktree', 'remove', '--force', folder], { cwd: path, signal });
    await runGit(git, ['worktree', 'prune'], { cwd: path, signal });
    await mkdir(join(folder, '..'), { recursive: true });
    const added = await runGit(git, ['worktree', 'add', '--quiet', '--detach', folder, start], { cwd: path, signal, timeoutMs: 10 * 60_000 });
    if (added.code !== 0) throw new FixError('unexpected', added.stderr.trim().slice(0, 300));
    await linkDependencies(path, folder);
    return folder;
  };
  const removeWorktree = async (git: string, path: string, folder: string): Promise<void> => {
    // O elo para as dependências da pessoa sai antes: apagar a pasta nunca pode chegar ao node_modules dela.
    const link = join(folder, 'node_modules');
    if (await lstat(link).then((info) => info.isSymbolicLink(), () => false)) await unlink(link).catch(() => undefined);
    await runGit(git, ['worktree', 'remove', '--force', folder], { cwd: path }).catch(() => undefined);
    await runGit(git, ['worktree', 'prune'], { cwd: path }).catch(() => undefined);
  };
  /** Os testes numa pasta à parte: o comando da pessoa, ou o que o repositório usa. */
  const testsIn = async (folder: string, path: string, command: string | undefined, signal?: AbortSignal) => {
    const chosen = command?.trim() || (await testCommandIn(folder, platform)) || (await testCommandIn(path, platform));
    if (!chosen) return { status: 'not-run' as const, reason: 'no-command' as const };
    const startedAt = Date.now();
    const ran = await runShell(chosen, folder, signal, options.testTimeoutMs ?? 10 * 60_000);
    const seconds = Math.round((Date.now() - startedAt) / 1000);
    const output = ran.output.split(/\r?\n/).filter((line) => line.trim()).slice(-TEST_OUTPUT_LINES);
    if (ran.timedOut) return { status: 'not-run' as const, reason: 'timeout' as const, command: chosen, output, seconds };
    return { status: ran.code === 0 ? ('passed' as const) : ('failed' as const), command: chosen, output, seconds };
  };

  return {
    async find({ folder }) {
      const candidates = folder ? [folder] : usualPlaces(home, platform);
      const searched: string[] = [];
      for (const candidate of candidates) if (await isFolder(candidate)) searched.push(candidate);

      const giveUpAt = Date.now() + timeLimitMs;
      let opened = 0;
      const found: FoundRepository[] = [];
      const seen = new Set<string>();

      // Primeiro em largura, para que o limite de tempo corte as pastas mais fundas, não lugares inteiros.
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
            // Nada que valha a pena achar dentro de um clone.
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

    async clone({ remoteUrl, name, project, folder, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new CloneError('git-missing');
      // Onde clonar: a pasta escolhida, o primeiro lugar de sempre que existe, ou source\repos.
      let base = folder;
      if (!base) {
        for (const candidate of usualPlaces(home, platform)) {
          if (await isFolder(candidate)) {
            base = candidate;
            break;
          }
        }
      }
      base ??= join(home, 'source', 'repos');
      await mkdir(base, { recursive: true });

      // Uma pasta com o mesmo nome que já é este repositório é só reconhecida; uma que é outra coisa fica como está.
      const same = (there: FoundRepository | null): there is FoundRepository =>
        Boolean(there && (sameLocalRemote(there.remoteUrl, remoteUrl, platform) || sameRepository(there.remoteUrl, remoteUrl)));
      let target = join(base, name);
      if (await isFolder(target)) {
        const there = await readClone(target);
        if (same(there)) return there;
        target = join(base, project, name);
        if (await isFolder(target)) {
          const inProject = await readClone(target);
          if (same(inProject)) return inProject;
          throw new CloneError('exists', target);
        }
        await mkdir(join(base, project), { recursive: true });
      }

      const ran = await runGit(git, ['clone', '--quiet', remoteUrl, target], {
        signal,
        timeoutMs: 30 * 60_000,
        config: await remoteConfig(signal),
      }).catch((error: unknown) => {
        throw new CloneError('unexpected', String((error as Error)?.message ?? error).slice(0, 300));
      });
      if (ran.code !== 0) throw cloneProblem(ran.stderr);
      const cloned = await readClone(target);
      if (!cloned) throw new CloneError('unexpected', 'the clone has no origin');
      return cloned;
    },

    async prepareFix({ path, base, branch, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const remote = await remoteConfig(signal);
      // A base como está no servidor agora, não como estava no último pull da pessoa.
      const fetched = await runGit(git, ['fetch', '--quiet', 'origin', base], { cwd: path, signal, timeoutMs: 10 * 60_000, config: remote });
      if (fetched.code !== 0) throw fixProblem(fetched.stderr, 'no-base');
      const folder = join(options.worktrees ?? join(home, '.maestro', 'worktrees'), `${basename(path)}-${branch.replace(/[^\w.-]+/g, '-')}`);
      // Uma pasta de antes, para esta mesma branch, é continuada: o que a IA já mudou nela fica.
      if (await stat(join(folder, '.git')).then(() => true, () => false)) return { worktree: folder };
      await mkdir(join(folder, '..'), { recursive: true });
      const added = await runGit(git, ['worktree', 'add', '--quiet', '--no-track', '-B', branch, folder, `origin/${base}`], { cwd: path, signal });
      if (added.code !== 0) throw new FixError('unexpected', added.stderr.trim().slice(0, 300));
      return { worktree: folder };
    },

    async commitFile({ path, base, branch, file, message, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      // Só um arquivo na raiz ou numa pasta do repositório: nunca fora dele.
      const relativePath = file.path.replace(/\\/g, '/').replace(/^\/+/, '');
      if (!relativePath || relativePath.split('/').some((part) => part === '..' || part === '.git')) throw new FixError('unexpected', 'bad path');
      const inRepo = async (cwd: string, args: string[], config: Record<string, string> = {}) => runGit(git, args, { cwd, signal, config, timeoutMs: 10 * 60_000 });
      const fetched = await inRepo(path, ['fetch', '--quiet', 'origin', `+refs/heads/${base}:refs/remotes/origin/${base}`], await remoteConfig(signal));
      if (fetched.code !== 0) throw fixProblem(fetched.stderr, 'no-base');
      const folder = join(options.worktrees ?? join(home, '.maestro', 'worktrees'), `${basename(path)}-${branch.replace(/[^\w.-]+/g, '-')}`);
      if (await stat(folder).then(() => true, () => false)) await inRepo(path, ['worktree', 'remove', '--force', folder]);
      await inRepo(path, ['worktree', 'prune']);
      await mkdir(join(folder, '..'), { recursive: true });
      const added = await inRepo(path, ['worktree', 'add', '--quiet', '--no-track', '-B', branch, folder, `origin/${base}`]);
      if (added.code !== 0) throw new FixError('unexpected', added.stderr.trim().slice(0, 300));
      try {
        const target = join(folder, ...relativePath.split('/'));
        await mkdir(join(target, '..'), { recursive: true });
        await writeFile(target, file.content, 'utf8');
        const named = (await inRepo(folder, ['config', 'user.email'])).stdout.trim();
        const identity: Record<string, string> = named ? {} : { 'user.name': 'Maestro', 'user.email': 'maestro@localhost' };
        await inRepo(folder, ['add', '--', relativePath]);
        const staged = await inRepo(folder, ['diff', '--cached', '--quiet']);
        if (staged.code === 0) return { changed: false };
        const committed = await inRepo(folder, ['commit', '--quiet', '-m', message], identity);
        if (committed.code !== 0) throw new FixError('unexpected', committed.stderr.trim().slice(0, 300));
        const pushed = await inRepo(folder, ['push', '--quiet', '--force-with-lease', 'origin', `HEAD:refs/heads/${branch}`], await remoteConfig(signal));
        if (pushed.code !== 0) throw fixProblem(pushed.stderr, 'push-failed');
        return { changed: true };
      } finally {
        await inRepo(path, ['worktree', 'remove', '--force', folder]).catch(() => undefined);
      }
    },

    async readFile({ path, file }) {
      const relativePath = file.replace(/\\/g, '/').replace(/^\/+/, '');
      if (!relativePath || relativePath.split('/').some((part) => part === '..' || part === '.git')) return null;
      try {
        const text = await readFile(join(path, ...relativePath.split('/')), 'utf8');
        return text.slice(0, 100_000);
      } catch {
        return null;
      }
    },

    async prepareRevert({ path, base, commit, branch, message, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const inRepo = async (cwd: string, args: string[], config: Record<string, string> = {}) => runGit(git, args, { cwd, signal, config, timeoutMs: 10 * 60_000 });
      const fetched = await inRepo(path, ['fetch', '--quiet', 'origin', `+refs/heads/${base}:refs/remotes/origin/${base}`], await remoteConfig(signal));
      if (fetched.code !== 0) throw fixProblem(fetched.stderr, 'no-base');
      const folder = join(options.worktrees ?? join(home, '.maestro', 'worktrees'), `${basename(path)}-${branch.replace(/[^\w.-]+/g, '-')}`);
      if (await stat(folder).then(() => true, () => false)) await inRepo(path, ['worktree', 'remove', '--force', folder]);
      await inRepo(path, ['worktree', 'prune']);
      await mkdir(join(folder, '..'), { recursive: true });
      const added = await inRepo(path, ['worktree', 'add', '--quiet', '--no-track', '-B', branch, folder, `origin/${base}`]);
      if (added.code !== 0) throw new FixError('unexpected', added.stderr.trim().slice(0, 300));
      try {
        const named = (await inRepo(folder, ['config', 'user.email'])).stdout.trim();
        const identity: Record<string, string> = named ? {} : { 'user.name': 'Maestro', 'user.email': 'maestro@localhost' };
        // Um merge (o pull request da Subida) é desfeito pelo lado de produção: -m 1.
        const parents = (await inRepo(folder, ['rev-list', '--parents', '-n', '1', commit])).stdout.trim().split(/\s+/).length - 1;
        const reverted = await inRepo(folder, ['revert', '--no-edit', ...(parents > 1 ? ['-m', '1'] : []), commit], identity);
        if (reverted.code !== 0) {
          await inRepo(folder, ['revert', '--abort']);
          throw new FixError('unexpected', reverted.stderr.trim().slice(0, 300));
        }
        await inRepo(folder, ['commit', '--amend', '--quiet', '-m', message], identity);
        const pushed = await inRepo(folder, ['push', '--quiet', '--force-with-lease', 'origin', `HEAD:refs/heads/${branch}`], await remoteConfig(signal));
        if (pushed.code !== 0) throw fixProblem(pushed.stderr, 'push-failed');
      } finally {
        await inRepo(path, ['worktree', 'remove', '--force', folder]).catch(() => undefined);
      }
    },

    async releaseChanges({ path, base, commit, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const inRepo = async (args: string[], config: Record<string, string> = {}) => runGit(git, args, { cwd: path, signal, config, timeoutMs: 5 * 60_000 });
      // O merge pode não estar neste clone ainda: traz produção do servidor (só lê, nada muda no clone da pessoa).
      const known = await inRepo(['cat-file', '-e', `${commit}^{commit}`]);
      if (known.code !== 0) {
        const fetched = await inRepo(['fetch', '--quiet', 'origin', `+refs/heads/${base}:refs/remotes/origin/${base}`], await remoteConfig(signal));
        if (fetched.code !== 0) throw fixProblem(fetched.stderr, 'no-base');
      }
      const parents = (await inRepo(['rev-list', '--parents', '-n', '1', commit])).stdout.trim().split(/\s+/).length - 1;
      // Um merge: os commits que ele trouxe (os da branch de release). Um squash: ele mesmo.
      const range = parents > 1 ? [`${commit}^1..${commit}`, '--no-merges'] : ['-1', commit];
      const logged = await inRepo(['log', '--numstat', '--format=%x1e%H%x1f%s', '-n', '200', ...range]);
      if (logged.code !== 0) throw new FixError('unexpected', logged.stderr.trim().slice(0, 300));
      return parseNumstatLog(logged.stdout);
    },

    async publishFix({ worktree, branch, message, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const run = async (args: string[], config: Record<string, string> = {}) => runGit(git, args, { cwd: worktree, signal, config, timeoutMs: 10 * 60_000 });
      const added = await run(['add', '-A']);
      if (added.code !== 0) throw new FixError('unexpected', added.stderr.trim().slice(0, 300));
      const listed = await run(['diff', '--cached', '--name-only']);
      const changedFiles = listed.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      if (changedFiles.length === 0) return { changedFiles };
      // O commit é da pessoa, com o nome que o Git dela já usa; sem um, o do app.
      const named = (await run(['config', 'user.email'])).stdout.trim();
      const identity: Record<string, string> = named ? {} : { 'user.name': 'Maestro', 'user.email': 'maestro@localhost' };
      const committed = await run(['commit', '--quiet', '--no-verify', '-m', message], identity);
      if (committed.code !== 0) throw new FixError('unexpected', committed.stderr.trim().slice(0, 300));
      const pushed = await run(['push', '--quiet', '-u', 'origin', `HEAD:refs/heads/${branch}`], await remoteConfig(signal));
      if (pushed.code !== 0) throw fixProblem(pushed.stderr, 'push-failed');
      return { changedFiles };
    },

    async branchFreshness({ path, branch, base, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const inRepo = async (args: string[], config: Record<string, string> = {}) => runGit(git, args, { cwd: path, signal, config, timeoutMs: 5 * 60_000 });
      const fetched = await inRepo(['fetch', '--quiet', 'origin', `+refs/heads/${base}:refs/remotes/origin/${base}`], await remoteConfig(signal));
      if (fetched.code !== 0) throw fixProblem(fetched.stderr, 'no-base');
      // A branch deste computador, que é onde a pessoa trabalha; sem ela, a do servidor.
      const local = (await inRepo(['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`])).code === 0;
      const ref = local ? branch : `origin/${branch}`;
      if (!local) {
        const remote = await inRepo(['fetch', '--quiet', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`], await remoteConfig(signal));
        if (remote.code !== 0) throw fixProblem(remote.stderr, 'no-base');
      }
      const counted = await inRepo(['rev-list', '--count', `${ref}..origin/${base}`]);
      if (counted.code !== 0) throw new FixError('unexpected', counted.stderr.trim().slice(0, 300));
      const behind = Number(counted.stdout.trim()) || 0;
      if (behind === 0) return { behind, conflicts: [] };
      // O Git 2.38+ simula a junção sem tocar em nada; num mais antigo, o conflito fica para quando a pessoa atualizar.
      const merged = await inRepo(['merge-tree', '--write-tree', '--name-only', '--no-messages', `origin/${base}`, ref]);
      const conflicts = merged.code === 1 ? merged.stdout.split(/\r?\n/).slice(1).map((line) => line.trim()).filter(Boolean) : [];
      return { behind, conflicts };
    },

    async startBranch({ path, branch, base, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const inRepo = async (args: string[], config: Record<string, string> = {}) => runGit(git, args, { cwd: path, signal, config, timeoutMs: 5 * 60_000 });
      const has = async (ref: string) => (await inRepo(['rev-parse', '--verify', '--quiet', ref])).code === 0;
      if ((await inRepo(['symbolic-ref', '--quiet', '--short', 'HEAD'])).stdout.trim() === branch) return { result: 'checked-out' };

      if (!(await has(`refs/heads/${branch}`))) {
        // Uma branch que alguém já começou no servidor é continuada; senão, nasce da base como está lá.
        const remote = await inRepo(['fetch', '--quiet', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`], await remoteConfig(signal));
        if (remote.code === 0 && (await has(`refs/remotes/origin/${branch}`))) {
          const made = await inRepo(['branch', '--quiet', '--track', branch, `origin/${branch}`]);
          if (made.code !== 0) throw new FixError('unexpected', made.stderr.trim().slice(0, 300));
        } else {
          const fetched = await inRepo(['fetch', '--quiet', 'origin', `+refs/heads/${base}:refs/remotes/origin/${base}`], await remoteConfig(signal));
          if (fetched.code !== 0) throw fixProblem(fetched.stderr, 'no-base');
          const made = await inRepo(['branch', '--quiet', '--no-track', branch, `origin/${base}`]);
          if (made.code !== 0) throw new FixError('unexpected', made.stderr.trim().slice(0, 300));
        }
      }
      // Arquivos mudados ficam onde estão: levá-los para a branch nova misturaria tarefas.
      const status = await inRepo(['status', '--porcelain', '--untracked-files=no']);
      if (status.stdout.trim()) return { result: 'kept-changes' };
      const switched = await inRepo(['checkout', '--quiet', branch]);
      if (switched.code !== 0) throw new FixError('unexpected', switched.stderr.trim().slice(0, 300));
      return { result: 'checked-out' };
    },

    async openEditor(paths) {
      if (!options.openEditor) throw new Error('No editor here.');
      return options.openEditor(paths);
    },

    async updateBranch({ path, branch, base, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const inRepo = async (cwd: string, args: string[], config: Record<string, string> = {}) => runGit(git, args, { cwd, signal, config, timeoutMs: 5 * 60_000 });
      const fetched = await inRepo(path, ['fetch', '--quiet', 'origin', `+refs/heads/${base}:refs/remotes/origin/${base}`], await remoteConfig(signal));
      if (fetched.code !== 0) throw fixProblem(fetched.stderr, 'no-base');
      const behind = Number((await inRepo(path, ['rev-list', '--count', `${branch}..origin/${base}`])).stdout.trim()) || 0;
      if (behind === 0) return { result: 'up-to-date', conflicts: [] };

      // Com a branch aberta, a junção é feita ali mesmo, mas só com nada mudado: o trabalho da pessoa não se mistura.
      const open = (await inRepo(path, ['symbolic-ref', '--quiet', '--short', 'HEAD'])).stdout.trim() === branch;
      let folder = path;
      if (open) {
        const status = await inRepo(path, ['status', '--porcelain', '--untracked-files=no']);
        if (status.stdout.trim()) return { result: 'dirty', conflicts: [] };
      } else {
        folder = join(options.worktrees ?? join(home, '.maestro', 'worktrees'), `${basename(path)}-atualizar-${branch.replace(/[^\w.-]+/g, '-')}`);
        if (await stat(folder).then(() => true, () => false)) await inRepo(path, ['worktree', 'remove', '--force', folder]);
        await inRepo(path, ['worktree', 'prune']);
        await mkdir(join(folder, '..'), { recursive: true });
        const added = await inRepo(path, ['worktree', 'add', '--quiet', folder, branch]);
        if (added.code !== 0) throw new FixError('unexpected', added.stderr.trim().slice(0, 300));
      }
      try {
        const named = (await inRepo(folder, ['config', 'user.email'])).stdout.trim();
        const identity: Record<string, string> = named ? {} : { 'user.name': 'Maestro', 'user.email': 'maestro@localhost' };
        const merged = await inRepo(folder, ['merge', '--no-edit', '--no-verify', `origin/${base}`], identity);
        if (merged.code === 0) return { result: 'merged', conflicts: [] };
        const listed = await inRepo(folder, ['diff', '--name-only', '--diff-filter=U']);
        await inRepo(folder, ['merge', '--abort']);
        return { result: 'conflict', conflicts: listed.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean) };
      } finally {
        if (!open) await inRepo(path, ['worktree', 'remove', '--force', folder]).catch(() => undefined);
      }
    },

    async startMerge({ path, branch, base, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const inRepo = async (cwd: string, args: string[], config: Record<string, string> = {}) => runGit(git, args, { cwd, signal, config, timeoutMs: 5 * 60_000 });
      const fetched = await inRepo(path, ['fetch', '--quiet', 'origin', `+refs/heads/${base}:refs/remotes/origin/${base}`], await remoteConfig(signal));
      if (fetched.code !== 0) throw fixProblem(fetched.stderr, 'no-base');
      // A branch como está neste computador, numa pasta à parte e solta: o clone da pessoa não muda.
      const folder = join(options.worktrees ?? join(home, '.maestro', 'worktrees'), `${basename(path)}-conflito-${branch.replace(/[^\w.-]+/g, '-')}`);
      if (await stat(folder).then(() => true, () => false)) await inRepo(path, ['worktree', 'remove', '--force', folder]);
      await inRepo(path, ['worktree', 'prune']);
      await mkdir(join(folder, '..'), { recursive: true });
      const added = await inRepo(path, ['worktree', 'add', '--quiet', '--detach', folder, `refs/heads/${branch}`]);
      if (added.code !== 0) throw new FixError('unexpected', added.stderr.trim().slice(0, 300));
      const named = (await inRepo(folder, ['config', 'user.email'])).stdout.trim();
      const identity: Record<string, string> = named ? {} : { 'user.name': 'Maestro', 'user.email': 'maestro@localhost' };
      const merged = await inRepo(folder, ['merge', '--no-commit', '--no-ff', '--no-verify', `origin/${base}`], identity);
      const listed = await inRepo(folder, ['diff', '--name-only', '--diff-filter=U']);
      const conflicts = listed.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      if (merged.code !== 0 && conflicts.length === 0) throw new FixError('unexpected', merged.stderr.trim().slice(0, 300));
      return { worktree: folder, conflicts };
    },

    async finishMerge({ worktree, message, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const run = async (args: string[], config: Record<string, string> = {}) => runGit(git, args, { cwd: worktree, signal, config, timeoutMs: 5 * 60_000 });
      // Uma marca de conflito que ficou para trás nunca vira commit.
      const marked = await run(['grep', '-l', '-E', '^(<<<<<<<|>>>>>>>)( |$)', '--', '.']);
      const unresolved = marked.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      if (unresolved.length > 0) return { unresolved };
      const added = await run(['add', '-A']);
      if (added.code !== 0) throw new FixError('unexpected', added.stderr.trim().slice(0, 300));
      const named = (await run(['config', 'user.email'])).stdout.trim();
      const identity: Record<string, string> = named ? {} : { 'user.name': 'Maestro', 'user.email': 'maestro@localhost' };
      const committed = await run(['commit', '--quiet', '--no-verify', '-m', message], identity);
      if (committed.code !== 0) throw new FixError('unexpected', committed.stderr.trim().slice(0, 300));
      const head = (await run(['rev-parse', 'HEAD'])).stdout.trim();
      return { commit: head, unresolved: [] };
    },

    async applyCommit({ path, branch, commit, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const inRepo = async (args: string[]) => runGit(git, args, { cwd: path, signal, timeoutMs: 5 * 60_000 });
      if (!/^[0-9a-f]{7,64}$/i.test(commit)) throw new FixError('unexpected', 'not a commit id');
      // Só anda para a frente: a branch precisa estar dentro do commit, senão alguém mexeu nela depois.
      if ((await inRepo(['merge-base', '--is-ancestor', `refs/heads/${branch}`, commit])).code !== 0) return 'moved';
      const open = (await inRepo(['symbolic-ref', '--quiet', '--short', 'HEAD'])).stdout.trim() === branch;
      if (open) {
        if ((await inRepo(['status', '--porcelain', '--untracked-files=no'])).stdout.trim()) return 'dirty';
        const moved = await inRepo(['merge', '--ff-only', '--quiet', commit]);
        if (moved.code !== 0) throw new FixError('unexpected', moved.stderr.trim().slice(0, 300));
        return 'applied';
      }
      const updated = await inRepo(['update-ref', `refs/heads/${branch}`, commit]);
      if (updated.code !== 0) throw new FixError('unexpected', updated.stderr.trim().slice(0, 300));
      return 'applied';
    },

    async prepareOnBranch({ path, branch, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const inRepo = async (args: string[], config: Record<string, string> = {}) => runGit(git, args, { cwd: path, signal, config, timeoutMs: 10 * 60_000 });
      const fetched = await inRepo(['fetch', '--quiet', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`], await remoteConfig(signal));
      if (fetched.code !== 0) throw fixProblem(fetched.stderr, 'no-base');
      // Sempre do zero, a partir do servidor: o que os revisores viram é o que é ajustado.
      const folder = join(options.worktrees ?? join(home, '.maestro', 'worktrees'), `${basename(path)}-revisao-${branch.replace(/[^\w.-]+/g, '-')}-ajuste`);
      if (await stat(folder).then(() => true, () => false)) await inRepo(['worktree', 'remove', '--force', folder]);
      await inRepo(['worktree', 'prune']);
      await mkdir(join(folder, '..'), { recursive: true });
      const added = await inRepo(['worktree', 'add', '--quiet', '--detach', folder, `origin/${branch}`]);
      if (added.code !== 0) throw new FixError('unexpected', added.stderr.trim().slice(0, 300));
      return { worktree: folder };
    },

    async workingChanges({ path, branch, base, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const inRepo = async (args: string[]) => runGit(git, args, { cwd: path, signal, timeoutMs: 60_000 });
      const lines = (text: string): string[] => text.split(/\r?\n/).map((line) => line.trimEnd()).filter((line) => line.trim());
      const open = (await inRepo(['symbolic-ref', '--quiet', '--short', 'HEAD'])).stdout.trim() === branch;
      if (!base) {
        if (!open) return { files: [], diff: '' };
        const files = lines((await inRepo(['status', '--porcelain', '--untracked-files=normal'])).stdout).map((line) => line.slice(3).trim());
        if (files.length === 0) return { files, diff: '' };
        return { files, diff: trimDiff((await inRepo(['diff', 'HEAD', '--no-color', '--no-ext-diff', '-U3'])).stdout, EXPLAIN_DIFF_CHARS).diff };
      }
      // Desde onde a branch saiu da base (como este computador a conhece), com o que ainda não tem commit.
      if ((await inRepo(['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`])).code !== 0) return { files: [], diff: '' };
      const baseRef = (await inRepo(['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${base}`])).code === 0 ? `origin/${base}` : base;
      const fork = (await inRepo(['merge-base', baseRef, `refs/heads/${branch}`])).stdout.trim();
      if (!fork) return { files: [], diff: '' };
      const range = open ? [fork] : [fork, `refs/heads/${branch}`];
      const files = lines((await inRepo(['diff', '--name-only', '--no-renames', ...range])).stdout);
      if (files.length === 0) return { files, diff: '' };
      return { files, diff: trimDiff((await inRepo(['diff', '--no-color', '--no-ext-diff', '-U3', ...range])).stdout, EXPLAIN_DIFF_CHARS).diff };
    },

    async commitAll({ path, branch, message, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const inRepo = async (args: string[], config: Record<string, string> = {}) => runGit(git, args, { cwd: path, signal, config, timeoutMs: 5 * 60_000 });
      const open = (await inRepo(['symbolic-ref', '--quiet', '--short', 'HEAD'])).stdout.trim() === branch;
      if (!open) return { committed: 0 };
      const added = await inRepo(['add', '-A']);
      if (added.code !== 0) throw new FixError('unexpected', added.stderr.trim().slice(0, 300));
      const listed = await inRepo(['diff', '--cached', '--name-only']);
      const committed = listed.stdout.split(/\r?\n/).filter((line) => line.trim()).length;
      if (committed === 0) return { committed };
      const named = (await inRepo(['config', 'user.email'])).stdout.trim();
      const identity: Record<string, string> = named ? {} : { 'user.name': 'Maestro', 'user.email': 'maestro@localhost' };
      // Os ganchos da pessoa rodam: é o commit dela, como se ela tivesse feito.
      const done = await inRepo(['commit', '--quiet', '-m', message], identity);
      if (done.code !== 0) throw new FixError('unexpected', done.stderr.trim().slice(0, 300));
      return { committed };
    },

    async riskFacts({ path, repository, source, target, historyDays, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const inRepo = async (args: string[], config: Record<string, string> = {}) => runGit(git, args, { cwd: path, signal, config, timeoutMs: 5 * 60_000 });
      const fetched = await inRepo(['fetch', '--quiet', 'origin', `+refs/heads/${target}:refs/remotes/origin/${target}`], await remoteConfig(signal));
      if (fetched.code !== 0) throw fixProblem(fetched.stderr, 'no-base');
      // A branch como está no servidor, que é o que o pull request leva; sem ela lá, a deste computador.
      const remote = await inRepo(['fetch', '--quiet', 'origin', `+refs/heads/${source}:refs/remotes/origin/${source}`], await remoteConfig(signal));
      const sourceRef = remote.code === 0 ? `origin/${source}` : `refs/heads/${source}`;
      const numstat = await inRepo(['diff', '--numstat', '--no-renames', `origin/${target}...${sourceRef}`]);
      if (numstat.code !== 0) throw fixProblem(numstat.stderr, 'no-base');
      const files = parseNumstat(repository, numstat.stdout);
      if (files.length === 0) return { files, bugFixes: {} };
      // O histórico do ambiente, só dos arquivos que mudam (os primeiros, numa linha de comando que cabe no Windows).
      const paths = files.slice(0, 200).map((file) => file.path);
      const log = await inRepo(['log', '--no-merges', `--since=${historyDays}.days.ago`, '--format=%x1e%s', '--name-only', `origin/${target}`, '--', ...paths]);
      const bugFixes = log.code === 0 ? countBugFixes(repository, log.stdout, new Set(paths)) : {};
      return { files, bugFixes };
    },

    async sessionCommits({ path, since, until, signal }) {
      const git = options.git?.() ?? null;
      if (!git) return [];
      const inRepo = async (args: string[]) => runGit(git, args, { cwd: path, signal, timeoutMs: 30_000 });
      // Só os commits da pessoa: o e-mail que o Git deste clone usa.
      const email = (await inRepo(['config', 'user.email'])).stdout.trim();
      const log = await inRepo([
        'log',
        '--branches',
        '--no-merges',
        '--source',
        `--since=${since}`,
        `--until=${until}`,
        '-n',
        '60',
        ...(email ? [`--author=${email}`] : []),
        '--format=%x1e%H%x1f%aI%x1f%S%x1f%s',
      ]);
      if (log.code !== 0) return [];
      return parseSessionLog(log.stdout);
    },

    async fileHeat({ path, branch, days, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const inRepo = async (args: string[], config: Record<string, string> = {}) => runGit(git, args, { cwd: path, signal, config, timeoutMs: 5 * 60_000 });
      // A branch como está no servidor; sem rede, a que este computador já tem.
      const fetched = await inRepo(['fetch', '--quiet', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`], await remoteConfig(signal));
      const ref = fetched.code === 0 ? `origin/${branch}` : (await inRepo(['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branch}`])).code === 0 ? `origin/${branch}` : 'HEAD';
      const log = await inRepo(['log', '--no-merges', `--since=${Math.max(1, Math.round(days))}.days.ago`, '--format=%x1e%an%x1f%aI%x1f%s', '--name-only', ref]);
      if (log.code !== 0) throw fixProblem(log.stderr, 'no-base');
      return { branch: ref === 'HEAD' ? branch : ref.replace(/^origin\//, ''), files: parseHeatLog(log.stdout) };
    },

    async taskCommits({ path, branch, base, max, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const inRepo = async (args: string[]) => runGit(git, args, { cwd: path, signal, timeoutMs: 60_000 });
      const exists = async (ref: string): Promise<boolean> => (await inRepo(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`])).code === 0;
      // A branch deste computador, onde a pessoa trabalha; sem ela, a do servidor como foi trazida da última vez.
      const ref = (await exists(`refs/heads/${branch}`)) ? `refs/heads/${branch}` : (await exists(`refs/remotes/origin/${branch}`)) ? `refs/remotes/origin/${branch}` : null;
      if (!ref) return null;
      // Só o que a base ainda não tem: os commits da tarefa. Sem a base aqui, os últimos da branch.
      const baseRef = base ? ((await exists(`refs/remotes/origin/${base}`)) ? `refs/remotes/origin/${base}` : (await exists(`refs/heads/${base}`)) ? `refs/heads/${base}` : null) : null;
      const range = baseRef ? [`${baseRef}..${ref}`] : [ref];
      const logged = await inRepo(['log', '--no-merges', '-n', String(max + 1), '--format=%x1e%H%x1f%an%x1f%aI%x1f%s', ...range]);
      if (logged.code !== 0) throw new FixError('unexpected', logged.stderr.trim().slice(0, 300));
      const commits = parseCommitLog(logged.stdout);
      return { commits: commits.slice(0, max), more: commits.length > max, ...(baseRef ? { base } : {}) };
    },

    async releaseContents({ path, repository, base, branch, head, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const inRepo = async (args: string[], config: Record<string, string> = {}) => runGit(git, args, { cwd: path, signal, config, timeoutMs: 5 * 60_000 });
      // Produção e a branch de release como estão no servidor: o commit guardado vem junto com ela.
      const fetched = await inRepo(['fetch', '--quiet', 'origin', `+refs/heads/${base}:refs/remotes/origin/${base}`], await remoteConfig(signal));
      if (fetched.code !== 0) throw fixProblem(fetched.stderr, 'no-base');
      const release = await inRepo(['fetch', '--quiet', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`], await remoteConfig(signal));
      const known = (ref: string) => inRepo(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).then((result) => result.code === 0);
      const savedOk = head && /^[0-9a-f]{7,64}$/i.test(head) ? await known(head) : false;
      const headRef = savedOk ? head! : release.code === 0 ? `origin/${branch}` : null;
      if (!headRef) throw fixProblem(release.stderr, 'no-base');
      const numstat = await inRepo(['diff', '--numstat', '--no-renames', `origin/${base}...${headRef}`]);
      if (numstat.code !== 0) throw fixProblem(numstat.stderr, 'no-base');
      const files = parseNumstat(repository, numstat.stdout);
      // Os arquivos de dependências, como estavam em produção (no ponto em que a branch saiu) e como ficam.
      const fork = (await inRepo(['merge-base', `origin/${base}`, headRef])).stdout.trim() || `origin/${base}`;
      const show = async (ref: string, file: string): Promise<string | undefined> => {
        const shown = await inRepo(['show', `${ref}:${file}`]);
        return shown.code === 0 ? shown.stdout : undefined;
      };
      const manifests: ManifestPair[] = [];
      for (const file of files.filter((each) => isManifest(each.path)).slice(0, MANIFESTS_MAX)) {
        const [before, after] = await Promise.all([show(fork, file.path), show(headRef, file.path)]);
        manifests.push({ path: file.path, ...(before === undefined ? {} : { before }), ...(after === undefined ? {} : { after }) });
      }
      // Os scripts de banco como ficam: a IA lê só eles para sugerir o script que desfaz.
      const scripts: Array<{ path: string; text: string }> = [];
      for (const file of databaseFiles(files).filter((each) => each.added > 0).slice(0, SCRIPTS_MAX)) {
        const text = await show(headRef, file.path);
        if (text !== undefined) scripts.push({ path: file.path, text: text.slice(0, SCRIPT_CHARS) });
      }
      return { files, manifests, scripts };
    },

    async reviewCheckout({ path, source, target, signal, local = false }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const inRepo = async (args: string[], config: Record<string, string> = {}) => runGit(git, args, { cwd: path, signal, config, timeoutMs: 10 * 60_000 });
      // As duas branches como estão no servidor agora, não como estavam no último pull da pessoa.
      // `local`: a branch da tarefa é a deste computador, antes de ser enviada; só o destino vem do servidor.
      const fetched = await inRepo(
        ['fetch', '--quiet', 'origin', ...[...new Set(local ? [target] : [source, target])].map((branch) => `+refs/heads/${branch}:refs/remotes/origin/${branch}`)],
        await remoteConfig(signal),
      );
      if (fetched.code !== 0) throw fixProblem(fetched.stderr, 'no-base');

      // O código que sobe, numa pasta à parte, só para a IA ler: sempre do zero.
      const folder = join(options.worktrees ?? join(home, '.maestro', 'worktrees'), `${basename(path)}-revisao-${source.replace(/[^\w.-]+/g, '-')}`);
      if (await stat(folder).then(() => true, () => false)) await inRepo(['worktree', 'remove', '--force', folder]);
      await inRepo(['worktree', 'prune']);
      await mkdir(join(folder, '..'), { recursive: true });
      const sourceRef = local ? `refs/heads/${source}` : `origin/${source}`;
      const added = await inRepo(['worktree', 'add', '--quiet', '--detach', folder, sourceRef]);
      if (added.code !== 0) throw new FixError('unexpected', added.stderr.trim().slice(0, 300));

      // O que o pull request muda: de onde a branch saiu do ambiente até ela (os três pontos), como o Azure mostra.
      const range = `origin/${target}...${sourceRef}`;
      const names = await inRepo(['diff', '--name-only', '--no-renames', range]);
      if (names.code !== 0) throw new FixError('unexpected', names.stderr.trim().slice(0, 300));
      const files = names.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      const diffed = await inRepo(['diff', '--no-color', '--no-ext-diff', '-U5', range]);
      if (diffed.code !== 0) throw new FixError('unexpected', diffed.stderr.trim().slice(0, 300));
      const { diff, truncated } = trimDiff(diffed.stdout);
      return { worktree: folder, files, diff, truncated };
    },

    async changeDiff({ path, commit, source, target, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const inRepo = async (args: string[], config: Record<string, string> = {}) => runGit(git, args, { cwd: path, signal, config, timeoutMs: 5 * 60_000 });
      const lines = (out: string): string[] => out.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      let range: string[];
      let message: string | undefined;
      let author: string | undefined;
      if (commit) {
        if (!/^[0-9a-f]{7,64}$/i.test(commit)) throw new FixError('unexpected', 'not a commit id');
        // Um commit que só está no servidor (de um colega, de uma Subida) é buscado antes.
        if ((await inRepo(['cat-file', '-e', `${commit}^{commit}`])).code !== 0) {
          const fetched = await inRepo(['fetch', '--quiet', 'origin'], await remoteConfig(signal));
          if (fetched.code !== 0) throw fixProblem(fetched.stderr, 'no-base');
          if ((await inRepo(['cat-file', '-e', `${commit}^{commit}`])).code !== 0) throw new FixError('no-base', `commit ${commit.slice(0, 8)} not found`);
        }
        const shown = await inRepo(['log', '-1', '--format=%an%n%B', commit]);
        const [name, ...body] = shown.stdout.split(/\r?\n/);
        author = name?.trim() || undefined;
        message = body.join('\n').trim() || undefined;
        // Contra o primeiro pai (um merge mostra o que ele trouxe); o primeiro commit do repositório, contra o vazio.
        const parent = await inRepo(['rev-parse', '--verify', '--quiet', `${commit}^1`]);
        range = parent.code === 0 ? [`${commit}^1`, commit] : ['4b825dc642cb6eb9a060e54bf8d69288fbee4904', commit];
      } else if (source && target) {
        const fetched = await inRepo(
          ['fetch', '--quiet', 'origin', ...[...new Set([source, target])].map((branch) => `+refs/heads/${branch}:refs/remotes/origin/${branch}`)],
          await remoteConfig(signal),
        );
        if (fetched.code !== 0) throw fixProblem(fetched.stderr, 'no-base');
        range = [`origin/${target}...origin/${source}`];
      } else {
        throw new FixError('unexpected', 'nothing to compare');
      }
      const names = await inRepo(['diff', '--name-only', '--no-renames', ...range]);
      if (names.code !== 0) throw new FixError('unexpected', names.stderr.trim().slice(0, 300));
      const diffed = await inRepo(['diff', '--no-color', '--no-ext-diff', '-U3', ...range]);
      if (diffed.code !== 0) throw new FixError('unexpected', diffed.stderr.trim().slice(0, 300));
      const { diff, truncated } = trimDiff(diffed.stdout, EXPLAIN_DIFF_CHARS);
      return { ...(message ? { message } : {}), ...(author ? { author } : {}), files: lines(names.stdout), diff, truncated };
    },

    async outgoingDiff({ path, worktree, branch, base, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const inRepo = async (args: string[]) => runGit(git, args, { cwd: path, signal, timeoutMs: 2 * 60_000 });
      const diffArgs = ['diff', '--no-color', '--no-ext-diff', '--no-renames', '-U0'];
      if (worktree) {
        // A pasta à parte de um agente: tudo o que ele mudou, até os arquivos novos, sobre o commit de onde ela saiu.
        await inRepo(['add', '-A']);
        const staged = await inRepo([...diffArgs, '--cached', 'HEAD']);
        if (staged.code !== 0) throw new FixError('unexpected', staged.stderr.trim().slice(0, 300));
        return staged.stdout;
      }
      if (!branch) return '';
      const has = async (ref: string) => (await inRepo(['rev-parse', '--verify', '--quiet', ref])).code === 0;
      if (!(await has(`refs/heads/${branch}`))) return '';
      const baseRef = base && (await has(`refs/remotes/origin/${base}`)) ? `origin/${base}` : base && (await has(base)) ? base : undefined;
      const parts: string[] = [];
      if (baseRef) {
        const committed = await inRepo([...diffArgs, `${baseRef}...refs/heads/${branch}`]);
        if (committed.code !== 0) throw new FixError('unexpected', committed.stderr.trim().slice(0, 300));
        parts.push(committed.stdout);
      } else {
        // Sem base conhecida: os commits que nenhum servidor tem ainda.
        const unsent = (await inRepo(['rev-list', '--reverse', `refs/heads/${branch}`, '--not', '--remotes'])).stdout.split(/\r?\n/).filter(Boolean);
        if (unsent.length > 0) {
          const from = (await has(`${unsent[0]}^`)) ? `${unsent[0]}^` : '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
          const committed = await inRepo([...diffArgs, from, `refs/heads/${branch}`]);
          if (committed.code === 0) parts.push(committed.stdout);
        }
      }
      // Com a branch aberta, o que ainda não tem commit também pode sair no próximo envio.
      if ((await inRepo(['symbolic-ref', '--quiet', '--short', 'HEAD'])).stdout.trim() === branch) {
        const dirty = await inRepo([...diffArgs, 'HEAD']);
        if (dirty.code === 0) parts.push(dirty.stdout);
      }
      return parts.join('\n');
    },

    async pushBranch({ path, branch, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const inRepo = async (args: string[], config: Record<string, string> = {}) => runGit(git, args, { cwd: path, signal, config, timeoutMs: 5 * 60_000 });
      const pushed = await inRepo(['push', '--quiet', '-u', 'origin', `refs/heads/${branch}:refs/heads/${branch}`], await remoteConfig(signal));
      if (pushed.code !== 0) throw fixProblem(pushed.stderr, 'push-failed');
      const open = (await inRepo(['symbolic-ref', '--quiet', '--short', 'HEAD'])).stdout.trim() === branch;
      const status = open ? (await inRepo(['status', '--porcelain', '--untracked-files=normal'])).stdout : '';
      return { uncommitted: status.split(/\r?\n/).filter((line) => line.trim()).length };
    },

    async branchWork({ path, branch, base, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const inRepo = async (args: string[]) => runGit(git, args, { cwd: path, signal, timeoutMs: 60_000 });
      const has = async (ref: string) => (await inRepo(['rev-parse', '--verify', '--quiet', ref])).code === 0;
      if (!(await has(`refs/heads/${branch}`))) return { changedFiles: 0, unsent: 0 };
      const baseRef = (await has(`refs/remotes/origin/${base}`)) ? `origin/${base}` : base;
      const open = (await inRepo(['symbolic-ref', '--quiet', '--short', 'HEAD'])).stdout.trim() === branch;
      const lines = (text: string) => text.split(/\r?\n/).map((line) => line.trimEnd()).filter(Boolean);
      // Com a branch aberta, o que está mudado e ainda sem commit também conta.
      const dirty = open ? lines((await inRepo(['status', '--porcelain', '--untracked-files=normal'])).stdout).map((line) => line.slice(3)) : [];
      const committed = lines((await inRepo(['diff', '--name-only', '--no-renames', `${baseRef}...${branch}`])).stdout);
      const remote = (await has(`refs/remotes/origin/${branch}`)) ? `origin/${branch}` : baseRef;
      const ahead = Number((await inRepo(['rev-list', '--count', `${remote}..${branch}`])).stdout.trim()) || 0;
      return { changedFiles: new Set([...committed, ...dirty]).size, unsent: dirty.length + ahead };
    },

    async updateDependencies({ path, base, branch, bumps, testCommand, progress, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const inRepo = async (cwd: string, args: string[], config: Record<string, string> = {}) => runGit(git, args, { cwd, signal, config, timeoutMs: 10 * 60_000 });
      const fetched = await inRepo(path, ['fetch', '--quiet', 'origin', `+refs/heads/${base}:refs/remotes/origin/${base}`], await remoteConfig(signal));
      if (fetched.code !== 0) throw fixProblem(fetched.stderr, 'no-base');
      const folder = join(options.worktrees ?? join(home, '.maestro', 'worktrees'), `${basename(path)}-${branch.replace(/[^\w.-]+/g, '-')}`);
      // Sempre do zero, a partir da base como está no servidor agora.
      if (await stat(folder).then(() => true, () => false)) await inRepo(path, ['worktree', 'remove', '--force', folder]);
      await inRepo(path, ['worktree', 'prune']);
      await mkdir(join(folder, '..'), { recursive: true });
      const added = await inRepo(path, ['worktree', 'add', '--quiet', '--no-track', '-B', branch, folder, `origin/${base}`]);
      if (added.code !== 0) throw new FixError('unexpected', added.stderr.trim().slice(0, 300));
      const named = (await inRepo(folder, ['config', 'user.email'])).stdout.trim();
      const identity: Record<string, string> = named ? {} : { 'user.name': 'Maestro', 'user.email': 'maestro@localhost' };
      const timeoutMs = options.testTimeoutMs ?? 10 * 60_000;
      const tail = (output: string): string => output.split(/\r?\n/).filter((line) => line.trim()).slice(-4).join(' | ').slice(0, 400);
      const dirOf = (manifest: string): string => join(folder, ...manifest.split('/').slice(0, -1));
      const hasLock = async (dir: string): Promise<boolean> => stat(join(dir, 'package-lock.json')).then(() => true, () => false);
      /** As bibliotecas do Node instaladas na pasta, como o lock diz: sem elas, os testes nem rodam. */
      const npmReady = async (dir: string): Promise<{ ok: boolean; output: string }> => {
        const ran = await runShell((await hasLock(dir)) ? 'npm ci --no-audit --no-fund' : 'npm install --no-audit --no-fund', dir, signal, timeoutMs);
        return { ok: ran.code === 0 && !ran.timedOut, output: ran.output };
      };
      const npmDirs = [...new Set(bumps.filter((bump) => bump.ecosystem === 'npm').map((bump) => dirOf(bump.manifest)))];
      const rootHasNode = await stat(join(folder, 'package.json')).then(() => true, () => false);
      if (rootHasNode && !npmDirs.includes(folder)) npmDirs.unshift(folder);

      const command = testCommand?.trim() || (await testCommandIn(folder, platform));
      if (!command) return { problem: 'no-tests' as const, applied: [], leftOut: [], pushed: false };
      progress('Rodando os testes antes de mudar…');
      for (const dir of npmDirs) await npmReady(dir);
      const before = await runShell(command, folder, signal, timeoutMs);
      if (before.code !== 0 || before.timedOut) return { problem: 'tests-fail-before' as const, applied: [], leftOut: [], testCommand: command, pushed: false };

      const applied: typeof bumps = [];
      const leftOut: Array<(typeof bumps)[number] & { why: string }> = [];
      for (const bump of bumps) {
        if (signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
        progress(`Testando ${bump.name} ${bump.to}…`);
        const dir = dirOf(bump.manifest);
        let why: string | undefined;
        if (bump.ecosystem === 'go') {
          const got = await runShell(`go get ${bump.name}@${bump.to}`, dir, signal, timeoutMs);
          if (got.code !== 0) why = tail(got.output);
        } else {
          const file = join(folder, ...bump.manifest.split('/'));
          const text = await readFile(file, 'utf8');
          const next = bumpManifest(text, bump.ecosystem, bump.name, bump.to);
          if (next === text) why = 'a versão não foi achada no arquivo';
          else await writeFile(file, next, 'utf8');
          if (!why && bump.ecosystem === 'npm') {
            const installed = await runShell('npm install --no-audit --no-fund', dir, signal, timeoutMs);
            if (installed.code !== 0 || installed.timedOut) why = `npm install: ${tail(installed.output)}`;
          }
        }
        if (!why) {
          const ran = await runShell(command, folder, signal, timeoutMs);
          if (ran.code !== 0 || ran.timedOut) why = ran.timedOut ? `${command}: passou do tempo` : `${command}: ${tail(ran.output)}`;
        }
        if (why) {
          // Volta ao último commit bom, e as bibliotecas instaladas com ele.
          await inRepo(folder, ['reset', '--hard', '--quiet', 'HEAD']);
          if (bump.ecosystem === 'npm') await npmReady(dir);
          leftOut.push({ ...bump, why });
          continue;
        }
        await inRepo(folder, ['add', '-A']);
        const committed = await inRepo(folder, ['commit', '--quiet', '--no-verify', '-m', `Atualiza ${bump.name} de ${bump.from} para ${bump.to}`], identity);
        if (committed.code !== 0) {
          await inRepo(folder, ['reset', '--hard', '--quiet', 'HEAD']);
          leftOut.push({ ...bump, why: committed.stderr.trim().slice(0, 300) || 'nada mudou' });
          continue;
        }
        applied.push(bump);
      }
      if (applied.length === 0) return { applied, leftOut, testCommand: command, pushed: false };
      progress('Enviando a branch…');
      const pushed = await inRepo(folder, ['push', '--quiet', '-u', 'origin', `HEAD:refs/heads/${branch}`], await remoteConfig(signal));
      if (pushed.code !== 0) throw fixProblem(pushed.stderr, 'push-failed');
      return { applied, leftOut, testCommand: command, pushed: true };
    },

    async runQuickTests({ path, branch, changed, quick, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const head = await runGit(git, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { cwd: path, signal });
      if (head.stdout.trim() !== branch) return { status: 'not-run', reason: 'not-checked-out' };
      const names = await readdir(path).catch(() => [] as string[]);
      const packageJson = names.includes('package.json') ? await readFile(join(path, 'package.json'), 'utf8').catch(() => undefined) : undefined;
      // Os arquivos do repositório só importam para achar os testes pelo nome (pytest, Maven, Gradle).
      const tracked = packageJson === undefined ? (await runGit(git, ['ls-files'], { cwd: path, signal, timeoutMs: 60_000 })).stdout.split(/\r?\n/).filter(Boolean) : [];
      const plan = quickTestCommand({ names, ...(packageJson !== undefined ? { packageJson } : {}), changed, tracked, platform, ...(quick ? { custom: quick } : {}) });
      if (!plan) return { status: 'not-run', reason: 'no-command' };
      const startedAt = Date.now();
      const ran = await runShell(plan.command, path, signal, options.testTimeoutMs ?? 10 * 60_000);
      const seconds = Math.round((Date.now() - startedAt) / 1000);
      const output = ran.output.split(/\r?\n/).filter((line) => line.trim()).slice(-TEST_OUTPUT_LINES);
      if (ran.timedOut) return { status: 'not-run', reason: 'timeout', command: plan.command, targets: plan.targets, output, seconds };
      return { status: ran.code === 0 ? 'passed' : 'failed', command: plan.command, targets: plan.targets, output, seconds };
    },

    async writeFiles({ path, branch, files, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const head = await runGit(git, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { cwd: path, signal });
      if (head.stdout.trim() !== branch) return { written: [], kept: [], open: false };
      const root = resolve(path);
      const written: string[] = [];
      const kept: string[] = [];
      for (const file of files) {
        const relative = safeTestPath(file.path);
        if (!relative) continue;
        const target = resolve(root, ...relative.split('/'));
        // Nunca fora da pasta do repositório, e nunca por cima do que já existe.
        if (!target.startsWith(root + sep)) continue;
        if (await stat(target).then(() => true, () => false)) {
          kept.push(relative);
          continue;
        }
        await mkdir(join(target, '..'), { recursive: true });
        await writeFile(target, file.content, { encoding: 'utf8', flag: 'wx' }).then(
          () => written.push(relative),
          () => kept.push(relative),
        );
      }
      return { written, kept, open: true };
    },

    async grepCode({ path, words, signal }) {
      // "Onde mexer" (17/12): os arquivos que citam as palavras do pedido, com algumas linhas. Só lê.
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const chosen = [...new Set(words.map((word) => word.trim()).filter((word) => word.length >= 3))].slice(0, 8);
      if (chosen.length === 0) return [];
      const args = ['grep', '-I', '-i', '-n', '-F', '--max-count=20', ...chosen.flatMap((word) => ['-e', word]), '--', '.', ':(exclude)*.lock', ':(exclude)*lock.json', ':(exclude)*.min.js', ':(exclude)*.map', ':(exclude)*.svg'];
      const found = await runGit(git, args, { cwd: path, signal, timeoutMs: 30_000 });
      if (found.code !== 0) return [];
      const files = new Map<string, { words: Set<string>; lines: string[] }>();
      for (const row of found.stdout.split(/\r?\n/).slice(0, 4000)) {
        const match = /^(.+?):(\d+):(.*)$/.exec(row);
        if (!match) continue;
        const file = match[1]!.replaceAll('\\', '/');
        const text = match[3]!.trim().slice(0, 200);
        const lower = text.toLowerCase();
        const entry = files.get(file) ?? { words: new Set<string>(), lines: [] };
        for (const word of chosen) if (lower.includes(word.toLowerCase())) entry.words.add(word);
        if (entry.lines.length < 6 && text) entry.lines.push(`${match[2]}: ${text}`);
        files.set(file, entry);
      }
      return [...files.entries()]
        .sort((a, b) => b[1].words.size - a[1].words.size || a[0].localeCompare(b[0]))
        .slice(0, 40)
        .map(([file, entry]) => ({ path: file, words: [...entry.words], lines: entry.lines }));
    },

    async searchCode({ path, terms, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const hits: Array<{ term: string; path: string }> = [];
      for (const term of terms.slice(0, 20)) {
        // Texto fixo, nos arquivos que o Git acompanha; rotas sem diferenciar maiúsculas (o servidor costuma não diferenciar).
        const args = ['grep', '-l', '-F', '-I', ...(term.startsWith('/') || term.includes('/') ? ['-i'] : []), '-e', term, '--', '.', ':(exclude)*.lock', ':(exclude)*lock.json', ':(exclude)*.min.js'];
        const found = await runGit(git, args, { cwd: path, signal, timeoutMs: 60_000 });
        // 1 é "não achou": não é erro.
        if (found.code !== 0) continue;
        for (const file of found.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, 30)) hits.push({ term, path: file.replaceAll('\\', '/') });
      }
      return hits;
    },

    async suggestTestCommands({ path }) {
      const folders: TestFolder[] = [];
      const read = async (dir: string): Promise<TestFolder | null> => {
        const full = dir ? join(path, dir) : path;
        const names = await readdir(full).catch(() => null);
        if (!names) return null;
        const packageJson = names.includes('package.json') ? await readFile(join(full, 'package.json'), 'utf8').catch(() => undefined) : undefined;
        return { dir, names, ...(packageJson !== undefined ? { packageJson } : {}) };
      };
      const root = await read('');
      if (!root) return [];
      folders.push(root);
      // Um nível para dentro: "api/", "web/", "src/MeuProjeto/"... sem as pastas de dependências e de build.
      const skip = /^(\.|node_modules$|bin$|obj$|dist$|build$|out$|target$|vendor$|coverage$)/;
      const inner = await readdir(path, { withFileTypes: true }).catch(() => []);
      for (const entry of inner.filter((each) => each.isDirectory() && !skip.test(each.name)).slice(0, 40)) {
        const folder = await read(entry.name);
        if (folder) folders.push(folder);
      }
      return testCommandSuggestions(folders, platform);
    },

    async runTests({ path, branch, command, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const head = await runGit(git, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { cwd: path, signal });
      if (head.stdout.trim() !== branch) return { status: 'not-run', reason: 'not-checked-out' };
      const chosen = command?.trim() || (await testCommandIn(path, platform));
      if (!chosen) return { status: 'not-run', reason: 'no-command' };
      const startedAt = Date.now();
      const ran = await runShell(chosen, path, signal, options.testTimeoutMs ?? 10 * 60_000);
      const seconds = Math.round((Date.now() - startedAt) / 1000);
      const output = ran.output.split(/\r?\n/).filter((line) => line.trim()).slice(-TEST_OUTPUT_LINES);
      if (ran.timedOut) return { status: 'not-run', reason: 'timeout', command: chosen, output, seconds };
      return { status: ran.code === 0 ? 'passed' : 'failed', command: chosen, output, seconds };
    },

    async rehearseMerge({ path, base, branches, command, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const inRepo = async (cwd: string, args: string[], config: Record<string, string> = {}) => runGit(git, args, { cwd, signal, config, timeoutMs: 10 * 60_000 });
      const wanted = [...new Set([base, ...branches])];
      const fetched = await inRepo(path, ['fetch', '--quiet', 'origin', ...wanted.map((branch) => `+refs/heads/${branch}:refs/remotes/origin/${branch}`)], await remoteConfig(signal));
      if (fetched.code !== 0) throw fixProblem(fetched.stderr, 'no-base');
      const folder = await scratchWorktree(git, path, `ensaio-${base}`, `origin/${base}`, signal);
      try {
        const named = (await inRepo(folder, ['config', 'user.email'])).stdout.trim();
        const identity: Record<string, string> = named ? {} : { 'user.name': 'Maestro', 'user.email': 'maestro@localhost' };
        for (const branch of branches) {
          const merged = await inRepo(folder, ['merge', '--quiet', '--no-edit', '--no-ff', `origin/${branch}`], identity);
          if (merged.code !== 0) {
            const files = (await inRepo(folder, ['diff', '--name-only', '--diff-filter=U'])).stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
            await inRepo(folder, ['merge', '--abort']);
            return { conflicts: [{ branch, files: files.length > 0 ? files.slice(0, 30) : [merged.stderr.trim().slice(0, 200)] }] };
          }
        }
        return { conflicts: [], tests: await testsIn(folder, path, command, signal) };
      } finally {
        await removeWorktree(git, path, folder);
      }
    },

    async branchReach({ path, branch, targets, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const inRepo = async (args: string[], config: Record<string, string> = {}) => runGit(git, args, { cwd: path, signal, config, timeoutMs: 3 * 60_000 });
      const wanted = [...new Set([branch, ...targets])];
      const fetched = await inRepo(['fetch', '--quiet', 'origin', ...wanted.map((name) => `+refs/heads/${name}:refs/remotes/origin/${name}`)], await remoteConfig(signal));
      if (fetched.code !== 0) throw fixProblem(fetched.stderr, 'no-base');
      const out: Record<string, boolean> = {};
      for (const target of targets) {
        // Todo o trabalho da branch já está no destino: a ponta dela é ancestral da ponta do destino.
        const ran = await inRepo(['merge-base', '--is-ancestor', `origin/${branch}`, `origin/${target}`]);
        if (ran.code === 0) out[target] = true;
        else if (ran.code === 1) out[target] = false;
      }
      return out;
    },

    async remoteBranches({ path, production, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const inRepo = async (args: string[], config: Record<string, string> = {}) => runGit(git, args, { cwd: path, signal, config, timeoutMs: 3 * 60_000 });
      const fetched = await inRepo(['fetch', '--quiet', '--prune', 'origin'], await remoteConfig(signal));
      if (fetched.code !== 0) throw fixProblem(fetched.stderr, 'no-base');
      const merged = new Set(
        (await inRepo(['branch', '-r', '--format=%(refname:short)', '--merged', `origin/${production}`])).stdout
          .split(/\r?\n/)
          .map((line) => line.trim().replace(/^origin\//, ''))
          .filter(Boolean),
      );
      const listed = await inRepo(['for-each-ref', '--format=%(refname:short)%09%(objectname)%09%(committerdate:iso-strict)%09%(authorname)', 'refs/remotes/origin']);
      return listed.stdout
        .split(/\r?\n/)
        .map((line) => line.split('\t'))
        .flatMap(([ref, sha, date, author]) => {
          const name = (ref ?? '').replace(/^origin\//, '');
          if (!name || name === 'HEAD' || name === 'origin' || !sha || !date) return [];
          return [{ name, sha, lastCommitAt: new Date(date).toISOString(), author: author ?? '', merged: merged.has(name) }];
        });
    },

    async plantDefects({ path, branch, base, command, max, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const inRepo = async (cwd: string, args: string[], config: Record<string, string> = {}) => runGit(git, args, { cwd, signal, config, timeoutMs: 10 * 60_000 });
      const fetched = await inRepo(path, ['fetch', '--quiet', 'origin', `+refs/heads/${base}:refs/remotes/origin/${base}`, `+refs/heads/${branch}:refs/remotes/origin/${branch}`], await remoteConfig(signal));
      if (fetched.code !== 0) throw fixProblem(fetched.stderr, 'no-base');
      const diff = await inRepo(path, ['diff', '--unified=0', '--no-color', `origin/${base}...origin/${branch}`]);
      const defects = planDefects(changedLines(diff.stdout), max);
      if (defects.length === 0) return { baseline: 'not-run', reason: 'no-lines', defects: [] };
      const folder = await scratchWorktree(git, path, `defeitos-${branch}`, `origin/${branch}`, signal);
      try {
        const first = await testsIn(folder, path, command, signal);
        if (first.status !== 'passed') {
          const reason = first.reason === 'no-command' || first.reason === 'timeout' ? first.reason : undefined;
          return { baseline: first.status, ...(first.command ? { command: first.command } : {}), ...(reason ? { reason } : {}), defects: [] };
        }
        const results: Array<(typeof defects)[number] & { caught: boolean }> = [];
        for (const defect of defects) {
          if (signal?.aborted) break;
          const file = join(folder, ...defect.file.split('/'));
          const original = await readFile(file, 'utf8').catch(() => null);
          if (original === null) continue;
          const lines = original.split('\n');
          const at = defect.line - 1;
          if ((lines[at] ?? '').replace(/\r$/, '') !== defect.before.replace(/\r$/, '')) continue;
          lines[at] = defect.after + ((lines[at] ?? '').endsWith('\r') ? '\r' : '');
          await writeFile(file, lines.join('\n'), 'utf8');
          const ran = await testsIn(folder, path, first.command, signal);
          await writeFile(file, original, 'utf8');
          results.push({ ...defect, caught: ran.status === 'failed' });
        }
        return { baseline: 'passed', ...(first.command ? { command: first.command } : {}), defects: results };
      } finally {
        await removeWorktree(git, path, folder);
      }
    },

    async buildRelease({ path, name, prod, hml, base, tasks, signal }) {
      const git = options.git?.() ?? null;
      if (!git) throw new FixError('git-missing');
      const inRepo = async (args: string[], config: Record<string, string> = {}) => runGit(git, args, { cwd: path, signal, config, timeoutMs: 10 * 60_000 });
      const lines = (out: string): string[] => out.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

      // Tudo como está no servidor agora: produção, homologação, a base e a branch de cada tarefa.
      const wanted = [...new Set([prod, base, ...(hml ? [hml] : []), ...tasks.map((task) => task.branch)])];
      const fetched = await inRepo(['fetch', '--quiet', 'origin', ...wanted.map((branch) => `+refs/heads/${branch}:refs/remotes/origin/${branch}`)], await remoteConfig(signal));
      if (fetched.code !== 0) throw fixProblem(fetched.stderr, 'no-base');

      const folder = join(options.worktrees ?? join(home, '.maestro', 'worktrees'), `${basename(path)}-${name.replace(/[^\w.-]+/g, '-')}`);
      // Uma release é sempre montada do zero, a partir de produção como está agora.
      if (await stat(folder).then(() => true, () => false)) await inRepo(['worktree', 'remove', '--force', folder]);
      await inRepo(['worktree', 'prune']);
      await mkdir(join(folder, '..'), { recursive: true });
      const added = await inRepo(['worktree', 'add', '--quiet', '--no-track', '-B', name, folder, `origin/${prod}`]);
      if (added.code !== 0) throw new FixError('unexpected', added.stderr.trim().slice(0, 300));
      const inRelease = async (args: string[], config: Record<string, string> = {}) => runGit(git, args, { cwd: folder, signal, config, timeoutMs: 10 * 60_000 });
      const named = (await inRelease(['config', 'user.email'])).stdout.trim();
      const identity: Record<string, string> = named ? {} : { 'user.name': 'Maestro', 'user.email': 'maestro@localhost' };

      async function subject(sha: string): Promise<CommitRef> {
        const shown = await inRepo(['log', '-1', '--format=%s', sha]);
        return { sha, subject: shown.stdout.trim() };
      }

      /** De onde a branch da tarefa saiu da base, mesmo depois de ela ter entrado na base. */
      async function forkPoint(tip: string): Promise<string | null> {
        const merges = lines((await inRepo(['rev-list', '--first-parent', '--ancestry-path', '--merges', `${tip}..origin/${base}`])).stdout);
        const before = merges.length > 0 ? `${merges[merges.length - 1]}^1` : `origin/${base}`;
        const found = await inRepo(['merge-base', tip, before]);
        return found.code === 0 ? found.stdout.trim() || null : null;
      }

      /**
       * Os commits da tarefa que ainda não estão em produção (nem iguais a um
       * que está), dos mais velhos aos mais novos. Só os da linha da própria
       * branch: o que veio de um merge de outra branch nela não é da tarefa.
       */
      async function commitsOf(tip: string): Promise<string[]> {
        const fork = await forkPoint(tip);
        const own = lines((await inRepo(['rev-list', '--first-parent', '--no-merges', '--reverse', tip, ...(fork ? [`^${fork}`] : []), `^origin/${prod}`])).stdout);
        const cherry = lines((await inRepo(['cherry', `origin/${prod}`, tip, ...(fork ? [fork] : [])])).stdout);
        const missing = new Set(cherry.filter((line) => line.startsWith('+ ')).map((line) => line.slice(2).trim()));
        return own.filter((sha) => missing.has(sha));
      }

      const picked: ReleaseBuildResult['picked'] = [];
      /**
       * A ponta da branch da tarefa que sobe: a guardada quando a Subida foi
       * agendada (`head`), ou a de agora. Commits que chegaram depois ficam
       * para a próxima Subida.
       */
      async function tipOf(task: { branch: string; head?: string }): Promise<string> {
        if (task.head) {
          const known = await inRepo(['cat-file', '-e', `${task.head}^{commit}`]);
          if (known.code !== 0) throw new FixError('unexpected', `o commit guardado ${task.head.slice(0, 8)} da branch ${task.branch} não existe mais`);
          return task.head;
        }
        const resolved = await inRepo(['rev-parse', '--verify', `origin/${task.branch}^{commit}`]);
        if (resolved.code !== 0) throw fixProblem(resolved.stderr, 'no-base');
        return resolved.stdout.trim();
      }

      for (const task of tasks) {
        const commits: CommitRef[] = [];
        const head = await tipOf(task);
        for (const sha of await commitsOf(head)) {
          const commit = await subject(sha);
          const applied = await inRelease(['cherry-pick', '-x', '--allow-empty', '--keep-redundant-commits', sha], identity);
          if (applied.code !== 0) {
            const files = lines((await inRelease(['diff', '--name-only', '--diff-filter=U'])).stdout);
            await inRelease(['cherry-pick', '--abort']);
            picked.push({ taskId: task.taskId, commits, head });
            return { picked, leftOut: [], conflict: { taskId: task.taskId, commit, files }, pushed: false };
          }
          commits.push(commit);
        }
        picked.push({ taskId: task.taskId, commits, head });
      }

      // O que está em homologação e não sobe agora: de outras tarefas, que esperam a vez delas.
      const taken = new Set(picked.flatMap((entry) => entry.commits.map((commit) => commit.sha)));
      const subjects = new Set(picked.flatMap((entry) => entry.commits.map((commit) => commit.subject)));
      const leftOut: CommitRef[] = [];
      if (hml) {
        const waiting = lines((await inRepo(['cherry', `origin/${prod}`, `origin/${hml}`])).stdout)
          .filter((line) => line.startsWith('+ '))
          .map((line) => line.slice(2).trim());
        const merges = new Set(lines((await inRepo(['rev-list', '--merges', `origin/${hml}`, `^origin/${prod}`])).stdout));
        for (const sha of waiting.filter((each) => !taken.has(each) && !merges.has(each)).slice(-50)) {
          const commit = await subject(sha);
          if (!subjects.has(commit.subject)) leftOut.push(commit);
        }
      }

      if (taken.size === 0) return { picked, leftOut, pushed: false };
      // O commit guardado: é exatamente ele que sobe na hora marcada.
      const commit = (await inRelease(['rev-parse', 'HEAD'])).stdout.trim();
      const pushed = await inRelease(['push', '--quiet', '--force', 'origin', `HEAD:refs/heads/${name}`], await remoteConfig(signal));
      if (pushed.code !== 0) throw fixProblem(pushed.stderr, 'push-failed');
      return { picked, leftOut, pushed: true, commit };
    },

    async studyFacts({ path, signal }) {
      const root = resolve(path);
      // Só o topo do clone: os nomes, e o README, o package.json e a pasta de pipelines, se houver.
      const entries = await readdir(root, { withFileTypes: true });
      signal?.throwIfAborted();
      const names = entries.map((entry) => entry.name);
      const folders = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
      const read = async (name: string): Promise<string | undefined> => {
        const info = await stat(join(root, name)).catch(() => null);
        // Um arquivo grande demais não é um README nem um package.json de verdade.
        if (!info?.isFile() || info.size > 256 * 1024) return undefined;
        return readFile(join(root, name), 'utf8').catch(() => undefined);
      };
      const readmeName = names.find((name) => /^readme(\.md|\.markdown|\.txt)?$/i.test(name));
      const readme = readmeName ? readmeSummary((await read(readmeName)) ?? '') : undefined;
      const stacks = stacksOf(names);
      const packageJson = stacks.includes('node') ? await read('package.json') : undefined;
      const commands = packageJson ? nodeCommands(packageJson, nodeRunner(names)) : {};
      const pipelinePaths = [...names];
      for (const folder of folders.filter((name) => /^(\.azuredevops|\.pipelines|pipelines)$/i.test(name))) {
        const inside = await readdir(join(root, folder)).catch(() => [] as string[]);
        pipelinePaths.push(...inside.map((name) => `${folder}/${name}`));
      }
      const docker = names.find((name) => /^(dockerfile|docker-compose\.ya?ml|compose\.ya?ml)$/i.test(name));
      return {
        head: await headOf(root, options.git?.() ?? null, signal),
        ...(readme ? { readme } : {}),
        stacks,
        folders: codeFolders(folders),
        commands: Object.keys(commands).length > 0 ? commands : usualCommands(stacks, names),
        pipelines: pipelineFiles(pipelinePaths),
        ...(docker ? { docker } : {}),
      };
    },

    async codeVersion(path) {
      const git = options.git?.() ?? null;
      const head = await headOf(path, git);
      if (!git) return head;
      // Mudanças ainda sem commit também mudam o que a IA leria.
      const status = await runGit(git, ['status', '--porcelain=v1', '-uno'], { cwd: path, timeoutMs: 15_000 }).catch(() => null);
      if (!status || status.code !== 0) throw new Error('git status failed');
      if (!status.stdout.trim()) return head;
      const diff = await runGit(git, ['diff', 'HEAD'], { cwd: path, timeoutMs: 15_000 }).catch(() => null);
      if (!diff || diff.code !== 0) throw new Error('git diff failed');
      return `${head}+${createHash('sha256').update(diff.stdout).digest('hex').slice(0, 16)}`;
    },

    async pathExists(root, path) {
      // Só um caminho simples dentro do clone: nada que suba para fora dele, nada absoluto.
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

/**
 * O commit em que um clone está: pelo git, quando há um; senão, pelos arquivos
 * dele (HEAD, a ref, o packed-refs). Sem nada disso, o que o HEAD diz: muda
 * quando a branch muda, o que já basta para ler de novo.
 */
async function headOf(root: string, git: string | null, signal?: AbortSignal): Promise<string> {
  if (git) {
    const ran = await runGit(git, ['rev-parse', 'HEAD'], { cwd: root, signal, timeoutMs: 15_000 }).catch(() => null);
    const sha = ran?.code === 0 ? ran.stdout.trim() : '';
    if (/^[0-9a-f]{7,64}$/i.test(sha)) return sha;
  }
  let gitDir = join(root, '.git');
  const dotGit = await readFile(gitDir, 'utf8').catch(() => null);
  const pointed = dotGit === null ? undefined : gitDirOf(dotGit);
  if (pointed) gitDir = resolve(root, pointed);
  const head = (await readFile(join(gitDir, 'HEAD'), 'utf8').catch(() => '')).trim();
  const branch = branchOf(head);
  if (!branch) return head || 'sem-git';
  const loose = (await readFile(join(gitDir, 'refs', 'heads', ...branch.split('/')), 'utf8').catch(() => '')).trim();
  if (loose) return loose;
  const packed = await readFile(join(gitDir, 'packed-refs'), 'utf8').catch(() => '');
  const line = packed.split(/\r?\n/).find((entry) => entry.endsWith(` refs/heads/${branch}`));
  return line?.split(' ')[0] ?? head;
}

/** Os commits de `git log --source --format=%x1e%H%x1f%aI%x1f%S%x1f%s`: o mais novo primeiro, a branch sem `refs/heads/`. */
export function parseSessionLog(stdout: string): SessionCommit[] {
  return stdout
    .split('\x1e')
    .map((record) => record.trim())
    .filter(Boolean)
    .map((record) => {
      const [sha = '', at = '', source = '', ...subject] = record.split('\x1f');
      const branch = source.replace(/^refs\/heads\//, '').trim();
      const when = Date.parse(at.trim());
      return { sha: sha.trim(), at: Number.isNaN(when) ? '' : new Date(when).toISOString(), subject: subject.join('\x1f').trim(), ...(branch && !branch.startsWith('refs/') ? { branch } : {}) };
    })
    .filter((commit) => /^[0-9a-f]{7,64}$/i.test(commit.sha) && commit.at !== '');
}
