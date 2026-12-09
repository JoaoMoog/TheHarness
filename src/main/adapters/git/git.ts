import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';

/**
 * O Git deste computador, do jeito que a pessoa já usa: o login dele (no
 * Windows, o Git Credential Manager, que entra no Azure DevOps pelo navegador)
 * e as configurações dele. O app só acrescenta, por comando, o que precisa:
 * o token pessoal do Azure DevOps quando a pessoa guardou um, e o proxy de
 * Administração. Nada disso fica gravado na configuração do clone.
 */

export interface GitRan {
  code: number | null;
  stdout: string;
  stderr: string;
}

export interface GitOptions {
  cwd?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Configurações só deste comando (`git -c nome=valor`). */
  config?: Record<string, string>;
  /** Variáveis de ambiente só deste comando (por exemplo, um GIT_INDEX_FILE à parte). */
  env?: Record<string, string>;
}

/** Onde está o Git, ou null quando este computador não tem. */
export function findGit(env: NodeJS.ProcessEnv = process.env, exists: (path: string) => boolean = existsSync): string | null {
  const override = env['HARNESS_GIT'];
  if (override) return override;
  const windows = process.platform === 'win32';
  const name = windows ? 'git.exe' : 'git';
  const folders = (env['PATH'] ?? env['Path'] ?? '').split(delimiter).filter(Boolean);
  if (windows) {
    for (const base of [env['ProgramFiles'], env['ProgramFiles(x86)'], env['LOCALAPPDATA'] && join(env['LOCALAPPDATA'], 'Programs')]) {
      if (base) folders.push(join(base, 'Git', 'cmd'));
    }
  } else folders.push('/usr/bin', '/usr/local/bin', '/opt/homebrew/bin');
  for (const folder of folders) {
    const path = join(folder, name);
    if (exists(path)) return path;
  }
  return null;
}

const MAX_OUTPUT = 4 * 1024 * 1024;

/** Roda o Git sem janela e sem perguntas no terminal; o que ele imprime nunca é anotado. */
export function runGit(git: string, args: readonly string[], options: GitOptions = {}): Promise<GitRan> {
  const config = Object.entries(options.config ?? {}).flatMap(([name, value]) => ['-c', `${name}=${value}`]);
  return new Promise((resolve, reject) => {
    const child = spawn(git, [...config, ...args], {
      cwd: options.cwd,
      windowsHide: true,
      env: { ...process.env, ...options.env, GIT_TERMINAL_PROMPT: '0', LANG: 'C', LC_ALL: 'C' },
      signal: options.signal,
      timeout: options.timeoutMs ?? 120_000,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      if (stdout.length < MAX_OUTPUT) stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < MAX_OUTPUT) stderr += chunk.toString('utf8');
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

/** O cabeçalho que leva o login do Azure DevOps (Bearer do login da pessoa, ou Basic do token pessoal) num comando só. */
export function authHeader(authorization: string): Record<string, string> {
  return { 'http.extraHeader': `Authorization: ${authorization}` };
}
