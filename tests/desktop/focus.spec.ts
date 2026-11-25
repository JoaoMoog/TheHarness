import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
// @ts-expect-error: a plain JavaScript stand-in, shared with the unit tests.
import { startFakeAzure } from '../fixtures/fake-azure.mjs';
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

const FAKE_AZ = resolve(process.platform === 'win32' ? 'tests/fixtures/fake-az/az.cmd' : 'tests/fixtures/fake-az/az');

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

test('the card follows: the branch moves it to Active, "onde parei" becomes its comment, the hours go up', async () => {
  const fake = (await startFakeAzure()) as {
    org: string;
    calls: Array<{ method: string; path: string; body?: string }>;
    cards: Array<{ id: number; rev: number; fields: Record<string, unknown> }>;
    comments: Map<number, Array<{ id: number; text: string }>>;
    close(): Promise<void>;
  };
  const { dataDir, clone } = await withClone();
  // The stand-in Azure CLI is signed in already.
  const azDir = await mkdtemp(join(tmpdir(), 'fake-az-'));
  await writeFile(join(azDir, 'signed-in'), '');
  const statePath = join(dataDir, 'dados', 'state.json');
  const state = JSON.parse(await readFile(statePath, 'utf8'));
  state.tasks = [
    { id: 't-102', cardId: 102, title: 'Tela de extrato lenta', stage: 'todo', lastActivityAt: new Date().toISOString(), ...NEW_TASK, card: { url: `${fake.org}/Pagamentos/_workitems/edit/102`, state: 'New', category: 'proposed', type: 'Bug', rev: 1 } },
    // A task of the person's own, on a branch the app made for it.
    { id: 't-local', title: 'Ajuste do rodapé', stage: 'doing', lastActivityAt: new Date().toISOString(), ...NEW_TASK, repositories: [{ repositoryId: 'portal-api', branch: 'feature/ajuste-rodape', unsentChanges: 0, changedFiles: 0 }] },
  ];
  state.systems = [{ id: 'pagamentos', name: 'Pagamentos', cards: { azureProject: 'Pagamentos', board: 'Pagamentos Team' }, code: { azureProject: 'Pagamentos' }, pipelines: { azureProject: 'Pagamentos' }, repositoryIds: ['portal-api'], pipelineIds: [], aiAllowed: false }];
  state.variables = { AZURE_DEVOPS_ORG: { value: fake.org, source: 'you' } };
  state.connections.push({ id: 'azure', connected: true, account: 'ana.souza@cliente.example', method: 'az', checkedAt: new Date().toISOString() });
  await writeFile(statePath, JSON.stringify(state));

  const launched = await launchApp('ok', {
    dataDir,
    // Pieces of time of 3 seconds instead of 15 minutes.
    env: { HARNESS_BRANCH_LOOK_MS: '400', HARNESS_AZ: FAKE_AZ, FAKE_AZ_DIR: azDir, HARNESS_HOURS_STEP_MIN: '0.05' },
  });
  const card = (): { rev: number; fields: Record<string, unknown> } => fake.cards.find((each) => each.id === 102)!;
  try {
    const { app, window } = launched;
    // The corner says what the person is on now, and that the card moved: "Desfazer" stays on offer.
    const appearing = app.waitForEvent('window');
    await checkout(clone, 'bugfix/102-extrato');
    await expect.poll(() => card().fields['System.State'], { timeout: 10_000 }).toBe('Active');
    const corner = (await appearing).getByRole('region', { name: 'Agora' });
    await expect(corner).toContainText('Agora: Tela de extrato lenta');
    await expect(corner).toContainText('O card 102 foi para Active.');
    await expect(corner.getByRole('button', { name: 'Desfazer' })).toBeVisible();

    // Where the person stopped, written on the task, goes to the card as the day's comment.
    await window.evaluate(() => {
      location.hash = '#tarefa-102';
    });
    await window.getByRole('button', { name: 'Anotar onde parei' }).click();
    const box = window.getByRole('textbox', { name: /Onde parei/ });
    await box.fill('Achei a consulta lenta; falta o índice.');
    await box.press('Enter');
    await expect.poll(() => fake.comments.get(102)?.map((comment) => comment.text).join(' ') ?? '', { timeout: 10_000 }).toContain('Achei a consulta lenta; falta o índice.');

    // A few seconds on it, then the person moves to another task's branch: the corner asks where they stopped on this one.
    await window.waitForTimeout(3500);
    await checkout(clone, 'feature/ajuste-rodape');
    await expect(corner).toContainText('Agora: Ajuste do rodapé');
    const left = corner.getByRole('textbox', { name: 'Onde você parou em "Tela de extrato lenta"?' });
    await expect(left).toHaveValue('Achei a consulta lenta; falta o índice.');
    await left.fill('Índice criado; falta medir de novo.');
    await left.press('Enter');
    await expect.poll(async () => (await keptState(dataDir)).tasks.find((each) => each.id === 't-102')?.stoppedAt?.note, { timeout: 8000 }).toBe('Índice criado; falta medir de novo.');
    // The same comment of the day, changed: not a second one.
    await expect.poll(() => fake.comments.get(102)?.at(-1)?.text ?? '', { timeout: 10_000 }).toContain('Índice criado; falta medir de novo.');
    expect(fake.comments.get(102)).toHaveLength(1);

    // The time on it went to the card's hours.
    await expect.poll(() => Number(card().fields['Microsoft.VSTS.Scheduling.CompletedWork']), { timeout: 10_000 }).toBeGreaterThan(1);
    expect(Number(card().fields['Microsoft.VSTS.Scheduling.RemainingWork'])).toBeLessThan(4);

    // "Concluir" says first where the card goes (a bug here has no "Resolved": it closes), and moves it with the second click.
    await window.evaluate(() => {
      location.hash = '#tarefa-102';
    });
    await window.getByRole('button', { name: 'Concluir: Tela de extrato lenta' }).click();
    const asking = window.getByRole('group', { name: 'Concluir: Tela de extrato lenta' });
    await expect(asking).toContainText('O card 102 vai de Active para Closed no Azure.');
    await asking.getByRole('button', { name: 'Concluir' }).click();
    await expect.poll(() => card().fields['System.State'], { timeout: 10_000 }).toBe('Closed');
    await expect.poll(async () => (await keptState(dataDir)).tasks.find((each) => each.id === 't-102')?.stage, { timeout: 8000 }).toBe('done');

    // Each change went only if the card was still as read.
    const changes = fake.calls.filter((call) => call.method === 'PATCH' && call.path.endsWith('/workitems/102'));
    expect(changes.length).toBeGreaterThanOrEqual(3);
    expect(changes.every((call) => JSON.parse(call.body ?? '[]')[0]?.op === 'test')).toBe(true);
  } finally {
    await closeApp(launched);
    await fake.close();
  }
});
