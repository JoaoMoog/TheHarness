import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { closeApp, launchApp } from './app';
import type { Launched } from './app';

/**
 * A IA local no app de verdade: a pessoa escolhe os arquivos dela, o app os
 * reconhece, confere e guarda numa pasta só para ela, e "Testar" carrega cada
 * modelo no processo à parte da IA local. O modelo minúsculo de teste
 * (tests/fixtures/tiny.gguf) faz o papel dos dois de verdade.
 */

let launched: Launched | null = null;

test.afterEach(async () => {
  const closing = launched;
  launched = null;
  await closeApp(closing);
});

const TINY = join(import.meta.dirname, '..', 'fixtures', 'tiny.gguf');

test('a pessoa escolhe os arquivos da IA local, o app os confere e guarda, e "Testar" roda cada modelo', async () => {
  test.setTimeout(120_000);
  const dataDir = await mkdtemp(join(tmpdir(), 'harness-test-'));
  await mkdir(join(dataDir, 'dados'), { recursive: true });
  const now = new Date().toISOString();
  // O Copilot conectado (responde uma IA de mentira), para o Cérebro e os ajustes dele aparecerem.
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
  // Um catálogo em que o modelo minúsculo é tanto o da busca quanto o do jardineiro.
  const bytes = await readFile(TINY);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  // O modelo minúsculo escreve cerca de um token por caractere: a pergunta do jardineiro precisa de espaço.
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

  launched = await launchApp({
    dataDir,
    env: { HARNESS_FAKE_AI: '1', HARNESS_LOCAL_AI_CATALOG: catalog, HARNESS_PICK_FILES: JSON.stringify([TINY]) },
  });
  const { window } = launched;
  await window.evaluate(() => {
    location.hash = '#ajustes';
  });
  const panel = window.locator('section').filter({ has: window.getByRole('heading', { name: 'IA local', exact: true }) });
  // O da voz, o da busca e o do jardineiro.
  await expect(panel.getByText('Ainda não está neste computador.')).toHaveCount(3);

  await panel.getByText('Sem internet aqui? Trazer os arquivos de outro lugar').click();
  await panel.getByRole('button', { name: 'Escolher arquivos' }).click();
  await expect(panel.getByText('Pronto: Tiny busca e Tiny jardineiro.')).toBeVisible({ timeout: 20_000 });
  await expect(panel.getByText(/^Pronta: Tiny busca, /)).toBeVisible();
  await expect(panel.getByText(/^Pronta: Tiny jardineiro, /)).toBeVisible();
  // Guardados na pasta da própria IA local, conferidos, fora de "dados".
  expect((await readdir(join(dataDir, 'ia-local'))).sort()).toEqual([
    'tiny-busca.gguf',
    'tiny-busca.gguf.conferido',
    'tiny-jardineiro.gguf',
    'tiny-jardineiro.gguf.conferido',
  ]);

  // O motor de verdade, no processo à parte, carrega cada modelo e o mede.
  await panel.getByRole('button', { name: 'Testar' }).click();
  await expect(panel.getByText(/lê .+ textos por segundo/)).toBeVisible({ timeout: 90_000 });
  await expect(panel.getByText(/escreve cerca de .+ palavras por segundo/)).toBeVisible();

  await panel.getByRole('button', { name: 'Apagar Tiny jardineiro' }).click();
  await expect(panel.getByText('Ainda não está neste computador.')).toHaveCount(2);
  expect((await readdir(join(dataDir, 'ia-local'))).sort()).toEqual(['tiny-busca.gguf', 'tiny-busca.gguf.conferido']);
});
