import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { moveMouseTo, openFakeChat } from '../fixtures/fake-chat';
import { closeApp, coloursOf, keptState, launchApp } from './app';
import type { Launched } from './app';

/** O leitor gerado para o Windows (npm run build:reader); só lá dá para ler uma janela de verdade. */
const canReadForReal = process.platform === 'win32' && existsSync(join(process.cwd(), 'resources', 'bin', 'harness-reader.exe'));

/**
 * Pegar mensagens de verdade: a pessoa clica nas mensagens de um pedido na
 * tela, cada uma fica marcada, e o Enter as transforma num pedido só, com os
 * prints. Um aviso pequeno aparece no canto, e mais um clique o coloca numa
 * tarefa. (Aqui o leitor é o de mentira, que "vê" mensagens inventadas; o de
 * verdade é testado no Windows.)
 */

let launched: Launched | null = null;

test.afterEach(async () => {
  const closing = launched;
  launched = null;
  await closeApp(closing);
});

/** Uma pasta de dados em que a pessoa já tem uma tarefa em mãos. */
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
 * Uma pasta de dados com o Automático ligado, o Copilot conectado (responde
 * uma IA de mentira, com HARNESS_FAKE_AI) e um sistema cujo código a IA pode ler.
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

/** Pede para pegar pelo botão do próprio app e devolve a camada. */
async function cover({ app, window }: Launched): Promise<Page> {
  const opening = app.waitForEvent('window');
  await window.getByRole('button', { name: 'Pegar mensagem' }).click();
  const overlay = await opening;
  await expect(overlay.getByText('Clique nas mensagens do pedido')).toBeVisible();
  return overlay;
}

/** Clica numa mensagem na camada (nas coordenadas da própria camada) e espera ela ficar marcada. */
async function mark(overlay: Page, point: { x: number; y: number }, marked: number): Promise<void> {
  await overlay.mouse.click(point.x, point.y);
  await expect(overlay.locator('.mark:not(.reading)')).toHaveCount(marked);
  await expect(overlay.locator('#count')).toHaveText(marked === 1 ? '1 mensagem marcada' : `${marked} mensagens marcadas`);
}

/** Enter na camada: as mensagens marcadas viram um pedido só. Devolve o aviso do canto. */
async function finish({ app, window }: Launched, overlay: Page): Promise<Page> {
  // O aviso é uma janela própria na primeira vez, e a mesma janela depois disso.
  const known = app.windows().filter((page) => page !== overlay && page !== window);
  const appearing = known.length > 0 ? Promise.resolve(known[0]!) : app.waitForEvent('window');
  // O Enter fecha a página em que é apertado, então a resposta dele pode nunca voltar.
  await overlay.keyboard.press('Enter').catch(() => undefined);
  return appearing;
}

/** Pega uma mensagem: a camada, um clique, Enter. */
async function pick(launched: Launched, point = { x: 300, y: 140 }): Promise<Page> {
  const overlay = await cover(launched);
  await mark(overlay, point, 1);
  return finish(launched, overlay);
}

const noticeOf = (page: Page) => page.getByRole('region', { name: 'Mensagem que você acabou de pegar' });

test('uma mensagem pega da tela fica guardada com o print, e um clique no canto a coloca numa tarefa', async () => {
  const dataDir = await withATaskInHand();
  launched = await launchApp('ok', { dataDir });
  const { window } = launched;

  const corner = await pick(launched);
  const notice = noticeOf(corner);
  await expect(notice).toContainText('Guardado na Caixa de entrada');
  await expect(notice).toContainText('Marina Duarte: No extrato em PDF, o total precisa vir em negrito.');
  // O print é um arquivo do próprio app, mostrado à janela por um esquema de endereço só dele.
  const print = notice.locator('img');
  await expect(print).toHaveAttribute('src', /^harness-img:\/\/anexos\/[a-z0-9]+\.png$/);
  await expect.poll(() => print.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);

  // Já está na Caixa de entrada, aconteça o que acontecer depois.
  await expect(window.getByRole('main').getByRole('link', { name: '1 pedido esperando virar tarefa' })).toBeVisible();

  // A tarefa em mãos é oferecida; um clique coloca a mensagem nela.
  await notice.getByRole('button', { name: 'Extrato em PDF' }).click();
  await expect(notice).toContainText('Virou pendência de “Extrato em PDF”.');
  const pending = window.locator('section').filter({ has: window.getByRole('heading', { level: 2, name: 'Pendências' }) });
  await expect(pending.getByRole('checkbox', { name: 'No extrato em PDF, o total precisa vir em negrito.' })).toBeVisible();
  await expect.poll(async () => (await keptState(dataDir)).pending).toHaveLength(1);
  const [followUp] = (await keptState(dataDir)).pending;
  expect(followUp).toMatchObject({ taskId: 't-1', from: 'Marina Duarte', source: 'teams', messageIds: ['1763993400002'] });
  expect(await readdir(join(dataDir, 'dados', 'anexos'))).toHaveLength(1);

  // Um engano se desfaz no mesmo aviso: a mensagem volta a ser um pedido.
  await notice.getByRole('button', { name: 'Desfazer' }).click();
  await expect(notice).toContainText('Guardado na Caixa de entrada');
  await expect(window.getByRole('main').getByRole('link', { name: '1 pedido esperando virar tarefa' })).toBeVisible();

  // Descartar leva o print junto.
  await notice.getByRole('button', { name: 'Descartar' }).click();
  await expect(window.getByRole('main').getByRole('link', { name: /esperando virar tarefa/ })).toHaveCount(0);
  await expect.poll(() => readdir(join(dataDir, 'dados', 'anexos')), { timeout: 10_000 }).toEqual([]);
  await expect.poll(async () => (await keptState(dataDir)).inbox).toEqual([]);
});

test('com o Automático ligado, o canto acompanha a mensagem até o código ser lido, e cada passo seguinte é um clique', async () => {
  const dataDir = await withAutomatic();
  launched = await launchApp('ok', { dataDir, env: { HARNESS_FAKE_AI: '1' } });
  const { window } = launched;

  const notice = noticeOf(await pick(launched));
  // Lida, virou tarefa com o print, e o código dela foi lido: nenhum clique.
  await expect(notice).toContainText(/Tarefa criada: No extrato em PDF, o total precisa vir em negrito/, { timeout: 15_000 });
  await expect(notice).toContainText('Portal de Pagamentos MM');
  await notice.hover();
  await expect(notice).toContainText('Pré-validação pronta', { timeout: 15_000 });
  // A tela diz primeiro; o arquivo de dados recebe isso na próxima gravação.
  await expect.poll(async () => (await keptState(dataDir)).tasks.map((each) => each.prevalidation?.status)).toEqual(['done']);
  const [task] = (await keptState(dataDir)).tasks;
  expect(task).toMatchObject({ systemId: 'portal', origin: { automatic: true, draftBy: 'ai', request: { from: 'Marina Duarte', messageIds: ['1763993400002'] } } });
  expect(task!.origin!.request.images).toHaveLength(1);
  expect(task!.prevalidation).toMatchObject({ status: 'done', automatic: true });

  // "Desfazer": a tarefa some; a mensagem volta a ser um pedido, e o print fica.
  await notice.getByRole('button', { name: 'Desfazer' }).click();
  await expect(notice).toContainText('Guardado na Caixa de entrada');
  await expect.poll(async () => (await keptState(dataDir)).tasks).toEqual([]);
  await expect.poll(async () => (await keptState(dataDir)).inbox).toHaveLength(1);
  await expect.poll(() => readdir(join(dataDir, 'dados', 'anexos')), { timeout: 5000 }).toHaveLength(1);

  // "Virar tarefa" e "Abrir tarefa": dois cliques até estar olhando a tarefa.
  await notice.getByRole('button', { name: 'Virar tarefa' }).click();
  await expect(notice).toContainText('Tarefa criada', { timeout: 15_000 });
  await notice.getByRole('button', { name: 'Abrir tarefa' }).click();
  await expect(window.getByRole('heading', { level: 1, name: /No extrato em PDF, o total precisa vir em negrito/ })).toBeVisible();
  await expect(notice).toHaveCount(0);
});

test('quando o Automático termina de ler o código com a pessoa em outro lugar, o canto avisa', async () => {
  const dataDir = await withAutomatic();
  // Lento o bastante para fechar o aviso enquanto o código ainda está sendo lido.
  launched = await launchApp('ok', { dataDir, env: { HARNESS_FAKE_AI: '1', HARNESS_FAKE_AI_MS: '1500' } });
  const { app } = launched;

  const corner = await pick(launched);
  await expect(noticeOf(corner)).toContainText('Tarefa criada', { timeout: 15_000 });
  await expect(noticeOf(corner)).not.toContainText('Pré-validação pronta');
  // A pessoa o fecha e volta ao que estava fazendo: a janela do app não está na frente.
  await noticeOf(corner).getByRole('button', { name: 'Fechar' }).click();
  await expect(noticeOf(corner)).toHaveCount(0);
  // (O aviso também é uma janela "Harness": a do app é a grande.)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((each) => each.getBounds().width > 500)?.hide());

  await expect(noticeOf(corner)).toContainText('Pré-validação pronta', { timeout: 20_000 });
  await expect(noticeOf(corner).getByRole('button', { name: 'Abrir tarefa' })).toBeVisible();
});

test('fechar o app enquanto o código é lido deixa registrado que foi interrompido, e ele não é lido de novo sem um clique', async () => {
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
  // Nada recomeça a leitura sozinho.
  await new Promise((resolve) => setTimeout(resolve, 1500));
  expect((await keptState(dataDir)).tasks[0]?.prevalidation?.status).toBe('interrupted');
});

test('uma segunda mensagem toma o lugar da primeira no canto, e as duas ficam guardadas', async () => {
  // O leitor de mentira vê uma mensagem, depois outra.
  launched = await launchApp('many');
  const { window, dataDir } = launched;

  const corner = await pick(launched);
  await expect(noticeOf(corner)).toContainText('Guardado na Caixa de entrada');
  // Sem tarefa em mãos, não há onde colocá-la: ela é guardada, descartada ou vira tarefa.
  await expect(noticeOf(corner).getByRole('button')).toHaveText(['', 'Descartar', 'Só guardar', 'Virar tarefa']);

  const again = await pick(launched);
  expect(again).toBe(corner);
  await expect(window.getByRole('main').getByRole('link', { name: '2 pedidos esperando virar tarefa' })).toBeVisible();
  await noticeOf(corner).getByRole('button', { name: 'Só guardar' }).click();
  await expect(noticeOf(corner)).toHaveCount(0);
  await expect.poll(async () => (await keptState(dataDir)).inbox).toHaveLength(2);
  expect(await readdir(join(dataDir, 'dados', 'anexos'))).toHaveLength(2);
});

test('várias mensagens clicadas uma a uma viram um pedido só, com um print de cada', async () => {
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
  // Na ordem de leitura, quem pediu primeiro, e a outra pessoa com o nome dela.
  expect(request).toMatchObject({
    from: 'Marina Duarte',
    text: 'No extrato em PDF, o total precisa vir em negrito.\nCarlos Lima: Na aprovação em lote, mostra também quantos pedidos falharam.',
    source: 'teams',
    messageIds: ['1763993400002', '1763992920001'],
  });
  expect(request!.images).toHaveLength(2);
  expect(await readdir(join(dataDir, 'dados', 'anexos'))).toHaveLength(2);
});

test('um clique numa marca desmarca a mensagem, e Esc não guarda nada', async () => {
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
  // Nada foi guardado (sem mudança, o arquivo de dados nem é gravado), e nenhum aviso apareceu.
  await expect(launched.window.getByRole('main').getByRole('link', { name: /esperando virar tarefa/ })).toHaveCount(0);
  expect(existsSync(join(dataDir, 'dados', 'state.json')) ? (await keptState(dataDir)).inbox : []).toEqual([]);
  expect(launched.app.windows()).toHaveLength(1);
});

test('a mesma mensagem pega de novo não é guardada duas vezes: o aviso diz onde ela está', async () => {
  launched = await launchApp('ok');
  const { dataDir } = launched;

  const corner = await pick(launched);
  await expect(noticeOf(corner)).toContainText('Guardado na Caixa de entrada');
  await noticeOf(corner).getByRole('button', { name: 'Só guardar' }).click();

  const again = await pick(launched);
  await expect(noticeOf(again)).toContainText('Essa mensagem já está na Caixa de entrada.');
  await expect.poll(async () => (await keptState(dataDir)).inbox).toHaveLength(1);
});

test('sair de perto com mensagens marcadas as guarda, depois que a camada espera o bastante', async () => {
  launched = await launchApp('ok', { env: { HARNESS_PICK_IDLE_MS: '1500' } });
  const { app, window, dataDir } = launched;

  const overlay = await cover(launched);
  const appearing = app.waitForEvent('window', (page) => page !== overlay && page !== window);
  await mark(overlay, { x: 300, y: 140 }, 1);
  await expect(noticeOf(await appearing)).toContainText('Guardado na Caixa de entrada');
  await expect.poll(async () => (await keptState(dataDir)).inbox).toHaveLength(1);
});

test('onde não dá para ler o texto, o print fica guardado e o aviso pede uma linha', async () => {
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

test('no Windows, uma mensagem em outro programa vira um pedido, com quem a escreveu e um print limpo', async () => {
  test.skip(!canReadForReal, 'precisa do Windows e do leitor gerado com "npm run build:reader"');
  test.setTimeout(120_000);

  // Outro programa mostrando uma conversa do jeito do Teams, com o mesmo motor de navegador.
  const chat = await openFakeChat();
  try {
    launched = await launchApp('real');
    const { app, window, dataDir } = launched;
    await expect(window.getByRole('heading', { level: 1, name: 'Visão geral' })).toBeVisible();

    // O mouse da pessoa está sobre a mensagem, e o clique cai nesse mesmo ponto da camada.
    moveMouseTo(chat.point);
    const corner = await pick(launched, { x: chat.dip.x - chat.display.x, y: chat.dip.y - chat.display.y });
    const notice = noticeOf(corner);
    await expect(notice).toContainText('Marina Duarte: No extrato em PDF, o total precisa vir em negrito.', { timeout: 20_000 });

    await expect.poll(async () => (await keptState(dataDir)).inbox).toHaveLength(1);
    const [request] = (await keptState(dataDir)).inbox;
    expect(request).toMatchObject({ from: 'Marina Duarte', text: 'No extrato em PDF, o total precisa vir em negrito.' });

    // O print é a conversa como ela é: nem a camada nem o aviso aparecem na imagem.
    const [name] = await readdir(join(dataDir, 'dados', 'anexos'));
    const png = await readFile(join(dataDir, 'dados', 'anexos', name!));
    const [page] = await coloursOf(window, png, [{ x: 3, y: 3 }]);
    console.log(`colour at the corner of the print: ${JSON.stringify(page)}; notice at ${JSON.stringify(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((each) => each.getBounds())))}`);
    for (const channel of page!) expect(Math.abs(channel - 245)).toBeLessThanOrEqual(4);

    // O app saiu da frente para o clique e voltou para onde a pessoa o deixou.
    await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((each) => each.isVisible() && !each.isMinimized() && each.getTitle() === 'Harness' && each.getBounds().width > 500))).toBe(true);
  } finally {
    chat.close();
  }
});
