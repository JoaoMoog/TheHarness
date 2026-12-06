import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { closeApp, keptState, launchApp } from './app';

/**
 * "Começar" com o Git de verdade: num sistema com um repositório só, um clique
 * cria a branch da tarefa a partir da develop do servidor, faz o checkout e
 * a tarefa vai para "Fazendo".
 */

const NEW_TASK = { summary: '', acceptance: [], priority: 2, repositories: [], review: { status: 'none' }, clientValidation: 'not-sent', documents: [], history: [] };

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' }).trim();

test('um clique em "Começar" cria a branch a partir da develop do servidor e faz o checkout', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'harness-test-'));
  const origin = join(dataDir, 'origem.git');
  const clone = join(dataDir, 'codigo', 'portal-api');
  await mkdir(join(dataDir, 'codigo'), { recursive: true });
  git(dataDir, 'init', '--quiet', '--bare', '-b', 'main', origin);
  git(join(dataDir, 'codigo'), 'clone', '--quiet', origin, clone);
  await writeFile(join(clone, 'A.cs'), 'main\n');
  git(clone, 'add', '-A');
  git(clone, 'commit', '--quiet', '-m', 'main');
  git(clone, 'push', '--quiet', 'origin', 'HEAD:main');
  // A develop do servidor tem um commit que este computador ainda não viu.
  await writeFile(join(clone, 'A.cs'), 'dev\n');
  git(clone, 'commit', '--quiet', '-am', 'dev');
  git(clone, 'push', '--quiet', 'origin', 'HEAD:develop');
  git(clone, 'reset', '--quiet', '--hard', 'HEAD~1');

  const now = new Date().toISOString();
  await mkdir(join(dataDir, 'dados'), { recursive: true });
  await writeFile(
    join(dataDir, 'dados', 'state.json'),
    JSON.stringify({
      version: 4,
      tasks: [{ id: 't-101', cardId: 101, title: 'Limite do PIX por horário', stage: 'todo', systemId: 'portal', lastActivityAt: now, ...NEW_TASK }],
      inbox: [],
      pending: [],
      systems: [{ id: 'portal', name: 'Portal de Pagamentos MM', repositoryIds: ['portal-api'], aiAllowed: false }],
      repositories: [{ id: 'portal-api', name: 'portal-api', azureProject: 'Pagamentos', localPath: clone, baseBranch: 'main', environmentBranches: { dev: 'develop' } }],
      settings: {},
      variables: {},
      brain: [],
      azureProjects: [],
      connections: [{ id: 'folders', connected: true, detail: join(dataDir, 'codigo'), checkedAt: now }],
      aiUsage: { month: now.slice(0, 7), used: 0 },
    }),
  );

  const launched = await launchApp({ dataDir });
  try {
    const { window } = launched;
    await window.getByRole('button', { name: 'Começar: Limite do PIX por horário' }).click();
    await expect(window.getByRole('status')).toContainText('Tarefa iniciada: a branch está pronta');
    await expect(window.getByRole('dialog')).toHaveCount(0);

    const branch = git(clone, 'rev-parse', '--abbrev-ref', 'HEAD');
    expect(branch).toMatch(/^feature\/101-/);
    // No Windows, o git pode trocar os fins de linha ao fazer o checkout.
    expect((await readFile(join(clone, 'A.cs'), 'utf8')).replace(/\r\n/g, '\n')).toBe('dev\n');
    await expect.poll(async () => (await keptState(dataDir)).tasks[0]?.stage).toBe('doing');
    expect((await keptState(dataDir)).tasks[0]?.repositories).toMatchObject([{ repositoryId: 'portal-api', branch }]);
  } finally {
    await closeApp(launched);
  }
});
