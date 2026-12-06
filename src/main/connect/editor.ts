import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';

/**
 * O VS Code deste computador. No Windows, o Code.exe em si (o code.cmd do PATH
 * fica uma pasta abaixo dele): assim nenhum shell entra no meio e um caminho
 * com espaço ou com & chega inteiro.
 */
export function findVsCode(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, exists: (path: string) => boolean = existsSync): string | null {
  const override = env['HARNESS_EDITOR'];
  if (override) return override;
  const folders = (env['PATH'] ?? env['Path'] ?? '').split(delimiter).filter(Boolean);
  if (platform === 'win32') {
    for (const folder of folders) {
      if (exists(join(folder, 'code.cmd'))) {
        const exe = join(dirname(folder), 'Code.exe');
        if (exists(exe)) return exe;
      }
    }
    for (const base of [env['LOCALAPPDATA'] && join(env['LOCALAPPDATA'], 'Programs'), env['ProgramFiles']]) {
      const exe = base ? join(base, 'Microsoft VS Code', 'Code.exe') : '';
      if (exe && exists(exe)) return exe;
    }
    return null;
  }
  const extra = platform === 'darwin' ? ['/usr/local/bin', '/opt/homebrew/bin', '/Applications/Visual Studio Code.app/Contents/Resources/app/bin'] : ['/usr/bin', '/usr/local/bin', '/snap/bin'];
  for (const folder of [...folders, ...extra]) {
    if (exists(join(folder, 'code'))) return join(folder, 'code');
  }
  return null;
}

/** Abre as pastas numa janela do VS Code; sem ele, abre a primeira pasta. */
export async function openInEditor(paths: string[], openFolder: (path: string) => Promise<string>, code: string | null = findVsCode()): Promise<'vscode' | 'folder'> {
  if (code && paths.length > 0) {
    const opened = await new Promise<boolean>((resolve) => {
      const child = spawn(code, ['--new-window', ...paths], { detached: true, stdio: 'ignore', windowsHide: true });
      child.once('error', () => resolve(false));
      child.once('spawn', () => {
        child.unref();
        resolve(true);
      });
    });
    if (opened) return 'vscode';
  }
  if (paths[0]) await openFolder(paths[0]);
  return 'folder';
}
