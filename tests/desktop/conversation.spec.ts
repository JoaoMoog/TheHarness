import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
// @ts-expect-error: a plain JavaScript stand-in, shared with the unit tests.
import { startFakeAzure } from '../fixtures/fake-azure.mjs';
import { closeApp, keptState, launchApp, soundFilesIn } from './app';
import type { Launched } from './app';

/**
 * The Conversa in the real app, from the microphone to the card. A pretend
 * microphone plays a sentence, the voice's own process (with a stand-in
 * engine) turns each hearing into the next answer below, the rules
 * understand the "sim", a pretend GitHub Copilot the rest, and Azure is a
 * stand-in too. The "sim" to a new card starts it and moves the card; where
 * the person stopped, said aloud, is the task's at once but reaches its card
 * only when the Conversa ends, once; "Desfazer" takes a change back, in
 * Azure too. Nothing heard is written anywhere, and the data file never
 * holds the Conversa.
 */

let launched: Launched | null = null;
let fake: FakeAzure | null = null;

test.afterEach(async () => {
  const closing = launched;
  launched = null;
  await closeApp(closing);
  await fake?.close();
  fake = null;
});

interface FakeAzure {
  org: string;
  calls: Array<{ method: string; path: string; body?: string }>;
  cards: Array<{ id: number; rev: number; fields: Record<string, unknown> }>;
  comments: Map<number, Array<{ id: number; text: string }>>;
  close(): Promise<void>;
}

const CLIP = join(import.meta.dirname, '..', '..', 'resources', 'voz', 'teste.wav');
const FAKE_AZ = resolve(process.platform === 'win32' ? 'tests/fixtures/fake-az/az.cmd' : 'tests/fixtures/fake-az/az');
const NEW_TASK = { summary: '', acceptance: [], priority: 2, repositories: [], review: { status: 'none' }, clientValidation: 'not-sent', documents: [], history: [] };

/** What the pretend voice hears, one per answer: the "sim" to the new card, then where the person stopped. */
const SAID = ['Sim, pode começar.', 'Parei na validação do juro, falta comparar com a planilha.'];

const hhmm = (minutes: number): string => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const localDay = (date: Date): string => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

test('a Conversa by voice: "sim" starts the new card, where the person stopped reaches its card once, at the end; "Desfazer" undoes in Azure too', async () => {
  test.setTimeout(150_000);
  const started = Date.now();
  fake = (await startFakeAzure()) as FakeAzure;
  const azure = fake;
  const dataDir = await mkdtemp(join(tmpdir(), 'harness-test-'));
  await mkdir(join(dataDir, 'dados'), { recursive: true });
  // The stand-in Azure CLI is signed in already.
  const azDir = await mkdtemp(join(tmpdir(), 'fake-az-'));
  await writeFile(join(azDir, 'signed-in'), '');
  // A speech model's file, as far as the app can tell: the stand-in engine does the hearing.
  const model = join(dataDir, 'ggml-voz-teste.bin');
  await writeFile(model, Buffer.concat([Buffer.from('lmgg'), Buffer.alloc(1024)]));

  // The workday began an hour ago, so the Conversa asks the morning's questions: the card that arrived, what is due today.
  const now = new Date();
  const minutes = now.getHours() * 60 + now.getMinutes();
  const at = now.toISOString();
  await writeFile(
    join(dataDir, 'dados', 'state.json'),
    JSON.stringify({
      version: 5,
      tasks: [
        {
          id: 't-102',
          cardId: 102,
          title: 'Tela de extrato lenta',
          stage: 'todo',
          lastActivityAt: at,
          ...NEW_TASK,
          card: { url: `${azure.org}/Pagamentos/_workitems/edit/102`, state: 'New', category: 'proposed', type: 'Bug', rev: 1, arrivedAt: at },
        },
        {
          id: 't-101',
          cardId: 101,
          title: 'Boleto com juros errados',
          stage: 'doing',
          lastActivityAt: at,
          ...NEW_TASK,
          dueOn: localDay(now),
          card: { url: `${azure.org}/Pagamentos/_workitems/edit/101`, state: 'Active', category: 'in-progress', type: 'User Story', rev: 3 },
        },
      ],
      inbox: [],
      pending: [],
      systems: [{ id: 'pagamentos', name: 'Pagamentos', cards: { azureProject: 'Pagamentos', board: 'Pagamentos Team' }, repositoryIds: [], pipelineIds: [], aiAllowed: false }],
      repositories: [],
      settings: { workday: { start: hhmm(Math.max(0, minutes - 60)), end: '23:59' } },
      variables: { AZURE_DEVOPS_ORG: { value: azure.org, source: 'you' }, IA_LOCAL_VOZ: { value: model, source: 'you' } },
      brainStats: {},
      azureProjects: [],
      connections: [
        { id: 'azure', connected: true, account: 'ana.souza@cliente.example', method: 'az', checkedAt: at },
        { id: 'copilot', connected: true, account: 'voce-empresa', method: 'github', detail: 'Plano Business', checkedAt: at },
      ],
      aiUsage: { month: at.slice(0, 7), used: 0 },
    }),
  );

  launched = await launchApp('ok', {
    dataDir,
    env: {
      HARNESS_AZ: FAKE_AZ,
      FAKE_AZ_DIR: azDir,
      HARNESS_FAKE_AI: '1',
      HARNESS_FAKE_MIC: CLIP,
      HARNESS_FAKE_VOICE_ENGINE: '1',
      HARNESS_FAKE_VOICE_TEXT: SAID.join(' | '),
    },
  });
  const { window } = launched;
  const card = (id: number): Record<string, unknown> => azure.cards.find((each) => each.id === id)!.fields;
  const question = window.locator('#conversation-question');

  // Only the person opens it.
  await window.getByRole('banner').getByRole('button', { name: 'Conversar' }).click();
  await expect(question).toHaveText('Chegou o card 102, "Tela de extrato lenta". Vai começar por ele agora? Se sim, o card vai para "em andamento".');

  // It listens by itself; what was heard goes two seconds after the person stops talking.
  await expect(window.getByText('Ouvindo…')).toBeVisible({ timeout: 15_000 });
  await expect(window.getByRole('blockquote')).toContainText(SAID[0]!, { timeout: 30_000 });
  // The rules understand the "sim": the task is on, and its card goes to Active.
  const startedTask = window.getByText('Agora você está em "Tela de extrato lenta".', { exact: true });
  await expect(startedTask).toBeVisible({ timeout: 10_000 });
  await expect.poll(() => card(102)['System.State'], { timeout: 10_000 }).toBe('Active');

  // Where the person stopped, said aloud, is understood by the AI: the task has it now; its card does not yet.
  await expect(question).toHaveText('"Boleto com juros errados" vence hoje. Como está?', { timeout: 15_000 });
  await expect(window.getByText(`Onde parei em "Boleto com juros errados": ${SAID[1]}`, { exact: false })).toBeVisible({ timeout: 45_000 });
  await expect(question).toHaveText('Mais alguma coisa? Algum pedido novo?');
  await window.getByRole('button', { name: 'Pular' }).click();
  await expect(question).toHaveText(/^Era isso\./);
  const held = (await keptState(dataDir)).tasks.find((task) => task.id === 't-101')?.stoppedAt;
  expect(held?.note.startsWith(SAID[1]!)).toBe(true);
  expect(held?.cardHeld).toBe(true);
  expect(azure.calls.filter((call) => call.path.includes('/comments') && call.method !== 'GET')).toEqual([]);

  // "Desfazer" on the start: the task is no longer the one on, and its card goes back in Azure.
  const row = window.locator('div').filter({ has: startedTask }).last();
  await row.getByRole('button', { name: 'Desfazer' }).click();
  await expect(row.getByText('Desfeito.')).toBeVisible();
  await expect.poll(() => card(102)['System.State'], { timeout: 10_000 }).toBe('New');
  await expect.poll(async () => (await keptState(dataDir)).focus?.taskId).toBeUndefined();

  // "Encerrar": what changed, the credits used, and where the person stopped goes to its card, once.
  await window.getByRole('button', { name: 'Encerrar' }).click();
  const summary = window.getByRole('region', { name: 'O que a Conversa mudou' });
  await expect(summary).toBeVisible({ timeout: 70_000 });
  await expect(summary).toContainText(/Usou 0,8 créditos de IA/);
  await expect.poll(() => azure.comments.get(101)?.length ?? 0, { timeout: 10_000 }).toBe(1);
  expect(azure.comments.get(101)?.[0]?.text).toContain(SAID[1]);
  expect(azure.comments.get(102)).toBeUndefined();

  // Nothing is held any more (the file is written a moment after the screen changes), and the
  // credits count in the month, never in Automático's day.
  await expect.poll(async () => (await keptState(dataDir)).tasks.find((task) => task.id === 't-101')?.stoppedAt?.cardHeld, { timeout: 10_000 }).toBeUndefined();
  const kept = await keptState(dataDir);
  expect(kept.aiUsage.used).toBe(2);
  expect(kept.aiUsage.automatic?.used ?? 0).toBe(0);

  // The data file keeps where the person stopped, as the task's; never the Conversa itself.
  const raw = await readFile(join(dataDir, 'dados', 'state.json'), 'utf8');
  expect(Object.keys(JSON.parse(raw) as object)).not.toContain('conversation');
  for (const piece of ['Chegou o card', 'vence hoje. Como está', 'Mais alguma coisa', SAID[0]!, 'Entendi']) expect(raw).not.toContain(piece);

  // Nothing heard was written: not in the app's folder, not in the temporary folder.
  expect(await soundFilesIn(dataDir, started)).toEqual([]);
  expect(await soundFilesIn(tmpdir(), started)).toEqual([]);
});
