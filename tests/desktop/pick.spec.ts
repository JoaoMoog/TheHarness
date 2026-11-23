import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { PersistedState } from '../../src/shared/engine/persisted';
import { moveMouseTo, openFakeChat } from '../fixtures/fake-chat';
import { coloursOf, launchApp } from './app';
import type { Launched } from './app';

/** The reader built for Windows (npm run build:reader); only there can a real window be read. */
const canReadForReal = process.platform === 'win32' && existsSync(join(process.cwd(), 'resources', 'bin', 'harness-reader.exe'));

/**
 * Picking a message for real: one click on the screen becomes a request with
 * its print, a small notice shows up in the corner, and one more click files
 * the message under a task. (The reader here is the stand-in, which always
 * "sees" the same message; the real one is tested on Windows.)
 */

let launched: Launched | null = null;

test.afterEach(async () => {
  await launched?.app.close().catch(() => undefined);
  launched = null;
});

/** A data folder where the person already has one task in hand. */
async function withATaskInHand(): Promise<string> {
  const dataDir = await mkdtemp(join(tmpdir(), 'harness-test-'));
  await mkdir(join(dataDir, 'dados'), { recursive: true });
  const now = new Date().toISOString();
  await writeFile(
    join(dataDir, 'dados', 'state.json'),
    JSON.stringify({
      version: 1,
      tasks: [{ id: 't-1', title: 'Extrato em PDF', stage: 'doing', requestedBy: 'Marina Duarte', lastActivityAt: now }],
    }),
  );
  return dataDir;
}

/**
 * Asks to pick from the app's own button, clicks on the cover (at `point`, in the cover's own
 * coordinates), and hands back the notice that shows up in the corner.
 */
async function pick({ app, window }: Launched, point = { x: 300, y: 140 }): Promise<Page> {
  const cover = app.waitForEvent('window');
  await window.getByRole('button', { name: 'Pegar mensagem' }).click();
  const overlay = await cover;
  await expect(overlay.getByText('Clique na mensagem que você quer guardar')).toBeVisible();
  // The notice is a window of its own the first time, and the same one after that.
  const known = app.windows().filter((page) => page !== overlay && page !== window);
  const appearing = known.length > 0 ? Promise.resolve(known[0]!) : app.waitForEvent('window');
  // The click closes the page it lands on, so its answer may never come back.
  await overlay.mouse.click(point.x, point.y).catch(() => undefined);
  return appearing;
}

const noticeOf = (page: Page) => page.getByRole('region', { name: 'Mensagem que você acabou de pegar' });
const kept = async (dataDir: string): Promise<PersistedState> =>
  JSON.parse(await readFile(join(dataDir, 'dados', 'state.json'), 'utf8')) as PersistedState;

test('a message picked from the screen is kept with its print, and one click in the corner files it under a task', async () => {
  const dataDir = await withATaskInHand();
  launched = await launchApp('ok', { dataDir });
  const { window } = launched;

  const corner = await pick(launched);
  const notice = noticeOf(corner);
  await expect(notice).toContainText('Guardado na Caixa de entrada');
  await expect(notice).toContainText('Marina Duarte: No extrato em PDF, o total precisa vir em negrito.');
  // The print is a file of the app's own, shown to the window under its own scheme.
  const print = notice.locator('img');
  await expect(print).toHaveAttribute('src', /^harness-img:\/\/anexos\/[a-z0-9]+\.png$/);
  await expect.poll(() => print.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);

  // It is already in the inbox, whatever happens next.
  await expect(window.getByRole('main').getByRole('link', { name: '1 pedido esperando virar tarefa' })).toBeVisible();

  // The task in hand is on offer; one click files the message under it.
  await notice.getByRole('button', { name: 'Extrato em PDF' }).click();
  await expect(notice).toContainText('Virou pendência de “Extrato em PDF”.');
  const pending = window.locator('section').filter({ has: window.getByRole('heading', { level: 2, name: 'Pendências' }) });
  await expect(pending.getByRole('checkbox', { name: 'No extrato em PDF, o total precisa vir em negrito.' })).toBeVisible();
  await expect.poll(async () => (await kept(dataDir)).pending).toHaveLength(1);
  const [followUp] = (await kept(dataDir)).pending;
  expect(followUp).toMatchObject({ taskId: 't-1', from: 'Marina Duarte', source: 'teams' });
  expect(await readdir(join(dataDir, 'dados', 'anexos'))).toHaveLength(1);

  // A slip is taken back from the same notice: the message is a request again.
  await notice.getByRole('button', { name: 'Desfazer' }).click();
  await expect(notice).toContainText('Guardado na Caixa de entrada');
  await expect(window.getByRole('main').getByRole('link', { name: '1 pedido esperando virar tarefa' })).toBeVisible();

  // Discarding it takes the print away too.
  await notice.getByRole('button', { name: 'Descartar' }).click();
  await expect(window.getByRole('main').getByRole('link', { name: /esperando virar tarefa/ })).toHaveCount(0);
  await expect.poll(() => readdir(join(dataDir, 'dados', 'anexos')), { timeout: 10_000 }).toEqual([]);
  await expect.poll(async () => (await kept(dataDir)).inbox).toEqual([]);
});

test('a second message takes the place of the first in the corner, and both are kept', async () => {
  launched = await launchApp('ok');
  const { window, dataDir } = launched;

  const corner = await pick(launched);
  await expect(noticeOf(corner)).toContainText('Guardado na Caixa de entrada');
  // With no task in hand there is nothing to file it under: it is kept, or discarded.
  await expect(noticeOf(corner).getByRole('button')).toHaveText(['', 'Descartar', 'Só guardar']);

  const again = await pick(launched);
  expect(again).toBe(corner);
  await expect(window.getByRole('main').getByRole('link', { name: '2 pedidos esperando virar tarefa' })).toBeVisible();
  await noticeOf(corner).getByRole('button', { name: 'Só guardar' }).click();
  await expect(noticeOf(corner)).toHaveCount(0);
  await expect.poll(async () => (await kept(dataDir)).inbox).toHaveLength(2);
  expect(await readdir(join(dataDir, 'dados', 'anexos'))).toHaveLength(2);
});

test('where the text cannot be read, the print is kept and the notice asks for one line', async () => {
  launched = await launchApp(null);
  const { window, dataDir } = launched;

  const corner = await pick(launched);
  const notice = noticeOf(corner);
  await expect(notice).toContainText('Guardei o print. Não consegui ler o texto.');
  await notice.getByLabel('O que foi pedido?').fill('Trocar o texto do botão de pagar.');
  await notice.getByLabel('O que foi pedido?').press('Enter');
  await expect(notice).toContainText('Trocar o texto do botão de pagar.');
  await expect(notice.getByLabel('O que foi pedido?')).toHaveCount(0);

  await window.evaluate(() => {
    location.hash = '#caixa-de-entrada';
  });
  const request = window.getByRole('listitem').filter({ hasText: 'Trocar o texto do botão de pagar.' });
  await expect(request).toBeVisible();
  await expect(request.getByRole('button', { name: /^Print/ })).toBeVisible();
  await expect.poll(async () => (await kept(dataDir)).inbox[0]?.text).toBe('Trocar o texto do botão de pagar.');
});

test('on Windows, a message in another program becomes a request, with who wrote it and a clean print', async () => {
  test.skip(!canReadForReal, 'needs Windows and the reader built with "npm run build:reader"');
  test.setTimeout(120_000);

  // Another program showing a conversation the way Teams does, in the same browser engine.
  const chat = await openFakeChat();
  try {
    launched = await launchApp('real');
    const { app, window, dataDir } = launched;
    await expect(window.getByRole('heading', { level: 1, name: 'Visão geral' })).toBeVisible();

    // The person's mouse is on the message, and the click lands on that same spot of the cover.
    moveMouseTo(chat.point);
    const corner = await pick(launched, { x: chat.dip.x - chat.display.x, y: chat.dip.y - chat.display.y });
    const notice = noticeOf(corner);
    await expect(notice).toContainText('Marina Duarte: No extrato em PDF, o total precisa vir em negrito.', { timeout: 20_000 });

    await expect.poll(async () => (await kept(dataDir)).inbox).toHaveLength(1);
    const [request] = (await kept(dataDir)).inbox;
    expect(request).toMatchObject({ from: 'Marina Duarte', text: 'No extrato em PDF, o total precisa vir em negrito.' });

    // The print is the conversation as it is: neither the cover nor the notice is in the picture.
    const [name] = await readdir(join(dataDir, 'dados', 'anexos'));
    const png = await readFile(join(dataDir, 'dados', 'anexos', name!));
    const [page] = await coloursOf(window, png, [{ x: 3, y: 3 }]);
    console.log(`colour at the corner of the print: ${JSON.stringify(page)}; notice at ${JSON.stringify(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((each) => each.getBounds())))}`);
    for (const channel of page!) expect(Math.abs(channel - 245)).toBeLessThanOrEqual(4);

    // The app stepped aside for the click and is back where the person left it.
    await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((each) => each.isVisible() && !each.isMinimized() && each.getTitle() === 'Harness' && each.getBounds().width > 500))).toBe(true);
  } finally {
    chat.close();
  }
});
