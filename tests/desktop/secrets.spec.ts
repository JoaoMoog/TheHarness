import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { closeApp, launchApp } from './app';
import type { Launched } from './app';

/**
 * A token typed in Ajustes › Administração is kept encrypted, goes one way,
 * and is found nowhere else: not on the screen, not in the picture the
 * window holds, not in any file the app writes.
 */

let launched: Launched | null = null;

test.afterEach(async () => {
  const closing = launched;
  launched = null;
  await closeApp(closing);
});

/** Made up, in the shape of an Azure DevOps token. It opens nothing. */
const TOKEN = 'qrstuvwxyz234567abcdefghijklmnopqrstuvwxyz234567abcd';

async function openAdministration(window: Page): Promise<void> {
  await window.evaluate(() => {
    location.hash = '#ajustes';
  });
  await window.getByRole('tab', { name: 'Administração' }).click();
}

/** Every file under a folder, with what it holds. */
async function everyFile(dir: string): Promise<Array<{ path: string; text: string }>> {
  const found: Array<{ path: string; text: string }> = [];
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    found.push({ path, text: (await readFile(path)).toString('latin1') });
  }
  return found;
}

test('a token is kept encrypted and is written nowhere in plain text', async () => {
  launched = await launchApp('ok');
  const { dataDir } = launched;
  let window = launched.window;
  await openAdministration(window);

  const row = window.getByRole('heading', { level: 3, name: /Token pessoal do Azure DevOps/ }).locator('xpath=ancestor::div[contains(@class,"justify-between")][1]');
  await expect(row.getByText('Não guardado')).toBeVisible();
  await row.getByRole('button', { name: 'Trocar: Token pessoal do Azure DevOps' }).click();
  await row.getByRole('textbox').fill(TOKEN);
  await row.getByRole('button', { name: 'Guardar' }).click();
  await expect(window.getByText('Token pessoal do Azure DevOps guardado, cifrado.')).toBeVisible();
  await expect(row.getByText('Guardado, cifrado')).toBeVisible();

  // Not on the screen, and not in what the window was told.
  expect(await window.content()).not.toContain(TOKEN);
  const picture = await window.evaluate(async () => JSON.stringify(await (window as unknown as { desktop: { data: { load(): Promise<unknown> } } }).desktop.data.load()));
  expect(picture).not.toContain(TOKEN);
  expect(picture).toContain('"name":"AZURE_DEVOPS_PAT","set":true');

  // A value that is not secret, so there is a data file to look into.
  const org = window.getByRole('textbox', { name: 'Endereço da organização' });
  await org.fill('empresa-exemplo');
  await org.press('Enter');
  await expect(window.getByText('Endereço da organização salvo.')).toBeVisible();

  await launched.app.close();
  const files = await everyFile(dataDir);
  expect(files.map((file) => file.path).some((path) => path.endsWith(join('dados', 'segredos.json')))).toBe(true);
  expect(files.map((file) => file.path).some((path) => path.endsWith(join('dados', 'state.json')))).toBe(true);
  for (const file of files) expect(file.text, file.path).not.toContain(TOKEN);
  // The encrypted file names what it keeps, and only that.
  const kept = JSON.parse(await readFile(join(dataDir, 'dados', 'segredos.json'), 'utf8')) as { secrets: Record<string, string> };
  expect(Object.keys(kept.secrets)).toEqual(['AZURE_DEVOPS_PAT']);

  // The next start knows it is kept, without showing it.
  launched = await launchApp('ok', { dataDir });
  window = launched.window;
  await openAdministration(window);
  const again = window.getByRole('heading', { level: 3, name: /Token pessoal do Azure DevOps/ }).locator('xpath=ancestor::div[contains(@class,"justify-between")][1]');
  await expect(again.getByText('Guardado, cifrado')).toBeVisible();

  // And Apagar forgets it.
  await again.getByRole('button', { name: 'Apagar: Token pessoal do Azure DevOps' }).click();
  await expect(again.getByText('Não guardado')).toBeVisible();
  const after = JSON.parse(await readFile(join(dataDir, 'dados', 'segredos.json'), 'utf8')) as { secrets: Record<string, string> };
  expect(after.secrets).toEqual({});
});

test('the screens cannot ask for a secret back', async () => {
  launched = await launchApp('ok');
  const { window } = launched;
  // Only "keep" and "forget" exist on the window's side; there is no way to read one.
  const bridge = await window.evaluate(() => Object.keys((window as unknown as { desktop: { data: object } }).desktop.data).sort());
  expect(bridge).toEqual(['call', 'load', 'onChanged', 'saveDiagnostics', 'setSecret']);
  // Asking through the data channel is refused, whatever the name.
  const refused = await window.evaluate(async () => {
    try {
      await (window as unknown as { desktop: { data: { call(method: string, args: unknown[]): Promise<unknown> } } }).desktop.data.call('getSecret', ['AZURE_DEVOPS_PAT']);
      return 'answered';
    } catch {
      return 'refused';
    }
  });
  expect(refused).toBe('refused');
});
