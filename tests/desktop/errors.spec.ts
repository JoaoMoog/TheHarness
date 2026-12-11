import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { closeApp, goToToday, launchApp } from './app';
import type { Launched } from './app';

/**
 * Um erro que ninguém esperava, dentro do próprio app. Deixado para o sistema,
 * ele pararia o app atrás de uma caixa de texto técnico até alguém fechar a
 * caixa. O app registra o erro, avisa com palavras simples e segue em frente.
 */

let launched: Launched | null = null;

test.afterEach(async () => {
  const closing = launched;
  launched = null;
  // Estes testes causam os erros de propósito.
  await closeApp(closing, { unexpectedErrors: 'part of the test' });
});

/** O que o app registrou sobre erros; vazio enquanto esse arquivo não existir. */
const errorLog = (dataDir: string): Promise<string> =>
  readFile(join(dataDir, 'dados', 'diagnostico', 'erros.log'), 'utf8').catch(() => '');

test('um erro que ninguém capturou é registrado e avisado, e o app continua funcionando', async () => {
  launched = await launchApp();
  const { app, window, dataDir } = launched;

  await app.evaluate(() => {
    setTimeout(() => {
      throw new Error('thrown at nobody, by a test');
    }, 0);
  });

  // Avisado com palavras simples, no alto da tela.
  const notice = window.getByRole('alert');
  await expect(notice).toContainText('Aconteceu um erro inesperado dentro do Maestro.');
  // Registrado onde um problema pode ser investigado depois.
  await expect.poll(() => errorLog(dataDir)).toContain('thrown at nobody, by a test');
  expect(launched.said()).toContain('harness: unexpected error (uncaught exception)');

  // E o app continua sendo o app: ele responde, e dá para anotar um pedido.
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
  await goToToday(window);
  const box = window.getByRole('main').getByRole('textbox', { name: 'Anotar pedido' });
  await box.fill('Trocar o texto do botão de pagar.');
  await box.press('Enter');
  await expect(window.getByRole('region', { name: 'Pedidos' })).toContainText('Trocar o texto do botão de pagar.');

  await notice.getByRole('button', { name: 'Entendi' }).click();
  await expect(window.getByRole('alert')).toHaveCount(0);
});

test('uma promise que falhou sem ninguém esperando por ela é registrada, e a pessoa não é incomodada', async () => {
  launched = await launchApp();
  const { app, window, dataDir } = launched;

  await app.evaluate(() => {
    void Promise.reject(new Error('failed with nobody waiting, by a test'));
  });

  await expect.poll(() => errorLog(dataDir)).toContain('failed with nobody waiting, by a test');
  await expect(window.getByRole('alert')).toHaveCount(0);
});
