import { mkdir, readFile, readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, isAbsolute, join, resolve, sep } from 'node:path';
import { CloneError, FixError } from '@shared/engine/services';
import type { FoundRepository, ReposService } from '@shared/engine/services';
import { sameRepository } from '@shared/rules/azure-urls';
import { patHeader, runGit } from './git';
import { branchOf, gitDirOf, originOf } from '@shared/rules/git-files';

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
  /** O token pessoal do Azure DevOps, quando a pessoa guardou um. */
  pat?: () => string | undefined;
  /** O proxy de Administração, quando há um. */
  proxy?: () => string | undefined;
  /** Onde ficam as pastas das correções (worktrees do Git), fora dos clones da pessoa. */
  worktrees?: string;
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

export function createReposService(options: ReposOptions = {}): ReposService {
  const home = options.home ?? homedir();
  const platform = options.platform ?? process.platform;
  const maxDepth = options.depth ?? 3;
  const timeLimitMs = options.timeLimitMs ?? 5000;
  const folderLimit = options.folderLimit ?? 5000;
  /** O token no cabeçalho e o proxy, para o que fala com o servidor. Nunca na URL nem no .git/config. */
  const remoteConfig = (): Record<string, string> => {
    const pat = options.pat?.();
    const proxy = options.proxy?.();
    return { ...(pat ? patHeader(pat) : {}), ...(proxy ? { 'http.proxy': proxy } : {}) };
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
        Boolean(there && (there.remoteUrl === remoteUrl || sameRepository(there.remoteUrl, remoteUrl)));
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

      const pat = options.pat?.();
      const proxy = options.proxy?.();
      const ran = await runGit(git, ['clone', '--quiet', remoteUrl, target], {
        signal,
        timeoutMs: 30 * 60_000,
        config: { ...(pat ? patHeader(pat) : {}), ...(proxy ? { 'http.proxy': proxy } : {}) },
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
      const remote = remoteConfig();
      // A base como está no servidor agora, não como estava no último pull da pessoa.
      const fetched = await runGit(git, ['fetch', '--quiet', 'origin', base], { cwd: path, signal, timeoutMs: 10 * 60_000, config: remote });
      if (fetched.code !== 0) throw fixProblem(fetched.stderr, 'no-base');
      const folder = join(options.worktrees ?? join(home, '.mharness', 'worktrees'), `${basename(path)}-${branch.replace(/[^\w.-]+/g, '-')}`);
      // Uma pasta de antes, para esta mesma branch, é continuada: o que a IA já mudou nela fica.
      if (await stat(join(folder, '.git')).then(() => true, () => false)) return { worktree: folder };
      await mkdir(join(folder, '..'), { recursive: true });
      const added = await runGit(git, ['worktree', 'add', '--quiet', '--no-track', '-B', branch, folder, `origin/${base}`], { cwd: path, signal });
      if (added.code !== 0) throw new FixError('unexpected', added.stderr.trim().slice(0, 300));
      return { worktree: folder };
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
      const identity: Record<string, string> = named ? {} : { 'user.name': 'mharness', 'user.email': 'mharness@localhost' };
      const committed = await run(['commit', '--quiet', '--no-verify', '-m', message], identity);
      if (committed.code !== 0) throw new FixError('unexpected', committed.stderr.trim().slice(0, 300));
      const pushed = await run(['push', '--quiet', '-u', 'origin', `HEAD:refs/heads/${branch}`], remoteConfig());
      if (pushed.code !== 0) throw fixProblem(pushed.stderr, 'push-failed');
      return { changedFiles };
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
