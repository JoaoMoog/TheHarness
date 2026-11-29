import { expect, test } from '@playwright/test';
import type { ElectronApplication } from '@playwright/test';
import { closeApp, keptState, launchApp } from './app';
import type { Launched } from './app';

/**
 * O app como algo que fica por perto: fechar a janela o deixa rodando (para os
 * atalhos continuarem funcionando), e ele aparece quando chamado. A bandeja em
 * si precisa de uma área de trabalho de verdade; o que se testa aqui é aonde a
 * bandeja e os atalhos levam.
 */

let launched: Launched | null = null;

test.afterEach(async () => {
  const closing = launched;
  launched = null;
  await closeApp(closing);
});

const visible = (app: ElectronApplication): Promise<boolean> =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((window) => window.isVisible()));

/** Quantas janelas o app tem, contadas pelo próprio app: a dele, a camada, o aviso do canto. */
const windowsOpen = (app: ElectronApplication): Promise<number> =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);

/**
 * O que abrir o app uma segunda vez faz, com os argumentos dados.
 *
 * É feito numa rodada do próprio app, como o sistema faz. Feito direto da
 * chamada do teste, o app estaria abrindo e fechando janelas de dentro do
 * depurador dele, e de vez em quando isso derruba o Electron ou o deixa travado
 * (cerca de 1 vez em 20, aqui), o que não tem nada a ver com o app.
 */
const openAgain = (app: ElectronApplication, ...argv: string[]): Promise<void> =>
  app.evaluate(
    ({ app: electron }, given) =>
      new Promise<void>((resolve) => {
        setImmediate(() => {
          electron.emit('second-instance', {}, given);
          resolve();
        });
      }),
    argv,
  );

/** O que o X da janela faz. Numa rodada do próprio app, pelo mesmo motivo. */
const closeItsWindow = (app: ElectronApplication): Promise<void> =>
  app.evaluate(
    ({ BrowserWindow }) =>
      new Promise<void>((resolve) => {
        setImmediate(() => {
          BrowserWindow.getAllWindows()[0]!.close();
          resolve();
        });
      }),
  );

/** O app rodando como roda quando tem um lugar ao lado do relógio, com a janela na tela. */
async function launchInBackgroundMode(): Promise<Launched> {
  const started = await launchApp('ok', { env: { HARNESS_TEST_BACKGROUND: '1' } });
  await expect(started.window.getByRole('heading', { level: 1, name: 'Visão geral' })).toBeVisible();
  // Uma pessoa fecha uma janela que consegue ver: espere até ela estar mesmo na tela.
  await expect.poll(() => visible(started.app)).toBe(true);
  return started;
}

test('fechar a janela deixa o app rodando, e abrir de novo traz a janela de volta', async () => {
  launched = await launchInBackgroundMode();
  const { app, window } = launched;

  await closeItsWindow(app);
  await expect.poll(() => visible(app)).toBe(false);
  // Ainda a mesma página, com o que havia nela.
  await expect(window.getByRole('heading', { level: 1, name: 'Visão geral' })).toHaveCount(1);

  await openAgain(app);
  await expect.poll(() => visible(app)).toBe(true);
});

test('chamado para anotar um pedido enquanto está escondido, o app anota e volta para onde estava', async () => {
  launched = await launchInBackgroundMode();
  const { app, window, dataDir } = launched;
  await closeItsWindow(app);
  await expect.poll(() => visible(app)).toBe(false);

  // Aonde levam o atalho que vale no sistema todo, a bandeja e o menu da barra de tarefas.
  await openAgain(app, '--anotar');
  await expect.poll(() => visible(app)).toBe(true);
  const dialog = window.getByRole('dialog', { name: 'Anotar pedido' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('textbox', { name: 'O que pediram' }).fill('Trocar o texto do botão de pagar.');
  await dialog.getByRole('textbox', { name: 'O que pediram' }).press('Enter');

  // A anotação fica guardada, e o app sai do caminho de novo.
  await expect(dialog).toBeHidden();
  await expect.poll(() => visible(app)).toBe(false);
  // O arquivo é gravado um instante depois de a tela mudar: a leitura espera por ele.
  await expect.poll(async () => (await keptState(dataDir)).inbox.map((item) => item.text)).toEqual(['Trocar o texto do botão de pagar.']);

  // Chamado quando já estava na tela, ele continua lá depois.
  await openAgain(app);
  await openAgain(app, '--anotar');
  await expect(dialog).toBeVisible();
  await window.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(await visible(app)).toBe(true);
});

test('quando pedem de fora para pegar mensagens, ele cobre a tela para elas serem clicadas', async () => {
  launched = await launchInBackgroundMode();
  const { app } = launched;

  const cover = app.waitForEvent('window');
  await openAgain(app, '--pegar');
  const overlay = await cover;
  await expect(overlay.getByText('Clique nas mensagens do pedido')).toBeVisible();
  // Pedir de novo sem nada marcado tira a camada, como faz apertar o atalho duas vezes.
  await openAgain(app, '--pegar');
  await expect.poll(() => app.windows().length).toBe(1);
});

test('chamado duas vezes seguidas, antes mesmo de a camada ser desenhada, nada fica na tela', async () => {
  launched = await launchInBackgroundMode();
  const { app } = launched;

  // Como quando o atalho fica apertado um instante a mais: a segunda chamada vem junto com a primeira.
  // (Quem diz quantas janelas há é o próprio app: a camada pode ir e vir antes de o teste saber dela.)
  await openAgain(app, '--pegar');
  await openAgain(app, '--pegar');
  await expect.poll(() => windowsOpen(app)).toBe(1);

  // E a chamada seguinte cobre a tela como se nada tivesse acontecido, e a outra depois dela a descobre.
  await openAgain(app, '--pegar');
  await expect.poll(() => windowsOpen(app)).toBe(2);
  await openAgain(app, '--pegar');
  await expect.poll(() => windowsOpen(app)).toBe(1);
});

test('quando pedem para sair com a tela coberta, o app sai', async () => {
  launched = await launchInBackgroundMode();
  const { app } = launched;

  const cover = app.waitForEvent('window');
  await openAgain(app, '--pegar');
  await expect((await cover).getByText('Clique nas mensagens do pedido')).toBeVisible();

  // Fechar reprova o teste se o app ainda estiver lá alguns segundos depois de pedirem que saia.
  const closing = launched;
  launched = null;
  await closeApp(closing);
});

test('uma janela escondida antes do primeiro desenho continua escondida', async () => {
  // Sem esperar a janela aparecer: ela é fechada assim que dá para alcançar a página.
  launched = await launchApp('ok', { env: { HARNESS_TEST_BACKGROUND: '1' } });
  const { app, window } = launched;
  await closeItsWindow(app);
  await expect(window.getByRole('heading', { level: 1, name: 'Visão geral' })).toBeVisible();
  // Tempo bastante para um primeiro desenho atrasado tê-la trazido de volta, se isso fosse acontecer.
  await window.waitForTimeout(1500);
  expect(await visible(app)).toBe(false);
});
