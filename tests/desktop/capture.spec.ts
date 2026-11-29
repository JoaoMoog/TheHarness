import { existsSync } from 'node:fs';
import { cp, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { cropAroundPoint, cropForElement } from '../../src/shared/capture/crop';
import { moveMouseTo, openFakeChat } from '../fixtures/fake-chat';
import { closeApp, coloursOf, launchApp, pngSize } from './app';
import type { Launched } from './app';

/** O leitor gerado para o Windows (npm run build:reader); só lá dá para ler uma janela de verdade. */
const REAL_READER = join(process.cwd(), 'resources', 'bin', 'harness-reader.exe');
const canReadForReal = process.platform === 'win32' && existsSync(REAL_READER);

let launched: Launched;

test.afterEach(async () => {
  await closeApp(launched);
});

/** Abre a tela de Ajustes e começa uma captura; devolve a página transparente que espera o clique. */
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
 * Clica na camada. O clique fecha a própria página onde cai, então a resposta
 * para "o clique passou?" pode nunca voltar; tudo bem.
 */
async function clickCover(overlay: Page, x: number, y: number): Promise<void> {
  await overlay.mouse.click(x, y).catch(() => undefined);
}

/** Um elemento de uma leitura, como fica guardado no disco. */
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

async function captureFolders(dataDir: string): Promise<string[]> {
  return readdir(join(dataDir, 'dados', 'diagnostico')).catch(() => []);
}

const result = (window: Page) => window.getByRole('region', { name: 'O que eu peguei' });

/** O tamanho da tela em que o app está e o da imagem que o app tira dela. */
async function screenOf({ app }: Launched): Promise<{ display: { width: number; height: number }; bitmap: { width: number; height: number } }> {
  const { width, height, scale } = await app.evaluate(({ screen }) => {
    const display = screen.getPrimaryDisplay();
    return { ...display.size, scale: display.scaleFactor };
  });
  return { display: { width, height }, bitmap: { width: Math.round(width * scale), height: Math.round(height * scale) } };
}

test('o app abre na primeira tela, longe de qualquer dado de verdade', async () => {
  launched = await launchApp();
  await expect(launched.window.getByRole('heading', { level: 1, name: 'Visão geral' })).toBeVisible();
  expect(await launched.window.evaluate(() => Boolean(window.desktop?.isDesktop))).toBe(true);
  expect(await captureFolders(launched.dataDir)).toEqual([]);
});

test('um clique na tela fica guardado como print e como texto, e é mostrado de volta', async () => {
  launched = await launchApp('ok');
  const { window, dataDir } = launched;
  const overlay = await startPicking(launched);
  await clickCover(overlay, 300, 140);

  await expect(result(window)).toContainText('Reconheci uma mensagem de conversa.');
  await expect(result(window)).toContainText('Marina Duarte');
  await expect(result(window)).toContainText('No extrato em PDF, o total precisa vir em negrito.');
  await expect(result(window)).toContainText('ms-teams');
  await expect(result(window).getByRole('img', { name: 'Print do que foi pego' })).toBeVisible();
  // A camada transparente sumiu.
  expect(launched.app.windows()).toHaveLength(1);

  const [folder, ...others] = await captureFolders(dataDir);
  expect(others).toEqual([]);
  const at = (name: string): string => join(dataDir, 'dados', 'diagnostico', folder!, name);

  // O print é recortado em volta da mensagem que o leitor mediu: a linha do autor e o texto,
  // que o leitor de mentira põe em 100,100 com 400x60 num monitor de 1280x800, mais uma margem.
  const { bitmap } = await screenOf(launched);
  const cut = cropForElement([100, 100, 400, 60], { x: 0, y: 0, w: 1280, h: 800 }, bitmap);
  expect(cut).not.toBeNull();
  expect(pngSize(await readFile(at('captura.png')))).toEqual({ width: cut!.width, height: cut!.height });

  // A leitura no disco diz como o outro programa é montado, mas não o que estava escrito nele.
  const report = await readFile(at('leitura.json'), 'utf8');
  expect(report).not.toContain('Marina');
  expect(report).not.toContain('negrito');
  expect(report).toContain('message-body-1763993400002');
  expect(JSON.parse(report)).toMatchObject({ understoodAs: 'message', reading: { ok: true, window: { process: 'ms-teams' } } });
  expect(await readFile(at('LEIA-ME.txt'), 'utf8')).toContain('leitura.json');
});

test('Esc desiste sem guardar nada', async () => {
  launched = await launchApp('ok');
  const overlay = await startPicking(launched);
  // A tecla fecha a página em que foi apertada, então o aperto pode não chegar a dar retorno.
  await overlay.keyboard.press('Escape').catch(() => undefined);

  await expect(launched.window.getByText('Captura cancelada.')).toBeVisible();
  await expect(result(launched.window)).toHaveCount(0);
  expect(launched.app.windows()).toHaveLength(1);
  expect(await captureFolders(launched.dataDir)).toEqual([]);
});

test('pedir de novo com a tela coberta tira a camada', async () => {
  launched = await launchApp('ok');
  await startPicking(launched);
  // O que o atalho faz quando apertado uma segunda vez.
  await launched.window.evaluate(() => window.desktop?.capture.start());

  await expect(launched.window.getByText('Captura cancelada.')).toBeVisible();
  expect(launched.app.windows()).toHaveLength(1);
  expect(await captureFolders(launched.dataDir)).toEqual([]);
});

test('sem leitor o print fica guardado mesmo assim, recortado em volta do clique', async () => {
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

test('um leitor que trava é interrompido e o print fica guardado mesmo assim', async () => {
  launched = await launchApp('slow');
  const overlay = await startPicking(launched);
  await clickCover(overlay, 640, 400);

  await expect(result(launched.window)).toContainText('A leitura demorou demais e foi interrompida.', { timeout: 15_000 });
  await expect(result(launched.window).getByRole('img', { name: 'Print do que foi pego' })).toBeVisible();
});

test('no Windows, uma mensagem em outro programa é lida de verdade, do clique ao print', async () => {
  test.skip(!canReadForReal, 'precisa do Windows e do leitor gerado com "npm run build:reader"');
  test.setTimeout(120_000);

  // Outro programa mostrando uma conversa do jeito do Teams, com o mesmo motor de navegador.
  const chat = await openFakeChat();
  try {
    launched = await launchApp('real');
    const { window, dataDir } = launched;
    await window.evaluate(() => {
      location.hash = '#ajustes';
    });
    await expect(window.getByRole('heading', { name: 'Teste de captura' })).toBeVisible();
    await expect(window.getByText('Neste computador o Harness guarda só o print.')).toHaveCount(0);

    // O mouse da pessoa está sobre a mensagem, e o clique cai nesse mesmo ponto da camada.
    moveMouseTo(chat.point);
    const overlay = await startPicking(launched);
    await clickCover(overlay, chat.dip.x - chat.display.x, chat.dip.y - chat.display.y);

    await expect(result(window)).toBeVisible({ timeout: 20_000 });
    const [folder] = await captureFolders(dataDir);
    const at = (name: string): string => join(dataDir, 'dados', 'diagnostico', folder!, name);
    const written = await readFile(at('leitura.json'), 'utf8');
    // Mostrado no log do workflow: como uma janela de verdade respondeu, sem o que estava escrito nela.
    console.log(`leitura.json: ${JSON.stringify(JSON.parse(written)).slice(0, 12_000)}`);
    // E guardado pelo workflow, com o print, ao lado das amostras do próprio leitor.
    await cp(join(dataDir, 'dados', 'diagnostico', folder!), join(process.cwd(), 'test-results', 'windows-capture'), { recursive: true });

    await expect(result(window)).toContainText('Reconheci uma mensagem de conversa.');
    await expect(result(window)).toContainText('Marina Duarte');
    await expect(result(window)).toContainText('No extrato em PDF, o total precisa vir em negrito.');
    await expect(result(window)).toContainText('Conversa de teste');

    // O print é a própria mensagem, não a caixa padrão em volta do clique.
    const report = JSON.parse(written) as {
      cut: { x: number; y: number; width: number; height: number };
      understoodAs: string;
      reading: { subtree: Seen };
    };
    expect(report.understoodAs).toBe('message');
    const png = await readFile(at('captura.png'));
    expect(pngSize(png)).toEqual({ width: report.cut.width, height: report.cut.height });

    // E mostra a outra janela como ela é: a camada do próprio app já tinha sumido antes de a imagem ser tirada.
    // A conversa de mentira é cinza-clara com mensagens brancas; sob a camada, as duas sairiam mais escuras.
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
    // O que fica guardado no disco diz como a janela é montada, não o que estava escrito nela.
    expect(written).not.toContain('Marina');
    expect(written).toContain('message-body-1001');
  } finally {
    chat.close();
  }
});
