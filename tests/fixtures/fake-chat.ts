import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

/**
 * The fake conversation in a window of its own, for the tests that need a
 * real window on a real Windows desktop: a separate small program
 * (tests/win/fake-chat-main.cjs) showing tests/fixtures/fake-chat.html.
 *
 * Paths are taken from the repository's root, where every test runner starts.
 */

export interface FakeChat {
  /** The first message, in the screen's own pixels (what the reader speaks). */
  point: { x: number; y: number };
  /** The same place in the units windows use. */
  dip: { x: number; y: number };
  scale: number;
  /** The display the window is on, in the units windows use. */
  display: { x: number; y: number; width: number; height: number };
  /** The process the window belongs to. */
  pid: number;
  close(): void;
}

const OPEN_MS = 60_000;

export function openFakeChat(): Promise<FakeChat> {
  const root = process.cwd();
  const electron = createRequire(join(root, 'package.json'))('electron') as unknown as string;
  // Chromium's own sandbox cannot start as root or on most CI machines running Linux.
  const flags = process.platform === 'linux' ? ['--no-sandbox'] : [];
  const child: ChildProcess = spawn(electron, [join(root, 'tests', 'win', 'fake-chat-main.cjs'), ...flags], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const close = (): void => void child.kill();

  return new Promise((resolve, reject) => {
    // Everything the window's program said, for when it does not open.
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
 * Puts the real mouse somewhere on the screen (Windows only). A click made by
 * a test inside one of the app's pages does not move it, and the reader looks
 * at where the mouse really is.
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
