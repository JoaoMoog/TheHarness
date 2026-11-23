// Opens the built desktop app hidden, checks that the interface rendered, and
// exits with the app's verdict. Run `npm run build` first.
//
// With HARNESS_EXE set, it checks that packaged program instead of the build
// in out/: the installer's contents, exactly as a person would get them.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const packaged = process.env.HARNESS_EXE;

if (packaged ? !existsSync(packaged) : !existsSync(new URL('../out/main/index.js', import.meta.url))) {
  console.error(packaged ? `smoke: ${packaged} not found.` : 'smoke: no build found. Run "npm run build" first.');
  process.exit(1);
}

/** The packaged program, or the Electron binary (downloaded on first use) running the build. */
const electron = packaged ?? require('electron');

const args = packaged ? ['--smoke'] : ['.', '--smoke'];
// Chromium's sandbox cannot start as root or on most CI runners.
const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
if (process.platform === 'linux' && (isRoot || process.env.CI)) args.push('--no-sandbox');

// A Linux machine without a screen needs a virtual one.
const needsDisplay = process.platform === 'linux' && !process.env.DISPLAY;
const [command, commandArgs] = needsDisplay ? ['xvfb-run', ['-a', electron, ...args]] : [electron, args];

const child = spawn(command, commandArgs, { stdio: 'inherit' });
child.on('error', (error) => {
  console.error(`smoke: could not start the app (${error.message})`);
  process.exit(1);
});
child.on('exit', (code) => process.exit(code ?? 1));
