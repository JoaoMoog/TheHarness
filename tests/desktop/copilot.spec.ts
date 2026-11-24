import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { closeApp, launchApp } from './app';
import type { Launched } from './app';

/**
 * "Conectar" on GitHub Copilot in the real app, with the real AI engine (the
 * one npm installed for this computer). Nobody signs in here: the test checks
 * that the engine starts inside the app, that GitHub's own sign-in page is
 * what opens, and that "Cancelar" leaves everything as it was.
 */

const kind = `${process.platform}-${process.arch}`;
const RUNTIME = resolve('node_modules', '@microsoft', `copilot-sdk-${kind}`, 'prebuilds', kind, process.platform === 'win32' ? 'copilot-runtime.exe' : 'copilot-runtime');

let launched: Launched | null = null;

test.afterEach(async () => {
  const closing = launched;
  launched = null;
  await closeApp(closing);
});

test.skip(!existsSync(RUNTIME), 'the AI engine for this computer is not installed');

test("Conectar starts the AI engine and opens GitHub's own sign-in; Cancelar stops it", async () => {
  launched = await launchApp('ok', { env: { HARNESS_COPILOT_RUNTIME: RUNTIME } });
  const { window, dataDir } = launched;
  await window.evaluate(() => {
    location.hash = '#conexoes';
  });
  const card = window.getByRole('listitem').filter({ has: window.getByRole('heading', { name: 'GitHub Copilot' }) });
  await expect(card.getByText('Desconectado')).toBeVisible();
  await card.getByRole('button', { name: 'Conectar' }).click();

  // Nobody is signed in on this computer: GitHub's sign-in opens in the browser, and the card waits.
  await expect(card.getByText('Termine o login do GitHub no navegador que abriu. Depois volte para cá.')).toBeVisible({ timeout: 20_000 });
  await expect(card.getByRole('button', { name: 'Usar um código' })).toBeVisible();
  const opened = (await readFile(join(dataDir, 'dados', 'enderecos-abertos.log'), 'utf8')).trim().split('\n');
  expect(opened).toHaveLength(1);
  expect(opened[0]).toMatch(/^https:\/\/github\.com\/login\/oauth\/authorize\?/);
  // The sign-in comes back to this computer only.
  expect(new URL(opened[0]!).searchParams.get('redirect_uri')).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/);

  await card.getByRole('button', { name: 'Cancelar' }).click();
  await expect(card.getByText('Desconectado')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Conectar' })).toBeVisible();
});
