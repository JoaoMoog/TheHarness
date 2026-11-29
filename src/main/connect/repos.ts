import { readFile, readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve, sep } from 'node:path';
import type { FoundRepository, ReposService } from '@shared/engine/services';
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
