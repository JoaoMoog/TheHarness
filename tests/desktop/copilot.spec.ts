import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { closeApp, launchApp } from './app';
import type { Launched } from './app';

/**
 * "Conectar" no GitHub Copilot no app de verdade, com o motor de IA de verdade (o
 * que o npm instalou para este computador). Ninguém faz login aqui: o teste
 * confere que o motor abre dentro do app, que o que abre é a página de login do
 * próprio GitHub e que "Cancelar" deixa tudo como estava.
 */

const kind = `${process.platform}-${process.arch}`;
const RUNTIME = resolve('node_modules', '@microsoft', `copilot-sdk-${kind}`, 'prebuilds', kind, process.platform === 'win32' ? 'copilot-runtime.exe' : 'copilot-runtime');

let launched: Launched | null = null;

test.afterEach(async () => {
  const closing = launched;
  launched = null;
  await closeApp(closing);
});

test.skip(!existsSync(RUNTIME), 'o motor de IA para este computador não está instalado');

test("Conectar liga o motor de IA e abre o login do próprio GitHub; Cancelar o desliga", async () => {
  launched = await launchApp('ok', { env: { HARNESS_COPILOT_RUNTIME: RUNTIME } });
  const { window, dataDir } = launched;
  await window.evaluate(() => {
    location.hash = '#conexoes';
  });
  const card = window.getByRole('listitem').filter({ has: window.getByRole('heading', { name: 'GitHub Copilot' }) });
  await expect(card.getByText('Desconectado')).toBeVisible();
  await card.getByRole('button', { name: 'Conectar' }).click();

  // Ninguém tem login feito neste computador: o login do GitHub abre no navegador, e o card espera.
  await expect(card.getByText('Termine o login do GitHub no navegador que abriu. Depois volte para cá.')).toBeVisible({ timeout: 20_000 });
  await expect(card.getByRole('button', { name: 'Usar um código' })).toBeVisible();
  const opened = (await readFile(join(dataDir, 'dados', 'enderecos-abertos.log'), 'utf8')).trim().split('\n');
  expect(opened).toHaveLength(1);
  expect(opened[0]).toMatch(/^https:\/\/github\.com\/login\/oauth\/authorize\?/);
  // O login volta só para este computador.
  expect(new URL(opened[0]!).searchParams.get('redirect_uri')).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/);

  await card.getByRole('button', { name: 'Cancelar' }).click();
  await expect(card.getByText('Desconectado')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Conectar' })).toBeVisible();
});
