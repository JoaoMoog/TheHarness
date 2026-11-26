import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { moveMouseTo, openFakeChat } from '../fixtures/fake-chat';
import { closeApp, coloursOf, keptState, launchApp } from './app';
import type { Launched } from './app';

/** The reader built for Windows (npm run build:reader); only there can a real window be read. */
const canReadForReal = process.platform === 'win32' && existsSync(join(process.cwd(), 'resources', 'bin', 'harness-reader.exe'));

/**
 * Picking messages for real: the person clicks the messages of a request on
 * the screen, each one is marked, and Enter makes them one request with their
 * prints. A small notice shows up in the corner, and one more click files it
 * under a task. (The reader here is the stand-in, which "sees" made-up
 * messages; the real one is tested on Windows.)
 */

let launched: Launched | null = null;

test.afterEach(async () => {
  const closing = launched;
  launched = null;
  await closeApp(closing);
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
 * A data folder with Automático on, the Copilot connected (a pretend AI
 * answers, with HARNESS_FAKE_AI) and one system whose code the AI may read.
 */
async function withAutomatic(): Promise<string> {
  const dataDir = await mkdtemp(join(tmpdir(), 'harness-test-'));
  const code = join(dataDir, 'codigo', 'portal-api');
  await mkdir(join(dataDir, 'dados'), { recursive: true });
  await mkdir(code, { recursive: true });
  const now = new Date().toISOString();
  await writeFile(
    join(dataDir, 'dados', 'state.json'),
    JSON.stringify({
      version: 3,
      tasks: [],
      inbox: [],
      pending: [],
      systems: [{ id: 'portal', name: 'Portal de Pagamentos MM', repositoryIds: ['portal-api'], aiAllowed: true }],
      repositories: [{ id: 'portal-api', name: 'portal-api', azureProject: 'Pagamentos MM', localPath: code, baseBranch: 'main', environmentBranches: {} }],
      settings: { automatic: true },
      variables: {},
      brain: [],
      azureProjects: [],
      connections: [
        { id: 'copilot', connected: true, account: 'voce-empresa', method: 'github', detail: 'Plano Business', checkedAt: now },
        { id: 'folders', connected: true, detail: join(dataDir, 'codigo'), checkedAt: now },
      ],
      aiUsage: { month: now.slice(0, 7), used: 0 },
    }),
  );
  return dataDir;
}

/** Asks to pick from the app's own button and hands back the cover. */
async function cover({ app, window }: Launched): Promise<Page> {
  const opening = app.waitForEvent('window');
  await window.getByRole('button', { name: 'Pegar mensagem' }).click();
  const overlay = await opening;
  await expect(overlay.getByText('Clique nas mensagens do pedido')).toBeVisible();
  return overlay;
}

/** Clicks a message on the cover (in the cover's own coordinates) and waits for it to be marked. */
async function mark(overlay: Page, point: { x: number; y: number }, marked: number): Promise<void> {
  await overlay.mouse.click(point.x, point.y);
  await expect(overlay.locator('.mark:not(.reading)')).toHaveCount(marked);
  await expect(overlay.locator('#count')).toHaveText(marked === 1 ? '1 mensagem marcada' : `${marked} mensagens marcadas`);
}

/** Enter on the cover: the marked messages become one request. Hands back the notice in the corner. */
async function finish({ app, window }: Launched, overlay: Page): Promise<Page> {
  // The notice is a window of its own the first time, and the same one after that.
  const known = app.windows().filter((page) => page !== overlay && page !== window);
  const appearing = known.length > 0 ? Promise.resolve(known[0]!) : app.waitForEvent('window');
  // Enter closes the page it is pressed on, so its answer may never come back.
  await overlay.keyboard.press('Enter').catch(() => undefined);
  return appearing;
}

/** Picks one message: the cover, one click, Enter. */
async function pick(launched: Launched, point = { x: 300, y: 140 }): Promise<Page> {
  const overlay = await cover(launched);
  await mark(overlay, point, 1);
  return finish(launched, overlay);
}

const noticeOf = (page: Page) => page.getByRole('region', { name: 'Mensagem que você acabou de pegar' });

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
  await expect.poll(async () => (await keptState(dataDir)).pending).toHaveLength(1);
  const [followUp] = (await keptState(dataDir)).pending;
  expect(followUp).toMatchObject({ taskId: 't-1', from: 'Marina Duarte', source: 'teams', messageIds: ['1763993400002'] });
  expect(await readdir(join(dataDir, 'dados', 'anexos'))).toHaveLength(1);

  // A slip is taken back from the same notice: the message is a request again.
  await notice.getByRole('button', { name: 'Desfazer' }).click();
  await expect(notice).toContainText('Guardado na Caixa de entrada');
  await expect(window.getByRole('main').getByRole('link', { name: '1 pedido esperando virar tarefa' })).toBeVisible();

  // Discarding it takes the print away too.
  await notice.getByRole('button', { name: 'Descartar' }).click();
  await expect(window.getByRole('main').getByRole('link', { name: /esperando virar tarefa/ })).toHaveCount(0);
  await expect.poll(() => readdir(join(dataDir, 'dados', 'anexos')), { timeout: 10_000 }).toEqual([]);
  await expect.poll(async () => (await keptState(dataDir)).inbox).toEqual([]);
});

test('with Automático on, the corner follows the message until its code is read, and each next step is one click', async () => {
  const dataDir = await withAutomatic();
  launched = await launchApp('ok', { dataDir, env: { HARNESS_FAKE_AI: '1' } });
  const { window } = launched;

  const notice = noticeOf(await pick(launched));
  // Read, made a task with its print, and its code read: no click.
  await expect(notice).toContainText(/Tarefa criada: No extrato em PDF, o total precisa vir em negrito/, { timeout: 15_000 });
  await expect(notice).toContainText('Portal de Pagamentos MM');
  await notice.hover();
  await expect(notice).toContainText('Pré-validação pronta', { timeout: 15_000 });
  // The screen says it first; the data file gets it with the next save.
  await expect.poll(async () => (await keptState(dataDir)).tasks.map((each) => each.prevalidation?.status)).toEqual(['done']);
  const [task] = (await keptState(dataDir)).tasks;
  expect(task).toMatchObject({ systemId: 'portal', origin: { automatic: true, draftBy: 'ai', request: { from: 'Marina Duarte', messageIds: ['1763993400002'] } } });
  expect(task!.origin!.request.images).toHaveLength(1);
  expect(task!.prevalidation).toMatchObject({ status: 'done', automatic: true });

  // "Desfazer": the task goes away; the message is a request again, and its print stays.
  await notice.getByRole('button', { name: 'Desfazer' }).click();
  await expect(notice).toContainText('Guardado na Caixa de entrada');
  await expect.poll(async () => (await keptState(dataDir)).tasks).toEqual([]);
  await expect.poll(async () => (await keptState(dataDir)).inbox).toHaveLength(1);
  await expect.poll(() => readdir(join(dataDir, 'dados', 'anexos')), { timeout: 5000 }).toHaveLength(1);

  // "Virar tarefa" and "Abrir tarefa": two clicks to be looking at the task.
  await notice.getByRole('button', { name: 'Virar tarefa' }).click();
  await expect(notice).toContainText('Tarefa criada', { timeout: 15_000 });
  await notice.getByRole('button', { name: 'Abrir tarefa' }).click();
  await expect(window.getByRole('heading', { level: 1, name: /No extrato em PDF, o total precisa vir em negrito/ })).toBeVisible();
  await expect(notice).toHaveCount(0);
});

test('when Automático finishes reading the code while the person is elsewhere, the corner says so', async () => {
  const dataDir = await withAutomatic();
  // Slow enough to close the notice while the code is still being read.
  launched = await launchApp('ok', { dataDir, env: { HARNESS_FAKE_AI: '1', HARNESS_FAKE_AI_MS: '1500' } });
  const { app } = launched;

  const corner = await pick(launched);
  await expect(noticeOf(corner)).toContainText('Tarefa criada', { timeout: 15_000 });
  await expect(noticeOf(corner)).not.toContainText('Pré-validação pronta');
  // The person closes it and goes back to what they were doing: the app's window is not in front.
  await noticeOf(corner).getByRole('button', { name: 'Fechar' }).click();
  await expect(noticeOf(corner)).toHaveCount(0);
  // (The notice is a "Harness" window too: the app's own is the big one.)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((each) => each.getBounds().width > 500)?.hide());

  await expect(noticeOf(corner)).toContainText('Pré-validação pronta', { timeout: 20_000 });
  await expect(noticeOf(corner).getByRole('button', { name: 'Abrir tarefa' })).toBeVisible();
});

test('closing the app while the code is being read leaves it said as cut short, and it is not read again without a click', async () => {
  const dataDir = await withAutomatic();
  const slow = { HARNESS_FAKE_AI: '1', HARNESS_FAKE_AI_MS: '3000' };
  launched = await launchApp('ok', { dataDir, env: slow });
  await expect(noticeOf(await pick(launched))).toContainText('Tarefa criada', { timeout: 20_000 });
  await expect.poll(async () => (await keptState(dataDir)).tasks[0]?.prevalidation?.status, { timeout: 10_000 }).toBe('running');
  const closing = launched;
  launched = null;
  await closeApp(closing);

  launched = await launchApp('ok', { dataDir, env: slow });
  await expect.poll(async () => (await keptState(dataDir)).tasks[0]?.prevalidation?.status).toBe('interrupted');
  // Nothing starts it again on its own.
  await new Promise((resolve) => setTimeout(resolve, 1500));
  expect((await keptState(dataDir)).tasks[0]?.prevalidation?.status).toBe('interrupted');
});

test('a second message takes the place of the first in the corner, and both are kept', async () => {
  // The stand-in sees one message, then another.
  launched = await launchApp('many');
  const { window, dataDir } = launched;

  const corner = await pick(launched);
  await expect(noticeOf(corner)).toContainText('Guardado na Caixa de entrada');
  // With no task in hand there is nothing to file it under: it is kept, discarded, or made a task.
  await expect(noticeOf(corner).getByRole('button')).toHaveText(['', 'Descartar', 'Só guardar', 'Virar tarefa']);

  const again = await pick(launched);
  expect(again).toBe(corner);
  await expect(window.getByRole('main').getByRole('link', { name: '2 pedidos esperando virar tarefa' })).toBeVisible();
  await noticeOf(corner).getByRole('button', { name: 'Só guardar' }).click();
  await expect(noticeOf(corner)).toHaveCount(0);
  await expect.poll(async () => (await keptState(dataDir)).inbox).toHaveLength(2);
  expect(await readdir(join(dataDir, 'dados', 'anexos'))).toHaveLength(2);
});

test('several messages clicked one by one become one request, with a print of each', async () => {
  launched = await launchApp('many');
  const { dataDir } = launched;

  const overlay = await cover(launched);
  await mark(overlay, { x: 300, y: 140 }, 1);
  await mark(overlay, { x: 300, y: 260 }, 2);
  const notice = noticeOf(await finish(launched, overlay));
  await expect(notice).toContainText('Guardado na Caixa de entrada');
  await expect(notice).toContainText('2 mensagens');

  await expect.poll(async () => (await keptState(dataDir)).inbox).toHaveLength(1);
  const [request] = (await keptState(dataDir)).inbox;
  // In reading order, whoever asked first, and the other person with their name.
  expect(request).toMatchObject({
    from: 'Marina Duarte',
    text: 'No extrato em PDF, o total precisa vir em negrito.\nCarlos Lima: Na aprovação em lote, mostra também quantos pedidos falharam.',
    source: 'teams',
    messageIds: ['1763993400002', '1763992920001'],
  });
  expect(request!.images).toHaveLength(2);
  expect(await readdir(join(dataDir, 'dados', 'anexos'))).toHaveLength(2);
});

test('a click on a mark takes the message back, and Esc keeps nothing', async () => {
  launched = await launchApp('ok');
  const { dataDir } = launched;

  const overlay = await cover(launched);
  await mark(overlay, { x: 300, y: 140 }, 1);
  const box = await overlay.locator('.mark').first().boundingBox();
  await overlay.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await expect(overlay.locator('.mark')).toHaveCount(0);
  await expect(overlay.locator('#count')).toHaveText('Nenhuma marcada');
  await expect(overlay.getByRole('button', { name: 'Pronto' })).toBeDisabled();

  await mark(overlay, { x: 300, y: 140 }, 1);
  const closing = overlay.waitForEvent('close');
  await overlay.keyboard.press('Escape').catch(() => undefined);
  await closing;
  // Nothing was kept (with no change, the data file is not even written), and no notice came up.
  await expect(launched.window.getByRole('main').getByRole('link', { name: /esperando virar tarefa/ })).toHaveCount(0);
  expect(existsSync(join(dataDir, 'dados', 'state.json')) ? (await keptState(dataDir)).inbox : []).toEqual([]);
  expect(launched.app.windows()).toHaveLength(1);
});

test('the same message picked again is not filed twice: the notice says where it is', async () => {
  launched = await launchApp('ok');
  const { dataDir } = launched;

  const corner = await pick(launched);
  await expect(noticeOf(corner)).toContainText('Guardado na Caixa de entrada');
  await noticeOf(corner).getByRole('button', { name: 'Só guardar' }).click();

  const again = await pick(launched);
  await expect(noticeOf(again)).toContainText('Essa mensagem já está na Caixa de entrada.');
  await expect.poll(async () => (await keptState(dataDir)).inbox).toHaveLength(1);
});

test('walking away with messages marked keeps them, once the cover has waited long enough', async () => {
  launched = await launchApp('ok', { env: { HARNESS_PICK_IDLE_MS: '1500' } });
  const { app, window, dataDir } = launched;

  const overlay = await cover(launched);
  const appearing = app.waitForEvent('window', (page) => page !== overlay && page !== window);
  await mark(overlay, { x: 300, y: 140 }, 1);
  await expect(noticeOf(await appearing)).toContainText('Guardado na Caixa de entrada');
  await expect.poll(async () => (await keptState(dataDir)).inbox).toHaveLength(1);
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
  await expect.poll(async () => (await keptState(dataDir)).inbox[0]?.text).toBe('Trocar o texto do botão de pagar.');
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

    await expect.poll(async () => (await keptState(dataDir)).inbox).toHaveLength(1);
    const [request] = (await keptState(dataDir)).inbox;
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
