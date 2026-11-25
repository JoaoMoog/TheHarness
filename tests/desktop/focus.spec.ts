import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { closeApp, keptState, launchApp } from './app';

/**
 * The task the person is on follows the branch they check out: switching to
 * `feature/101-…` makes the card 101's task the one, with its clock running.
 * The clone here is only git's own files, which is all the app reads.
 */

const NEW_TASK = { summary: '', acceptance: [], priority: 2, repositories: [], review: { status: 'none' }, clientValidation: 'not-sent', documents: [], history: [] };

async function withClone(settings: Record<string, unknown> = {}, head = 'ref: refs/heads/main\n'): Promise<{ dataDir: string; clone: string }> {
  const dataDir = await mkdtemp(join(tmpdir(), 'harness-test-'));
  const clone = join(dataDir, 'codigo', 'portal-api');
  await mkdir(join(clone, '.git'), { recursive: true });
  await mkdir(join(dataDir, 'dados'), { recursive: true });
  await writeFile(join(clone, '.git', 'config'), '[remote "origin"]\n\turl = https://dev.azure.com/empresa/Pagamentos/_git/portal-api\n');
  await writeFile(join(clone, '.git', 'HEAD'), head);
  const now = new Date().toISOString();
  await writeFile(
    join(dataDir, 'dados', 'state.json'),
    JSON.stringify({
      version: 4,
      tasks: [
        { id: 't-101', cardId: 101, title: 'Limite do PIX por horário', stage: 'todo', lastActivityAt: now, ...NEW_TASK },
        { id: 't-102', cardId: 102, title: 'Extrato em PDF', stage: 'doing', lastActivityAt: now, ...NEW_TASK },
      ],
      inbox: [],
      pending: [],
      systems: [{ id: 'portal', name: 'Portal de Pagamentos MM', repositoryIds: ['portal-api'], aiAllowed: false }],
      repositories: [{ id: 'portal-api', name: 'portal-api', azureProject: 'Pagamentos', localPath: clone, baseBranch: 'main', environmentBranches: {} }],
      settings,
      variables: {},
      brain: [],
      azureProjects: [],
      connections: [{ id: 'folders', connected: true, detail: join(dataDir, 'codigo'), checkedAt: now }],
      aiUsage: { month: now.slice(0, 7), used: 0 },
    }),
  );
  return { dataDir, clone };
}

const checkout = (clone: string, branch: string): Promise<void> => writeFile(join(clone, '.git', 'HEAD'), `ref: refs/heads/${branch}\n`);

test('checking out a task\'s branch makes it the one the person is on, and starts it', async () => {
  const { dataDir, clone } = await withClone();
  const launched = await launchApp('ok', { dataDir, env: { HARNESS_BRANCH_LOOK_MS: '400' } });
  try {
    await checkout(clone, 'feature/101-limite-pix');
    await expect.poll(async () => (await keptState(dataDir)).focus?.taskId, { timeout: 8000 }).toBe('t-101');
    const kept = await keptState(dataDir);
    expect(kept.focus?.how).toBe('branch');
    expect(kept.tasks.find((task) => task.id === 't-101')?.stage).toBe('doing');
    expect(kept.repositories[0]?.localBranch).toBe('feature/101-limite-pix');

    // Another task's branch: the first one keeps its time, the second is on now.
    await checkout(clone, 'bugfix/102');
    await expect.poll(async () => (await keptState(dataDir)).focus?.taskId, { timeout: 8000 }).toBe('t-102');
    expect((await keptState(dataDir)).tasks.find((task) => task.id === 't-101')?.time?.stretches).toHaveLength(1);

    // A branch of no task changes nothing.
    await checkout(clone, 'develop');
    await expect.poll(async () => (await keptState(dataDir)).repositories[0]?.localBranch, { timeout: 8000 }).toBe('develop');
    expect((await keptState(dataDir)).focus?.taskId).toBe('t-102');
  } finally {
    await closeApp(launched);
  }
  // Closing stops the clock: nothing stays "on" in the file.
  const closed = await keptState(dataDir);
  expect(closed.focus).toBeUndefined();
  expect(closed.paused).toMatchObject({ taskId: 't-102', why: 'quit' });
});

test('opening the app on a task\'s branch moves nothing, and the person can turn following off', async () => {
  const { dataDir, clone } = await withClone({ followBranch: false }, 'ref: refs/heads/feature/101-limite-pix\n');
  const launched = await launchApp('ok', { dataDir, env: { HARNESS_BRANCH_LOOK_MS: '400' } });
  try {
    await expect.poll(async () => (await keptState(dataDir)).repositories[0]?.localBranch, { timeout: 8000 }).toBe('feature/101-limite-pix');
    expect((await keptState(dataDir)).focus).toBeUndefined();
    await checkout(clone, 'bugfix/102');
    await expect.poll(async () => (await keptState(dataDir)).repositories[0]?.localBranch, { timeout: 8000 }).toBe('bugfix/102');
    expect((await keptState(dataDir)).focus).toBeUndefined();
  } finally {
    await closeApp(launched);
  }
});
