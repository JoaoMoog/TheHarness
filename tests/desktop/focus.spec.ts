import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
// @ts-expect-error: um substituto em JavaScript puro, compartilhado com os testes de unidade.
import { startFakeAzure } from '../fixtures/fake-azure.mjs';
import { closeApp, keptState, launchApp } from './app';

/**
 * A tarefa em que a pessoa está segue a branch em que ela faz checkout: trocar
 * para `feature/101-…` faz da tarefa do card 101 a atual, com o relógio correndo.
 * O clone aqui são só os arquivos do próprio git, que é tudo o que o app lê.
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

test('fazer checkout da branch de uma tarefa a torna a tarefa atual e a começa', async () => {
  const { dataDir, clone } = await withClone();
  const launched = await launchApp('ok', { dataDir, env: { HARNESS_BRANCH_LOOK_MS: '400' } });
  try {
    await checkout(clone, 'feature/101-limite-pix');
    await expect.poll(async () => (await keptState(dataDir)).focus?.taskId, { timeout: 8000 }).toBe('t-101');
    const kept = await keptState(dataDir);
    expect(kept.focus?.how).toBe('branch');
    expect(kept.tasks.find((task) => task.id === 't-101')?.stage).toBe('doing');
    expect(kept.repositories[0]?.localBranch).toBe('feature/101-limite-pix');

    // A branch de outra tarefa: agora a atual é a segunda. Nada é cronometrado em nenhuma das duas.
    await checkout(clone, 'bugfix/102');
    await expect.poll(async () => (await keptState(dataDir)).focus?.taskId, { timeout: 8000 }).toBe('t-102');
    expect((await keptState(dataDir)).tasks.find((task) => task.id === 't-101')).not.toHaveProperty('time');

    // Uma branch que não é de nenhuma tarefa não muda nada.
    await checkout(clone, 'develop');
    await expect.poll(async () => (await keptState(dataDir)).repositories[0]?.localBranch, { timeout: 8000 }).toBe('develop');
    expect((await keptState(dataDir)).focus?.taskId).toBe('t-102');
  } finally {
    await closeApp(launched);
  }
  // Fechar mantém a tarefa atual: não há relógio para parar.
  const closed = await keptState(dataDir);
  expect(closed.focus?.taskId).toBe('t-102');
  expect(closed).not.toHaveProperty('paused');
});

test('abrir o app na branch de uma tarefa não muda nada, e a pessoa pode deixar de seguir a branch', async () => {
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

test('o card acompanha: a branch o leva para Active, "onde parei" vira comentário dele, e as horas dele ficam como estão', async () => {
  const fake = (await startFakeAzure()) as {
    org: string;
    calls: Array<{ method: string; path: string; body?: string }>;
    cards: Array<{ id: number; rev: number; fields: Record<string, unknown> }>;
    comments: Map<number, Array<{ id: number; text: string }>>;
    close(): Promise<void>;
  };
  const { dataDir, clone } = await withClone();
  // O Azure CLI de mentira já está com o login feito.
  const azDir = await mkdtemp(join(tmpdir(), 'fake-az-'));
  await writeFile(join(azDir, 'signed-in'), '');
  const statePath = join(dataDir, 'dados', 'state.json');
  const state = JSON.parse(await readFile(statePath, 'utf8'));
  state.tasks = [
    // Onde a pessoa parou, dito numa Conversa anterior (o comentário de ontem foi naquela hora).
    {
      id: 't-102',
      cardId: 102,
      title: 'Tela de extrato lenta',
      stage: 'todo',
      lastActivityAt: new Date().toISOString(),
      ...NEW_TASK,
      stoppedAt: { note: 'Comecei pela consulta.', at: new Date(Date.now() - 86_400_000).toISOString() },
      card: { url: `${fake.org}/Pagamentos/_workitems/edit/102`, state: 'New', category: 'proposed', type: 'Bug', rev: 1 },
    },
    // Uma tarefa da própria pessoa, numa branch que o app criou para ela.
    { id: 't-local', title: 'Ajuste do rodapé', stage: 'doing', lastActivityAt: new Date().toISOString(), ...NEW_TASK, repositories: [{ repositoryId: 'portal-api', branch: 'feature/ajuste-rodape', unsentChanges: 0, changedFiles: 0 }] },
  ];
  state.systems = [{ id: 'pagamentos', name: 'Pagamentos', cards: { azureProject: 'Pagamentos', board: 'Pagamentos Team' }, code: { azureProject: 'Pagamentos' }, pipelines: { azureProject: 'Pagamentos' }, repositoryIds: ['portal-api'], pipelineIds: [], aiAllowed: false }];
  state.variables = { AZURE_DEVOPS_ORG: { value: fake.org, source: 'you' } };
  state.connections.push({ id: 'azure', connected: true, account: 'ana.souza@cliente.example', method: 'az', checkedAt: new Date().toISOString() });
  await writeFile(statePath, JSON.stringify(state));

  const launched = await launchApp('ok', {
    dataDir,
    env: { HARNESS_BRANCH_LOOK_MS: '400', HARNESS_AZ: FAKE_AZ, FAKE_AZ_DIR: azDir },
  });
  const card = (): { rev: number; fields: Record<string, unknown> } => fake.cards.find((each) => each.id === 102)!;
  try {
    const { app, window } = launched;
    // O canto diz em que tarefa a pessoa está agora e que o card mudou: "Desfazer" continua disponível.
    const appearing = app.waitForEvent('window');
    await checkout(clone, 'bugfix/102-extrato');
    await expect.poll(() => card().fields['System.State'], { timeout: 10_000 }).toBe('Active');
    const corner = (await appearing).getByRole('region', { name: 'Agora' });
    await expect(corner).toContainText('Agora: Tela de extrato lenta');
    await expect(corner).toContainText('O card 102 foi para Active.');
    await expect(corner.getByRole('button', { name: 'Desfazer' })).toBeVisible();

    // Onde a pessoa parou, corrigido na tarefa, vai para o card como o comentário do dia.
    const correct = async (note: string): Promise<void> => {
      await window.evaluate(() => {
        location.hash = '#tarefa-102';
      });
      await window.getByRole('button', { name: 'Corrigir onde parei' }).click();
      const box = window.getByRole('textbox', { name: /Onde parei/ });
      await box.fill(note);
      await box.press('Enter');
    };
    await correct('Achei a consulta lenta; falta o índice.');
    await expect.poll(() => fake.comments.get(102)?.map((comment) => comment.text).join(' ') ?? '', { timeout: 10_000 }).toContain('Achei a consulta lenta; falta o índice.');

    // A pessoa passa para a branch de outra tarefa: o canto diz isso e não pergunta nada.
    await checkout(clone, 'feature/ajuste-rodape');
    await expect(corner).toContainText('Agora: Ajuste do rodapé');
    await expect(corner.getByRole('textbox')).toHaveCount(0);

    await correct('Índice criado; falta medir de novo.');
    await expect.poll(async () => (await keptState(dataDir)).tasks.find((each) => each.id === 't-102')?.stoppedAt?.note, { timeout: 8000 }).toBe('Índice criado; falta medir de novo.');
    // O mesmo comentário do dia, alterado: não um segundo.
    await expect.poll(() => fake.comments.get(102)?.at(-1)?.text ?? '', { timeout: 10_000 }).toContain('Índice criado; falta medir de novo.');
    expect(fake.comments.get(102)).toHaveLength(1);


    // "Concluir" diz primeiro para onde o card vai (aqui um bug não tem "Resolved": ele fecha), e o move no segundo clique.
    await window.evaluate(() => {
      location.hash = '#tarefa-102';
    });
    await window.getByRole('button', { name: 'Concluir: Tela de extrato lenta' }).click();
    const asking = window.getByRole('group', { name: 'Concluir: Tela de extrato lenta' });
    await expect(asking).toContainText('O card 102 vai de Active para Closed no Azure.');
    await asking.getByRole('button', { name: 'Concluir' }).click();
    await expect.poll(() => card().fields['System.State'], { timeout: 10_000 }).toBe('Closed');
    await expect.poll(async () => (await keptState(dataDir)).tasks.find((each) => each.id === 't-102')?.stage, { timeout: 8000 }).toBe('done');

    // Cada mudança só foi se o card ainda estava como foi lido, e nenhuma mexeu nas horas dele: nada é cronometrado.
    const changes = fake.calls.filter((call) => call.method === 'PATCH' && call.path.endsWith('/workitems/102'));
    expect(changes.length).toBeGreaterThanOrEqual(2);
    expect(changes.every((call) => JSON.parse(call.body ?? '[]')[0]?.op === 'test')).toBe(true);
    expect(changes.some((call) => /CompletedWork|RemainingWork/.test(call.body ?? ''))).toBe(false);
  } finally {
    await closeApp(launched);
    await fake.close();
  }
});
