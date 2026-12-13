// Reescreve o guia (docs/guia.html) e o README a partir da ajuda do app.
// Roda o mesmo teste que confere os dois, com GERAR_DOCS=1 (funciona no Windows também).
import { spawnSync } from 'node:child_process';

const result = spawnSync('npx', ['vitest', 'run', 'tests/unit/docs-gerados.test.ts'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, GERAR_DOCS: '1' },
});
process.exit(result.status ?? 1);
