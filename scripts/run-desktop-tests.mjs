// Roda os testes que abrem o app de verdade. Gera o app antes e, numa máquina
// Linux sem tela, dá a ele uma tela virtual de tamanho conhecido.
import { spawnSync } from 'node:child_process';

const run = (command, args) => {
  const result = spawnSync(command, args, { stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.status !== 0) process.exit(result.status ?? 1);
};

run('npm', ['run', 'build']);

const playwright = ['playwright', 'test', '--config', 'playwright.desktop.config.ts', '--trace', 'off', ...process.argv.slice(2)];
const needsDisplay = process.platform === 'linux' && !process.env.DISPLAY;
if (needsDisplay) run('xvfb-run', ['-a', '-s', '-screen 0 1280x800x24', 'npx', ...playwright]);
else run('npx', playwright);
