import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { closeApp, launchApp } from './app';
import type { Launched } from './app';

/**
 * The local AI in the real app: the person chooses its files, the app
 * recognizes and checks them and keeps them in a folder of its own, and
 * "Testar" loads each model in the local AI's own process. The tiny test
 * model (tests/fixtures/tiny.gguf) stands in for both real ones.
 */

let launched: Launched | null = null;

test.afterEach(async () => {
  const closing = launched;
  launched = null;
  await closeApp(closing);
});

const TINY = join(import.meta.dirname, '..', 'fixtures', 'tiny.gguf');

test('the person chooses the local AI files, the app checks and keeps them, and "Testar" runs each model', async () => {
  test.setTimeout(120_000);
  const dataDir = await mkdtemp(join(tmpdir(), 'harness-test-'));
  await mkdir(join(dataDir, 'dados'), { recursive: true });
  const now = new Date().toISOString();
  // The Copilot connected (a pretend AI answers), so the Cérebro and its settings show.
  await writeFile(
    join(dataDir, 'dados', 'state.json'),
    JSON.stringify({
      version: 5,
      tasks: [],
      inbox: [],
      pending: [],
      systems: [],
      repositories: [],
      settings: {},
      variables: {},
      brainStats: {},
      azureProjects: [],
      connections: [{ id: 'copilot', connected: true, account: 'voce-empresa', method: 'github', detail: 'Plano Business', checkedAt: now }],
      aiUsage: { month: now.slice(0, 7), used: 0 },
    }),
  );
  // A catalog where the tiny model is both the search's and the gardener's.
  const bytes = await readFile(TINY);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  // The tiny model writes about one token per character: the gardener's question needs room.
  const entry = (id: string, purpose: string, name: string) => ({
    id,
    purpose,
    name,
    file: `${id}.gguf`,
    bytes: bytes.length,
    sha256,
    parts: [{ bytes: bytes.length, sha256 }],
    contextSize: purpose === 'gardener' ? 2048 : 512,
    source: { repo: 'teste/tiny', revision: '0'.repeat(40), license: 'Apache-2.0' },
  });
  const catalog = join(dataDir, 'catalogo.json');
  await writeFile(catalog, JSON.stringify({ partBytes: 1_900_000_000, models: [entry('tiny-busca', 'search', 'Tiny busca'), entry('tiny-jardineiro', 'gardener', 'Tiny jardineiro')] }));

  launched = await launchApp('ok', {
    dataDir,
    env: { HARNESS_FAKE_AI: '1', HARNESS_LOCAL_AI_CATALOG: catalog, HARNESS_PICK_FILES: JSON.stringify([TINY]) },
  });
  const { window } = launched;
  await window.evaluate(() => {
    location.hash = '#ajustes';
  });
  const panel = window.locator('section').filter({ has: window.getByRole('heading', { name: 'IA local', exact: true }) });
  // The voice's, the search's and the gardener's.
  await expect(panel.getByText('Falta o arquivo.')).toHaveCount(3);

  await panel.getByRole('button', { name: 'Escolher arquivos' }).click();
  await expect(panel.getByText('Pronto: Tiny busca e Tiny jardineiro.')).toBeVisible({ timeout: 20_000 });
  await expect(panel.getByText(/^Pronta: Tiny busca, /)).toBeVisible();
  await expect(panel.getByText(/^Pronta: Tiny jardineiro, /)).toBeVisible();
  // Kept in the local AI's own folder, checked, outside "dados".
  expect((await readdir(join(dataDir, 'ia-local'))).sort()).toEqual([
    'tiny-busca.gguf',
    'tiny-busca.gguf.conferido',
    'tiny-jardineiro.gguf',
    'tiny-jardineiro.gguf.conferido',
  ]);

  // The real engine, in its own process, loads each model and measures it.
  await panel.getByRole('button', { name: 'Testar' }).click();
  await expect(panel.getByText(/lê .+ textos por segundo/)).toBeVisible({ timeout: 90_000 });
  await expect(panel.getByText(/escreve cerca de .+ palavras por segundo/)).toBeVisible();

  await panel.getByRole('button', { name: 'Apagar Tiny jardineiro' }).click();
  await expect(panel.getByText('Falta o arquivo.')).toHaveCount(2);
  expect((await readdir(join(dataDir, 'ia-local'))).sort()).toEqual(['tiny-busca.gguf', 'tiny-busca.gguf.conferido']);
});
