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

/** Quantas janelas o app tem, contadas pelo próprio app: a dele e o aviso do canto. */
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
  const started = await launchApp({ env: { HARNESS_TEST_BACKGROUND: '1' } });
  await expect(started.window.getByRole('heading', { level: 1, name: 'Sala de controle' })).toBeVisible();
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
  await expect(window.getByRole('heading', { level: 1, name: 'Sala de controle' })).toHaveCount(1);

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
  const dialog = window.getByRole('dialog', { name: 'Novo pedido ou card' });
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

test('chamado de fora para o check-in, mesmo escondido, ele volta direto para o check-in', async () => {
  launched = await launchInBackgroundMode();
  const { app, window } = launched;

  await closeItsWindow(app);
  await expect.poll(() => visible(app)).toBe(false);
  await openAgain(app, '--check-in');
  await expect.poll(() => visible(app)).toBe(true);
  // A janela do check-in, por cima da Sala.
  await expect(window.getByRole('dialog', { name: 'Check-in' })).toBeVisible();
  // Nenhuma camada cobre a tela: o app não lê mais as mensagens da tela.
  expect(await windowsOpen(app)).toBe(1);
});

test('uma janela escondida antes do primeiro desenho continua escondida', async () => {
  // Sem esperar a janela aparecer: ela é fechada assim que dá para alcançar a página.
  launched = await launchApp({ env: { HARNESS_TEST_BACKGROUND: '1' } });
  const { app, window } = launched;
  await closeItsWindow(app);
  await expect(window.getByRole('heading', { level: 1, name: 'Sala de controle' })).toBeVisible();
  // Tempo bastante para um primeiro desenho atrasado tê-la trazido de volta, se isso fosse acontecer.
  await window.waitForTimeout(1500);
  expect(await visible(app)).toBe(false);
});
