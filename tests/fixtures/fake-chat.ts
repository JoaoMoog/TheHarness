import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

/**
 * A conversa de mentira numa janela só dela, para os testes que precisam de uma
 * janela de verdade numa área de trabalho de verdade do Windows: um programa
 * pequeno à parte (tests/win/fake-chat-main.cjs) que mostra
 * tests/fixtures/fake-chat.html.
 *
 * Os caminhos partem da raiz do repositório, onde todo executor de testes começa.
 */

export interface FakeChat {
  /** A primeira mensagem, nos pixels da própria tela (a medida que o leitor usa). */
  point: { x: number; y: number };
  /** O mesmo lugar, na unidade que as janelas usam. */
  dip: { x: number; y: number };
  scale: number;
  /** O monitor em que a janela está, na unidade que as janelas usam. */
  display: { x: number; y: number; width: number; height: number };
  /** O processo dono da janela. */
  pid: number;
  close(): void;
}

const OPEN_MS = 60_000;

export function openFakeChat(): Promise<FakeChat> {
  const root = process.cwd();
  const electron = createRequire(join(root, 'package.json'))('electron') as unknown as string;
  // O sandbox do próprio Chromium não abre como root nem na maioria das máquinas de CI com Linux.
  const flags = process.platform === 'linux' ? ['--no-sandbox'] : [];
  const child: ChildProcess = spawn(electron, [join(root, 'tests', 'win', 'fake-chat-main.cjs'), ...flags], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const close = (): void => void child.kill();

  return new Promise((resolve, reject) => {
    // Tudo o que o programa da janela disse, para quando ela não abre.
    const said: string[] = [];
    const giveUp = (why: string): void => {
      clearTimeout(timer);
      close();
      reject(new Error(`the fake conversation did not open: ${why}\n${said.join('\n').slice(-3000)}`));
    };
    const timer = setTimeout(() => giveUp(`nothing after ${OPEN_MS} ms`), OPEN_MS);

    createInterface({ input: child.stderr! }).on('line', (line) => said.push(`err: ${line}`));
    createInterface({ input: child.stdout! }).on('line', (line) => {
      said.push(`out: ${line}`);
      if (!line.startsWith('{')) return;
      const message = JSON.parse(line) as Partial<FakeChat> & { error?: string };
      if (message.error || !message.point || !message.dip || !message.display) return giveUp(message.error ?? 'no point');
      clearTimeout(timer);
      resolve({ point: message.point, dip: message.dip, scale: message.scale ?? 1, display: message.display, pid: message.pid ?? 0, close });
    });
    child.on('error', (error) => giveUp(error.message));
    child.on('exit', (code, signal) => giveUp(`it closed (code ${code}, signal ${signal})`));
  });
}

/**
 * Põe o mouse de verdade em algum ponto da tela (só no Windows). Um clique feito
 * por um teste dentro de uma das páginas do app não o move, e o leitor olha para
 * onde o mouse está de fato.
 */
export function moveMouseTo(point: { x: number; y: number }): void {
  const script = [
    'Add-Type -AssemblyName System.Windows.Forms',
    `[System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point(${Math.round(point.x)}, ${Math.round(point.y)})`,
    '$p = [System.Windows.Forms.Cursor]::Position',
    'Write-Output "$($p.X),$($p.Y)"',
  ].join('; ');
  const result = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8' });
  const landed = result.stdout?.trim();
  if (result.status !== 0 || landed !== `${Math.round(point.x)},${Math.round(point.y)}`) {
    throw new Error(`the mouse did not go to ${point.x},${point.y}: ${landed} ${result.stderr ?? ''}`);
  }
}
