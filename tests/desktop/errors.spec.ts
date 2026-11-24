import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { closeApp, launchApp } from './app';
import type { Launched } from './app';

/**
 * An error nobody expected, inside the app itself. Left to the system, it
 * would stop the app behind a box of technical text until someone closed the
 * box. The app writes it down, says so in plain words and carries on.
 */

let launched: Launched | null = null;

test.afterEach(async () => {
  const closing = launched;
  launched = null;
  // These tests cause the errors on purpose.
  await closeApp(closing, { unexpectedErrors: 'part of the test' });
});

/** What the app has written down about errors; empty while there is no such file. */
const errorLog = (dataDir: string): Promise<string> =>
  readFile(join(dataDir, 'dados', 'diagnostico', 'erros.log'), 'utf8').catch(() => '');

test('an error nobody caught is written down and said, and the app keeps working', async () => {
  launched = await launchApp('ok');
  const { app, window, dataDir } = launched;

  await app.evaluate(() => {
    setTimeout(() => {
      throw new Error('thrown at nobody, by a test');
    }, 0);
  });

  // Said in plain words, at the top of the screen.
  const notice = window.getByRole('alert');
  await expect(notice).toContainText('Aconteceu um erro inesperado dentro do Harness.');
  // Written down, where a problem can be looked into afterwards.
  await expect.poll(() => errorLog(dataDir)).toContain('thrown at nobody, by a test');
  expect(launched.said()).toContain('harness: unexpected error (uncaught exception)');

  // And the app is still the app: it answers, and a request can be noted.
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
  const box = window.getByRole('main').getByRole('textbox', { name: 'Anotar pedido' });
  await box.fill('Trocar o texto do botão de pagar.');
  await box.press('Enter');
  await expect(window.getByRole('main').getByRole('link', { name: '1 pedido esperando virar tarefa' })).toBeVisible();

  await notice.getByRole('button', { name: 'Entendi' }).click();
  await expect(window.getByRole('alert')).toHaveCount(0);
});

test('a promise that failed with nobody waiting for it is written down, and the person is left alone', async () => {
  launched = await launchApp('ok');
  const { app, window, dataDir } = launched;

  await app.evaluate(() => {
    void Promise.reject(new Error('failed with nobody waiting, by a test'));
  });

  await expect.poll(() => errorLog(dataDir)).toContain('failed with nobody waiting, by a test');
  await expect(window.getByRole('alert')).toHaveCount(0);
});
