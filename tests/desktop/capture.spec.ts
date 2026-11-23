import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { cropAroundPoint, cropForElement } from '../../src/shared/capture/crop';
import { launchApp, pngSize } from './app';
import type { Launched } from './app';

let launched: Launched;

test.afterEach(async () => {
  await launched.app.close();
});

/** Opens the settings screen and starts a pick; returns the see-through page that waits for the click. */
async function startPicking({ app, window }: Launched): Promise<Page> {
  await window.evaluate(() => {
    location.hash = '#ajustes';
  });
  await expect(window.getByRole('heading', { name: 'Teste de captura' })).toBeVisible();
  const layer = app.waitForEvent('window');
  await window.getByRole('button', { name: 'Testar agora' }).click();
  const overlay = await layer;
  await expect(overlay.getByText('Clique na mensagem que você quer guardar')).toBeVisible();
  return overlay;
}

async function captureFolders(dataDir: string): Promise<string[]> {
  return readdir(join(dataDir, 'dados', 'diagnostico')).catch(() => []);
}

const result = (window: Page) => window.getByRole('region', { name: 'O que eu peguei' });

/** The size of the screen the app is on, and of the picture the app takes of it. */
async function screenOf({ app }: Launched): Promise<{ display: { width: number; height: number }; bitmap: { width: number; height: number } }> {
  const { width, height, scale } = await app.evaluate(({ screen }) => {
    const display = screen.getPrimaryDisplay();
    return { ...display.size, scale: display.scaleFactor };
  });
  return { display: { width, height }, bitmap: { width: Math.round(width * scale), height: Math.round(height * scale) } };
}

test('the app opens on its first screen, away from any real data', async () => {
  launched = await launchApp();
  await expect(launched.window.getByRole('heading', { level: 1, name: 'Visão geral' })).toBeVisible();
  expect(await launched.window.evaluate(() => Boolean(window.desktop?.isDesktop))).toBe(true);
  expect(await captureFolders(launched.dataDir)).toEqual([]);
});

test('a click on the screen is kept as a print and as text, and shown back', async () => {
  launched = await launchApp('ok');
  const { window, dataDir } = launched;
  const overlay = await startPicking(launched);
  await overlay.mouse.click(300, 140);

  await expect(result(window)).toContainText('Reconheci uma mensagem de conversa.');
  await expect(result(window)).toContainText('Marina Duarte');
  await expect(result(window)).toContainText('No extrato em PDF, o total precisa vir em negrito.');
  await expect(result(window)).toContainText('ms-teams');
  await expect(result(window).getByRole('img', { name: 'Print do que foi pego' })).toBeVisible();
  // The see-through layer is gone.
  expect(launched.app.windows()).toHaveLength(1);

  const [folder, ...others] = await captureFolders(dataDir);
  expect(others).toEqual([]);
  const at = (name: string): string => join(dataDir, 'dados', 'diagnostico', folder!, name);

  // The print is cut around the message the reader measured: the author's line and the text,
  // which the stand-in reader places at 100,100 with 400x60 on a 1280x800 monitor, plus a margin.
  const { bitmap } = await screenOf(launched);
  const cut = cropForElement([100, 100, 400, 60], { x: 0, y: 0, w: 1280, h: 800 }, bitmap);
  expect(cut).not.toBeNull();
  expect(pngSize(await readFile(at('captura.png')))).toEqual({ width: cut!.width, height: cut!.height });

  // The reading on disk says how the other program is built, but not what was written in it.
  const report = await readFile(at('leitura.json'), 'utf8');
  expect(report).not.toContain('Marina');
  expect(report).not.toContain('negrito');
  expect(report).toContain('message-body-1763993400002');
  expect(JSON.parse(report)).toMatchObject({ understoodAs: 'message', reading: { ok: true, window: { process: 'ms-teams' } } });
  expect(await readFile(at('LEIA-ME.txt'), 'utf8')).toContain('leitura.json');
});

test('Esc gives up without keeping anything', async () => {
  launched = await launchApp('ok');
  const overlay = await startPicking(launched);
  // The key closes the page it is typed into, so the press may not get to report back.
  await overlay.keyboard.press('Escape').catch(() => undefined);

  await expect(launched.window.getByText('Captura cancelada.')).toBeVisible();
  await expect(result(launched.window)).toHaveCount(0);
  expect(launched.app.windows()).toHaveLength(1);
  expect(await captureFolders(launched.dataDir)).toEqual([]);
});

test('without a reader the print is still kept, cut around the click', async () => {
  launched = await launchApp(null);
  const { window, dataDir } = launched;
  await window.evaluate(() => {
    location.hash = '#ajustes';
  });
  await expect(window.getByText('Neste computador o Harness guarda só o print.')).toBeVisible();

  const overlay = await startPicking(launched);
  await overlay.mouse.click(640, 400);

  await expect(result(window)).toContainText('Não consegui ler o texto. O print foi guardado.');
  await expect(result(window)).toContainText('A leitura do texto não está disponível neste computador.');
  const [folder] = await captureFolders(dataDir);
  const png = await readFile(join(dataDir, 'dados', 'diagnostico', folder!, 'captura.png'));
  const { display, bitmap } = await screenOf(launched);
  const cut = cropAroundPoint({ x: 640, y: 400 }, display, bitmap);
  expect(pngSize(png)).toEqual({ width: cut!.width, height: cut!.height });
});

test('a reader that hangs is cut short and the print is still kept', async () => {
  launched = await launchApp('slow');
  const overlay = await startPicking(launched);
  await overlay.mouse.click(640, 400);

  await expect(result(launched.window)).toContainText('A leitura demorou demais e foi interrompida.', { timeout: 15_000 });
  await expect(result(launched.window).getByRole('img', { name: 'Print do que foi pego' })).toBeVisible();
});
