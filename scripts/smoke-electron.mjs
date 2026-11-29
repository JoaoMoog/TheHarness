// Abre escondido o app já gerado, confere que a interface foi desenhada e sai
// com o veredito do app. Rode `npm run build` antes.
//
// Com HARNESS_EXE definido, confere esse programa empacotado em vez do build em
// out/: o conteúdo do instalador, exatamente como a pessoa o receberia.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const packaged = process.env.HARNESS_EXE;

if (packaged ? !existsSync(packaged) : !existsSync(new URL('../out/main/index.js', import.meta.url))) {
  console.error(packaged ? `smoke: ${packaged} not found.` : 'smoke: no build found. Run "npm run build" first.');
  process.exit(1);
}

/** O programa empacotado, ou o binário do Electron (baixado no primeiro uso) rodando o build. */
const electron = packaged ?? require('electron');

const args = packaged ? ['--smoke'] : ['.', '--smoke'];
// A sandbox do Chromium não sobe como root nem na maioria dos runners de CI.
const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
if (process.platform === 'linux' && (isRoot || process.env.CI)) args.push('--no-sandbox');

// Uma máquina Linux sem tela precisa de uma tela virtual.
const needsDisplay = process.platform === 'linux' && !process.env.DISPLAY;
const [command, commandArgs] = needsDisplay ? ['xvfb-run', ['-a', electron, ...args]] : [electron, args];

const child = spawn(command, commandArgs, { stdio: 'inherit' });
child.on('error', (error) => {
  console.error(`smoke: could not start the app (${error.message})`);
  process.exit(1);
});
child.on('exit', (code) => process.exit(code ?? 1));
