import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { closeApp, launchApp } from './app';
import type { Launched } from './app';

/**
 * Um token digitado em Ajustes › Administração fica guardado cifrado, vai num
 * sentido só e não aparece em nenhum outro lugar: nem na tela, nem no retrato
 * que a janela guarda, nem em arquivo algum que o app grava.
 */

let launched: Launched | null = null;

test.afterEach(async () => {
  const closing = launched;
  launched = null;
  await closeApp(closing);
});

/** Inventado, no formato de um token do Azure DevOps. Não abre nada. */
const TOKEN = 'qrstuvwxyz234567abcdefghijklmnopqrstuvwxyz234567abcd';

async function openAdministration(window: Page): Promise<void> {
  await window.evaluate(() => {
    location.hash = '#ajustes';
  });
  await window.getByRole('navigation', { name: 'Partes de Ajustes' }).getByRole('link', { name: 'Avançado' }).click();
}

/** Todos os arquivos dentro de uma pasta, com o que cada um contém. */
async function everyFile(dir: string): Promise<Array<{ path: string; text: string }>> {
  const found: Array<{ path: string; text: string }> = [];
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    found.push({ path, text: (await readFile(path)).toString('latin1') });
  }
  return found;
}

test('um token fica guardado cifrado e não é gravado em texto puro em lugar nenhum', async () => {
  launched = await launchApp();
  const { dataDir } = launched;
  let window = launched.window;
  await openAdministration(window);

  const row = window.getByRole('group', { name: /Token pessoal do Azure DevOps/ });
  await expect(row.getByText('Não guardado')).toBeVisible();
  await row.getByRole('button', { name: /^(Trocar|Guardar): Token pessoal do Azure DevOps$/ }).click();
  await row.getByRole('textbox').fill(TOKEN);
  await row.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(window.getByText('Token pessoal do Azure DevOps guardado, cifrado.')).toBeVisible();
  await expect(row.getByText('Guardado, cifrado')).toBeVisible();

  // Nem na tela, nem no que foi passado para a janela.
  expect(await window.content()).not.toContain(TOKEN);
  const picture = await window.evaluate(async () => JSON.stringify(await (window as unknown as { desktop: { data: { load(): Promise<unknown> } } }).desktop.data.load()));
  expect(picture).not.toContain(TOKEN);
  expect(picture).toContain('"name":"AZURE_DEVOPS_PAT","set":true');

  // Um valor que não é segredo, para haver um arquivo de dados onde procurar.
  const org = window.getByRole('textbox', { name: 'Endereço da organização' });
  await org.fill('empresa-exemplo');
  await org.press('Enter');
  await expect(window.getByText('Endereço da organização salvo.')).toBeVisible();

  await launched.app.close();
  const files = await everyFile(dataDir);
  expect(files.map((file) => file.path).some((path) => path.endsWith(join('dados', 'segredos.json')))).toBe(true);
  expect(files.map((file) => file.path).some((path) => path.endsWith(join('dados', 'state.json')))).toBe(true);
  for (const file of files) expect(file.text, file.path).not.toContain(TOKEN);
  // O arquivo cifrado diz o nome do que guarda, e só isso.
  const kept = JSON.parse(await readFile(join(dataDir, 'dados', 'segredos.json'), 'utf8')) as { secrets: Record<string, string> };
  expect(Object.keys(kept.secrets)).toEqual(['AZURE_DEVOPS_PAT']);

  // A abertura seguinte sabe que ele está guardado, sem mostrá-lo.
  launched = await launchApp({ dataDir });
  window = launched.window;
  await openAdministration(window);
  const again = window.getByRole('group', { name: /Token pessoal do Azure DevOps/ });
  await expect(again.getByText('Guardado, cifrado')).toBeVisible();

  // E Apagar o esquece.
  await again.getByRole('button', { name: 'Apagar: Token pessoal do Azure DevOps' }).click();
  await expect(again.getByText('Não guardado')).toBeVisible();
  const after = JSON.parse(await readFile(join(dataDir, 'dados', 'segredos.json'), 'utf8')) as { secrets: Record<string, string> };
  expect(after.secrets).toEqual({});
});

test('as telas não conseguem pedir um segredo de volta', async () => {
  launched = await launchApp();
  const { window } = launched;
  // Do lado da janela só existem "guardar" e "esquecer"; não há como ler um segredo.
  const bridge = await window.evaluate(() => Object.keys((window as unknown as { desktop: { data: object } }).desktop.data).sort());
  expect(bridge).toEqual(['call', 'load', 'onChanged', 'openBrainFolder', 'saveDiagnostics', 'setSecret']);
  // Pedir pelo canal de dados é recusado, seja qual for o nome.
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
