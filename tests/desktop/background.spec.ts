import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { ElectronApplication } from '@playwright/test';
import type { PersistedState } from '../../src/shared/engine/persisted';
import { launchApp } from './app';
import type { Launched } from './app';

/**
 * The app as something that stays around: closing its window leaves it
 * running (so the shortcuts keep working), and it comes up when called.
 * The tray itself needs a real desktop; what is tested here is what the tray
 * and the shortcuts lead to.
 */

let launched: Launched | null = null;

test.afterEach(async () => {
  await launched?.app.close().catch(() => undefined);
  launched = null;
});

const visible = (app: ElectronApplication): Promise<boolean> =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((window) => window.isVisible()));

/** What starting the app a second time does, with the arguments given. */
const openAgain = (app: ElectronApplication, ...argv: string[]): Promise<void> =>
  app.evaluate(({ app: electron }, given) => {
    electron.emit('second-instance', {}, given);
  }, argv);

/** The app, running as it does when it has a place next to the clock, with its window on the screen. */
async function launchInBackgroundMode(): Promise<Launched> {
  const started = await launchApp('ok', { env: { HARNESS_TEST_BACKGROUND: '1' } });
  await expect(started.window.getByRole('heading', { level: 1, name: 'Visão geral' })).toBeVisible();
  // A person closes a window they can see: wait until it is really on the screen.
  await expect.poll(() => visible(started.app)).toBe(true);
  return started;
}

test('closing the window leaves the app running, and opening it again brings the window back', async () => {
  launched = await launchInBackgroundMode();
  const { app, window } = launched;

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close());
  await expect.poll(() => visible(app)).toBe(false);
  // Still the same page, with what was on it.
  await expect(window.getByRole('heading', { level: 1, name: 'Visão geral' })).toHaveCount(1);

  await openAgain(app);
  await expect.poll(() => visible(app)).toBe(true);
});

test('called to note a request while tucked away, the app takes the note and goes back to where it was', async () => {
  launched = await launchInBackgroundMode();
  const { app, window, dataDir } = launched;
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close());
  await expect.poll(() => visible(app)).toBe(false);

  // What the system-wide shortcut, the tray and the taskbar menu all lead to.
  await openAgain(app, '--anotar');
  await expect.poll(() => visible(app)).toBe(true);
  const dialog = window.getByRole('dialog', { name: 'Anotar pedido' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('textbox', { name: 'O que pediram' }).fill('Trocar o texto do botão de pagar.');
  await dialog.getByRole('textbox', { name: 'O que pediram' }).press('Enter');

  // The note is kept, and the app is out of the way again.
  await expect(dialog).toBeHidden();
  await expect.poll(() => visible(app)).toBe(false);
  await expect
    .poll(async () => (JSON.parse(await readFile(join(dataDir, 'dados', 'state.json'), 'utf8')) as PersistedState).inbox.map((item) => item.text))
    .toEqual(['Trocar o texto do botão de pagar.']);

  // Called while it was already on the screen, it stays there afterwards.
  await openAgain(app);
  await openAgain(app, '--anotar');
  await expect(dialog).toBeVisible();
  await window.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(await visible(app)).toBe(true);
});

test('asked to pick from outside, it covers the screen for one click', async () => {
  launched = await launchInBackgroundMode();
  const { app } = launched;

  const cover = app.waitForEvent('window');
  await openAgain(app, '--pegar');
  const overlay = await cover;
  await expect(overlay.getByText('Clique na mensagem que você quer guardar')).toBeVisible();
  // Asking again takes the cover away, as pressing the shortcut twice does.
  await openAgain(app, '--pegar');
  await expect.poll(() => app.windows().length).toBe(1);
});

test('a window put away before it was first drawn stays away', async () => {
  // No waiting for the window to show: it is closed as early as the page can be reached.
  launched = await launchApp('ok', { env: { HARNESS_TEST_BACKGROUND: '1' } });
  const { app, window } = launched;
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close());
  await expect(window.getByRole('heading', { level: 1, name: 'Visão geral' })).toBeVisible();
  // Long enough for a late first drawing to have brought it back, if it were going to.
  await window.waitForTimeout(1500);
  expect(await visible(app)).toBe(false);
});
