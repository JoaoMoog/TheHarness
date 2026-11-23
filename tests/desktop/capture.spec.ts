import { existsSync } from 'node:fs';
import { cp, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { cropAroundPoint, cropForElement } from '../../src/shared/capture/crop';
import { moveMouseTo, openFakeChat } from '../fixtures/fake-chat';
import { launchApp, pngSize } from './app';
import type { Launched } from './app';

/** The reader built for Windows (npm run build:reader); only there can a real window be read. */
const REAL_READER = join(process.cwd(), 'resources', 'bin', 'harness-reader.exe');
const canReadForReal = process.platform === 'win32' && existsSync(REAL_READER);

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

/**
 * Clicks on the cover. The click closes the very page it lands on, so the
 * answer to "did the click go through?" may never come back; that is fine.
 */
async function clickCover(overlay: Page, x: number, y: number): Promise<void> {
  await overlay.mouse.click(x, y).catch(() => undefined);
}

/** One element of a reading, as kept on disk. */
interface Seen {
  id: string;
  rect: [number, number, number, number] | null;
  children?: Seen[];
}

function find(node: Seen, id: string): Seen | undefined {
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return undefined;
}

/** The red, green and blue of some points of a picture. The app's own window does the looking. */
async function coloursOf(window: Page, png: Buffer, points: Array<{ x: number; y: number }>): Promise<number[][]> {
  return window.evaluate(
    async ({ source, at }) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      return at.map(({ x, y }) => Array.from(context.getImageData(x, y, 1, 1).data.slice(0, 3)));
    },
    { source: `data:image/png;base64,${png.toString('base64')}`, at: points },
  );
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

test('inside the app, the made-up conversation says it is one and points to the real test', async () => {
  launched = await launchApp('ok');
  const { window } = launched;
  await window.getByRole('button', { name: 'Pegar mensagem' }).click();
  const dialog = window.getByRole('dialog', { name: 'Pegar mensagem' });
  await expect(dialog).toContainText('Isto ainda é uma simulação');
  await dialog.getByRole('button', { name: 'Abrir o teste de captura' }).click();
  await expect(dialog).toBeHidden();
  await expect(window.getByRole('heading', { name: 'Teste de captura' })).toBeVisible();
});

test('a click on the screen is kept as a print and as text, and shown back', async () => {
  launched = await launchApp('ok');
  const { window, dataDir } = launched;
  const overlay = await startPicking(launched);
  await clickCover(overlay, 300, 140);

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

test('asking again while the screen is covered takes the cover away', async () => {
  launched = await launchApp('ok');
  await startPicking(launched);
  // What the shortcut does when pressed a second time.
  await launched.window.evaluate(() => window.desktop?.capture.start());

  await expect(launched.window.getByText('Captura cancelada.')).toBeVisible();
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
  await clickCover(overlay, 640, 400);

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
  await clickCover(overlay, 640, 400);

  await expect(result(launched.window)).toContainText('A leitura demorou demais e foi interrompida.', { timeout: 15_000 });
  await expect(result(launched.window).getByRole('img', { name: 'Print do que foi pego' })).toBeVisible();
});

test('on Windows, a message in another program is read for real, from the click to the print', async () => {
  test.skip(!canReadForReal, 'needs Windows and the reader built with "npm run build:reader"');
  test.setTimeout(120_000);

  // Another program showing a conversation the way Teams does, in the same browser engine.
  const chat = await openFakeChat();
  try {
    launched = await launchApp('real');
    const { window, dataDir } = launched;
    await window.evaluate(() => {
      location.hash = '#ajustes';
    });
    await expect(window.getByRole('heading', { name: 'Teste de captura' })).toBeVisible();
    await expect(window.getByText('Neste computador o Harness guarda só o print.')).toHaveCount(0);

    // The person's mouse is on the message, and the click lands on that same spot of the cover.
    moveMouseTo(chat.point);
    const overlay = await startPicking(launched);
    await clickCover(overlay, chat.dip.x - chat.display.x, chat.dip.y - chat.display.y);

    await expect(result(window)).toBeVisible({ timeout: 20_000 });
    const [folder] = await captureFolders(dataDir);
    const at = (name: string): string => join(dataDir, 'dados', 'diagnostico', folder!, name);
    const written = await readFile(at('leitura.json'), 'utf8');
    // Shown in the workflow's log: how a real window answered, with what was written in it taken out.
    console.log(`leitura.json: ${JSON.stringify(JSON.parse(written)).slice(0, 12_000)}`);
    // And kept by the workflow, with the print, next to the reader's own samples.
    await cp(join(dataDir, 'dados', 'diagnostico', folder!), join(process.cwd(), 'test-results', 'windows-capture'), { recursive: true });

    await expect(result(window)).toContainText('Reconheci uma mensagem de conversa.');
    await expect(result(window)).toContainText('Marina Duarte');
    await expect(result(window)).toContainText('No extrato em PDF, o total precisa vir em negrito.');
    await expect(result(window)).toContainText('Conversa de teste');

    // The print is the message itself, not the default box around the click.
    const report = JSON.parse(written) as {
      cut: { x: number; y: number; width: number; height: number };
      understoodAs: string;
      reading: { subtree: Seen };
    };
    expect(report.understoodAs).toBe('message');
    const png = await readFile(at('captura.png'));
    expect(pngSize(png)).toEqual({ width: report.cut.width, height: report.cut.height });

    // And it shows the other window as it is: the app's own cover was gone before the picture was taken.
    // The fake conversation is light grey with white messages; under the cover both would come out darker.
    const [bodyX, bodyY] = find(report.reading.subtree, 'message-body-1001')!.rect!;
    const colors = await coloursOf(window, png, [
      { x: 3, y: 3 },
      { x: bodyX + 8 - report.cut.x, y: bodyY + 7 - report.cut.y },
    ]);
    console.log(`colours in the print: ${JSON.stringify(colors)}`);
    for (const [index, expected] of [245, 255].entries()) {
      for (const channel of colors[index]!) expect(Math.abs(channel - expected)).toBeLessThanOrEqual(4);
    }
    expect(report.cut.height).toBeLessThan(200 * chat.scale);
    expect(chat.point.x).toBeGreaterThanOrEqual(report.cut.x);
    expect(chat.point.x).toBeLessThan(report.cut.x + report.cut.width);
    expect(chat.point.y).toBeGreaterThanOrEqual(report.cut.y);
    expect(chat.point.y).toBeLessThan(report.cut.y + report.cut.height);
    // What is kept on disk says how the window is built, not what was written in it.
    expect(written).not.toContain('Marina');
    expect(written).toContain('message-body-1001');
  } finally {
    chat.close();
  }
});
