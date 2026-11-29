import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { app, BrowserWindow, ipcMain, nativeTheme, safeStorage, shell } from 'electron';
import type { Snapshot } from '@shared/api';
import { combinePieces, inReadingOrder } from '@shared/capture/combine';
import { CHANNELS } from '@shared/desktop';
import type { AppCommand, CaptureStatus } from '@shared/desktop';
import { whereFiled } from '@shared/rules/request';
import type { FiledAt } from '@shared/rules/request';
import { tasksCheckedOut } from '@shared/rules/branches';
import { freeMinutes } from '@shared/rules/calendar';
import { t } from '@shared/textos';
import { followMeetings, keepMeetingsFresh, whenAtTheComputer } from './calendar';
import { keepCardsFresh } from './cards';
import { closeNotice, followAutomatic, quietNotices, showAlready, showFocus, showNotice } from './capture/notice';
import { cancelPicking, pickMessages, pickOnce, readerState, stopPicking, stopReader, warmUpReader } from './capture/pick';
import type { Picked } from './capture/pick';
import { data, dataKept, openData, sayProblem, wireData } from './data';
import { createServices, stopServices } from './connect';
import { keepGoingAfterErrors } from './errors';
import { keepImage, registerImageScheme, serveImages, sweepImages } from './images';
import { loadPage } from './pages';
import { tendWhenIdle } from './brain';
import { checkLocalAi } from './local-ai/smoke';
import { voiceAddonPath, voiceResource } from './voice/addon';
import { checkVoice } from './voice/smoke';
import { answerMicAccess, guardPermissions } from './permissions';
import { followBranches } from './branches';
import { configureDataLocation, diagnosticsDir } from './paths';
import { keepShortcutsAlive, registerShortcut, releaseShortcuts, unregisterShortcut } from './shortcuts';
import { createTray, removeTray, sayStillHere, setTrayTitle } from './tray';

/** `--smoke` abre a janela escondida, confere que a interface foi desenhada e sai. */
const isSmokeRun = process.argv.includes('--smoke');

/** Em teste, o app fica na dele: sem atalhos globais, nada registrado no sistema. */
const isTestRun = process.env['HARNESS_TEST'] === '1';

/** Em teste, HARNESS_FAKE_MIC (um arquivo WAV) faz as vezes de microfone: o Chromium o toca como se o ouvisse. */
const fakeMic = isTestRun ? process.env['HARNESS_FAKE_MIC'] : undefined;
if (fakeMic) {
  app.commandLine.appendSwitch('use-fake-device-for-media-stream');
  app.commandLine.appendSwitch('use-file-for-fake-audio-capture', `${fakeMic}%noloop`);
}

/** A identidade do app no Windows; o mesmo valor de `appId` em electron-builder.yml. */
const APP_ID = 'dev.harness.desktop';

/** `--hidden` inicia o app ao lado do relógio sem mostrar a janela: é assim que ele inicia com o computador. */
const startsHidden = process.argv.includes('--hidden');
/** A janela, a biblioteca da IA e o processo da IA local (com o autoteste dela: o modelo minúsculo responde uma vez). */
const SMOKE_TIMEOUT_MS = 90_000;

/** Verdadeiro quando fechar a janela deixa o app rodando ao lado do relógio. */
let staysInBackground = process.env['HARNESS_TEST_BACKGROUND'] === '1';
/** Verdadeiro depois que a pessoa pediu para sair de verdade. */
let leaving = false;
let saidStillHere = false;
/**
 * Verdadeiro até a janela ser mostrada, ou guardada, pela primeira vez. A
 * primeira exibição espera a página ser desenhada, o que pode acontecer depois
 * que a pessoa (ou um atalho) já decidiu onde a janela deve ficar; essa decisão
 * vence.
 */
let firstShowPending = true;

function createMainWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 400,
    minHeight: 560,
    show: false,
    title: 'Harness',
    autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0A1424' : '#F4F6FA',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });

  window.once('ready-to-show', () => {
    if (!firstShowPending) return;
    firstShowPending = false;
    // Iniciado com o computador, ele espera ao lado do relógio; se não houver esse lugar, ele se mostra.
    if (!isSmokeRun && !(startsHidden && staysInBackground)) window.show();
  });
  // Fechar a janela não é sair: os atalhos continuam funcionando, e a janela fica a um clique.
  window.on('close', (event) => {
    if (leaving || !staysInBackground) return;
    event.preventDefault();
    firstShowPending = false;
    window.hide();
    if (!saidStillHere) {
      saidStillHere = true;
      sayStillHere(data().getSnapshot().settings.pickShortcut);
    }
  });
  // A camada e o aviso do canto também são janelas; eles vão embora quando a janela do próprio app vai.
  window.on('closed', () => {
    cancelPicking();
    closeNotice();
  });

  // A janela mostra este app e nada mais: links para fora abrem no navegador, e a
  // navegação dentro da janela para fora do app é recusada.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url).catch(() => undefined);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    const current = new URL(window.webContents.getURL());
    const target = new URL(url);
    if (target.origin !== current.origin || target.pathname !== current.pathname) {
      event.preventDefault();
    }
  });

  loadPage(window, 'index.html');

  return window;
}

async function runSmokeCheck(window: BrowserWindow): Promise<void> {
  const timeout = setTimeout(() => {
    console.error('smoke: the interface did not finish loading in time');
    app.exit(1);
  }, SMOKE_TIMEOUT_MS);

  window.webContents.once('did-fail-load', (_event, code, description) => {
    console.error(`smoke: load failed (${code}) ${description}`);
    app.exit(1);
  });

  await new Promise<void>((resolve) => window.webContents.once('did-finish-load', () => resolve()));

  // O React monta logo depois do carregamento; consulta por pouco tempo em vez de chutar uma espera.
  const probe = `new Promise((resolve) => {
    const started = Date.now();
    const check = () => {
      const heading = document.querySelector('h1');
      const nav = document.querySelector('nav');
      if (heading && nav) {
        resolve({ ok: true, heading: heading.textContent, nav: true, desktop: Boolean(window.desktop?.isDesktop) });
      } else if (Date.now() - started > 10000) {
        // Says which part is missing: the screen's title, or the navigation (on a narrow window, the one holding the Menu button).
        resolve({ ok: false, heading: heading ? heading.textContent : null, nav: Boolean(nav), desktop: Boolean(window.desktop?.isDesktop) });
      } else {
        setTimeout(check, 100);
      }
    };
    check();
  })`;
  const result = (await window.webContents.executeJavaScript(probe)) as {
    ok: boolean;
    heading: string | null;
    nav: boolean;
    desktop: boolean;
  };

  // A biblioteca da IA só carrega no primeiro uso da IA; aqui ela precisa carregar, como empacotada.
  const ai = await import('@microsoft/copilot-sdk').then(
    () => true,
    (error: unknown) => {
      console.error('smoke: the AI library did not load', error);
      return false;
    },
  );

  // O processo à parte da IA local inicia e o motor dela carrega, como empacotado (os arquivos ficam fora do arquivo compactado).
  const localAi = await checkLocalAi();
  if (!localAi.ok) console.error('smoke: the local AI did not start', localAi.problem);

  // O processo à parte da voz inicia e o arquivo nativo do motor de voz carrega, como empacotado.
  const where = { packaged: app.isPackaged, resourcesPath: process.resourcesPath, appPath: app.getAppPath() };
  const voice = await checkVoice({ addon: voiceAddonPath(where), testClip: voiceResource('teste.wav', where) });
  if (!voice.ok) console.error('smoke: the voice did not start', voice.problem);

  clearTimeout(timeout);
  console.log(`smoke: ${JSON.stringify({ ...result, ai, localAi: localAi.ok, voice: voice.ok })}`);
  console.log(`smoke-local-ai: ${JSON.stringify(localAi)}`);
  console.log(`smoke-voice: ${JSON.stringify(voice)}`);
  app.exit(result.ok && result.desktop && ai && localAi.ok && voice.ok ? 0 : 1);
}

/* ------------------------------------------------ a janela, quando é chamada */

function bringUp(window: BrowserWindow): void {
  firstShowPending = false;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

/** Onde a janela estava quando um atalho a chamou, para ela poder voltar para lá depois. */
let calledFrom: 'hidden' | 'minimized' | null = null;

/**
 * Traz o app para a frente para fazer uma coisa pedida de fora da janela dele:
 * um atalho, ou a bandeja. "Anotar pedido" volta para onde a pessoa estava
 * quando é fechado; a Conversa fica, para mostrar o que mudou.
 */
function summon(window: BrowserWindow, command: AppCommand): void {
  if (window.isDestroyed()) return;
  calledFrom = command !== 'capture' ? null : !window.isVisible() ? 'hidden' : window.isMinimized() ? 'minimized' : null;
  bringUp(window);
  window.webContents.send(CHANNELS.appCommand, command);
}

/* ------------------------------------------------------ pegar algo da tela */

/** Os atalhos globais como estão registrados agora, e se o sistema os deu ao app. */
const shortcuts = {
  capture: { keys: '', registered: false },
  pick: { keys: '', registered: false },
  pause: { keys: '', registered: false },
};

/** Uma reunião começa: os avisos esperam, sem som, até ela acabar. Nada pergunta coisa alguma à pessoa. */
function meetingStarted(): void {
  quietNotices(true);
}

/**
 * As reuniões acabaram: quando a pessoa estiver no computador, o canto lembra a
 * tarefa atual e o "onde parei" (nada para clicar), ou sugere uma tarefa que
 * caiba no tempo livre de agora, e diz quantos avisos esperaram.
 */
function meetingEnded(): void {
  const held = quietNotices(false);
  whenAtTheComputer(() => {
    const snapshot = data().getSnapshot();
    const after = { afterMeeting: true, ...(held > 0 ? { held } : {}) };
    const on = snapshot.focus && snapshot.tasks.find((task) => task.id === snapshot.focus?.taskId && task.stage !== 'done');
    if (on) {
      showFocus({ kind: 'back', taskId: on.id, ...after });
      return;
    }
    // Fora do horário de trabalho não há nada para sugerir.
    const free = freeMinutes(snapshot, new Date());
    if (free === undefined) return;
    const checkedOut = [...tasksCheckedOut(snapshot.tasks, snapshot.repositories.map((repository) => repository.localBranch))];
    showFocus({ kind: 'suggest', skip: [], checkedOut, freeMinutes: free, ...after });
  });
}

/** "Por onde começo?" no canto, sem abrir o app. */
function suggestNow(): void {
  const snapshot = data().getSnapshot();
  // Até a próxima reunião, quando o calendário é lido; até o fim do dia, quando não é.
  const free = freeMinutes(snapshot, new Date());
  const checkedOut = [...tasksCheckedOut(snapshot.tasks, snapshot.repositories.map((repository) => repository.localBranch))];
  showFocus({ kind: 'suggest', skip: [], checkedOut, ...(free === undefined ? {} : { freeMinutes: free }) });
}

/** A tarefa atual, para a bandeja. */
function nowForTray(): { title: string } | null {
  const snapshot = data().getSnapshot();
  const on = snapshot.focus && snapshot.tasks.find((task) => task.id === snapshot.focus?.taskId);
  return on ? { title: on.title } : null;
}
let lastCaptureFolder: string | null = null;

/** Para que serve uma captura: `file` a guarda como pedido; `test` só mostra o que foi lido. */
type PickPurpose = 'file' | 'test';

/**
 * O que foi pego vira um pedido, com um print de cada mensagem, e o aviso do
 * canto oferece o próximo passo. Uma mensagem já anotada não é anotada duas vezes.
 */
async function file(picks: Picked[]): Promise<void> {
  const last = picks.at(-1);
  if (!last) return;
  const snapshot = data().getSnapshot();
  const filedBefore = (picked: Picked): FiledAt | undefined =>
    picked.messageId === undefined ? undefined : whereFiled(snapshot, picked.messageId);
  const fresh = picks.filter((picked) => !filedBefore(picked));
  if (fresh.length === 0) {
    const where = filedBefore(picks[0]!);
    if (where) showAlready(alreadyFiled(snapshot, where, picks.length), last.display);
    return;
  }

  const ordered = inReadingOrder(
    fresh.map((picked) => ({ picked, messageId: picked.messageId, at: { display: picked.display.bounds.x, top: picked.mark.y, left: picked.mark.x } })),
  );
  const combined = combinePieces(ordered.map(({ picked, messageId, at }) => ({ text: picked.test.text, from: picked.test.from, messageId, at })));
  const prints = ordered.flatMap(({ picked }) => (picked.png && picked.size ? [{ png: picked.png, size: picked.size }] : []));
  // Nem uma palavra nem uma imagem: não há nada para guardar.
  if (!combined.text && prints.length === 0) return;
  const kept = await Promise.all(prints.map((print) => keepImage(print.png, print.size)));
  try {
    const request = await data().addInboxItem({
      text: combined.text || t.pick.noText,
      from: combined.from,
      source: ordered.some(({ picked }) => picked.fromTeams) ? 'teams' : 'other',
      images: kept.length > 0 ? kept.map((each) => each.image) : undefined,
      messageIds: combined.messageIds.length > 0 ? combined.messageIds : undefined,
    });
    showNotice(request.id, last.display);
  } finally {
    for (const each of kept) each.settle();
  }
}

/** Onde já estão as mensagens pegas antes, dito no aviso do canto. */
function alreadyFiled(snapshot: Snapshot, where: FiledAt, count: number): string {
  const titleOf = (taskId: string): string => snapshot.tasks.find((task) => task.id === taskId)?.title ?? '';
  switch (where.kind) {
    case 'request':
      return t.pick.alreadyRequest(count);
    case 'pending':
      return t.pick.alreadyPending(count, titleOf(where.taskId));
    case 'task':
      return t.pick.alreadyTask(count, titleOf(where.taskId));
  }
}

/**
 * Faz uma captura. Quando a pessoa está olhando a janela do próprio app, a
 * janela sai da frente antes (o que a pessoa quer clicar está atrás dela) e
 * volta depois. Uma janela que só está aberta em algum lugar fica como está.
 */
async function runPick(window: BrowserWindow, purpose: PickPurpose): Promise<void> {
  // Pedida uma segunda vez, com a tela coberta, encerra a captura em andamento: com o que está marcado, ou nada.
  if (stopPicking()) return;
  const inTheWay = window.isVisible() && !window.isMinimized() && window.isFocused();
  if (inTheWay) window.minimize();

  let picked: Picked | null = null;
  try {
    if (purpose === 'test') {
      picked = await pickOnce({ keepPrintForDiagnosis: true });
    } else {
      const picks = await pickMessages();
      picked = picks?.at(-1) ?? null;
      if (picks) await file(picks);
    }
  } catch (error) {
    console.error('capture failed', error);
  }
  if (window.isDestroyed()) return;
  if (picked) lastCaptureFolder = picked.test.folder;

  if (purpose === 'test') {
    // O resultado aparece no app, então o app vem para a frente. Uma captura abandonada deixa tudo como estava.
    if (picked || inTheWay) {
      if (window.isMinimized()) window.restore();
      window.show();
      if (picked) window.focus();
    }
    window.webContents.send(CHANNELS.captureResult, picked?.test ?? null);
    return;
  }
  // De volta para onde a pessoa estava: no app, se ela começou por ele; senão, onde quer que ela esteja.
  if (inTheWay && window.isMinimized()) window.restore();
}

function wireCapture(window: BrowserWindow): void {
  // Só a janela principal pode pedir; as camadas de clique têm um canal próprio, mais restrito.
  const fromMainWindow = (event: Electron.IpcMainInvokeEvent): boolean =>
    !window.isDestroyed() && event.sender.id === window.webContents.id;

  ipcMain.handle(CHANNELS.captureStatus, async (event): Promise<CaptureStatus | null> =>
    fromMainWindow(event)
      ? {
          reader: await readerState(),
          shortcut: { keys: data().getSnapshot().settings.pickShortcut, registered: shortcuts.pick.registered },
        }
      : null,
  );
  ipcMain.handle(CHANNELS.captureStart, (event) => {
    if (fromMainWindow(event)) void runPick(window, 'test');
  });
  ipcMain.handle(CHANNELS.captureOpenFolder, async (event) => {
    if (!fromMainWindow(event)) return;
    const folder = lastCaptureFolder ?? diagnosticsDir();
    await mkdir(folder, { recursive: true });
    await shell.openPath(folder);
  });

  if (!isSmokeRun) warmUpReader();
}

/**
 * Mantém os dois atalhos globais de acordo com o que os ajustes dizem. Quando o
 * sistema recusa um (outro programa já o usa), a pessoa fica sabendo.
 */
function keepShortcutsInStep(window: BrowserWindow): void {
  const actions = {
    capture: (): void => summon(window, 'capture'),
    pick: (): void => void runPick(window, 'file'),
    // O atalho de pausa mantém o nome nos ajustes; ele abre a Conversa.
    pause: (): void => summon(window, 'talk'),
  };
  const sync = (): void => {
    const { captureShortcut, pickShortcut, pauseShortcut } = data().getSnapshot().settings;
    const wanted = { capture: captureShortcut, pick: pickShortcut, pause: pauseShortcut };
    for (const name of ['capture', 'pick', 'pause'] as const) {
      const held = shortcuts[name];
      if (held.keys === wanted[name]) continue;
      if (held.keys) unregisterShortcut(held.keys);
      shortcuts[name] = { keys: wanted[name], registered: registerShortcut(wanted[name], actions[name]) };
      data().setProblem({ kind: 'shortcut-taken', shortcut: name }, !shortcuts[name].registered);
    }
  };
  sync();
  data().subscribe(sync);
  keepShortcutsAlive();
}

/** Iniciar com o computador é escolha da pessoa, guardada nos ajustes. Só um app instalado consegue fazer isso. */
function keepLoginItemInStep(): void {
  if (!app.isPackaged || process.platform !== 'win32') return;
  let applied: boolean | null = null;
  const sync = (): void => {
    const wanted = data().getSnapshot().settings.startWithSystem;
    if (wanted === applied) return;
    applied = wanted;
    app.setLoginItemSettings({ openAtLogin: wanted, args: ['--hidden'] });
  };
  sync();
  data().subscribe(sync);
}

/** Um print a que ninguém mais se refere é apagado, um instante depois da mudança que o deixou órfão. */
function keepImagesTidy(): void {
  let timer: NodeJS.Timeout | null = null;
  const sweep = (): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void sweepImages(data().getSnapshot()).catch(() => undefined), 1500);
  };
  data().subscribe(sweep);
  sweep();
}

configureDataLocation();
// No Linux, os testes não têm um chaveiro para guardar segredos; usam a chave fixa do Chromium, só para testes.
if (isTestRun && process.platform === 'linux') app.commandLine.appendSwitch('password-store', 'basic');
// Daqui em diante, um erro que ninguém pegou é registrado e contado à pessoa, em vez de parar o app.
keepGoingAfterErrors({
  tell: () => sayProblem({ kind: 'app-error' }),
  // Uma autoverificação que encontrou um erro falhou, seja o que for que ela tenha visto além disso.
  ...(isSmokeRun ? { giveUp: () => app.exit(1) } : {}),
});
/** Em teste: uma rodada do jardineiro com a IA local, assim que o app conhece os modelos dela. */
async function thinkNowForTest(): Promise<void> {
  for (let tries = 0; tries < 100 && !data().getSnapshot().localAi?.gardener.model; tries++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await data().tendBrain({ localAi: true });
}

registerImageScheme();
app.setAppUserModelId(APP_ID);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // Abrir o app de novo enquanto ele roda (pelo menu Iniciar, por exemplo) traz a janela dele para a
  // frente. Aberto com "--anotar" ou "--pegar", ele vai direto para isso: o menu da barra de tarefas
  // usa esses argumentos, e também pode usá-los qualquer outra coisa capaz de iniciar um programa.
  let mainWindow: BrowserWindow | null = null;
  app.on('second-instance', (_event, argv) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (argv.includes('--anotar')) summon(mainWindow, 'capture');
    else if (argv.includes('--pegar')) void runPick(mainWindow, 'file');
    else bringUp(mainWindow);
  });

  void app.whenReady().then(async () => {
    if (isTestRun && process.platform === 'linux') safeStorage.setUsePlainTextEncryption(true);
    // Os dados são lidos antes de qualquer coisa aparecer, para que a primeira tela já seja a da pessoa.
    // O microfone só para a janela principal, e só para som; nada mais que as páginas possam pedir.
    const isMainWindow = (contents: Electron.WebContents | null): boolean =>
      contents !== null && mainWindow !== null && !mainWindow.isDestroyed() && contents.id === mainWindow.webContents.id;
    guardPermissions(isMainWindow);
    answerMicAccess(isMainWindow);
    await openData({ services: createServices });
    serveImages();
    keepImagesTidy();
    if (!isSmokeRun && !isTestRun) {
      const tray = createTray({
        open: () => mainWindow && bringUp(mainWindow),
        capture: () => mainWindow && summon(mainWindow, 'capture'),
        pick: () => mainWindow && void runPick(mainWindow, 'file'),
        quit: () => app.quit(),
        shortcuts: () => {
          const { captureShortcut, pickShortcut, pauseShortcut } = data().getSnapshot().settings;
          return { capture: captureShortcut, pick: pickShortcut, pause: pauseShortcut };
        },
        now: nowForTray,
        talk: () => mainWindow && summon(mainWindow, 'talk'),
        suggest: suggestNow,
      });
      staysInBackground = tray !== null;
      // Com o mouse em cima, o ícone diz qual é a tarefa atual.
      let title: string | null = null;
      const sayTitle = (): void => {
        const now = nowForTray();
        const next = now ? now.title : null;
        if (next !== title) setTrayTitle((title = next));
      };
      sayTitle();
      data().subscribe(sayTitle);
    }

    const window = createMainWindow();
    mainWindow = window;
    wireData(window, { pickFromScreen: () => void runPick(window, 'file') });
    wireCapture(window);
    followAutomatic({
      // "Abrir tarefa" no canto: o app aparece naquela tarefa, e fica.
      open: (taskId) => {
        if (window.isDestroyed()) return;
        calledFrom = null;
        bringUp(window);
        window.webContents.send(CHANNELS.appCommand, { kind: 'open-task', taskId } satisfies AppCommand);
      },
      looking: () => !window.isDestroyed() && window.isVisible() && window.isFocused(),
    });
    ipcMain.on(CHANNELS.appCommandDone, (event) => {
      if (window.isDestroyed() || event.sender.id !== window.webContents.id) return;
      // O que o atalho abriu foi fechado: o app volta para onde estava, e a pessoa também.
      if (calledFrom === 'hidden') window.hide();
      else if (calledFrom === 'minimized') window.minimize();
      calledFrom = null;
    });
    if (!isSmokeRun && !isTestRun) {
      keepShortcutsInStep(window);
      keepLoginItemInStep();
      // Os cards da pessoa, a cada poucos minutos: um teste os pede por conta própria.
      keepCardsFresh();
      // As reuniões da pessoa, a cada dez minutos, depois que o calendário é conectado.
      keepMeetingsFresh();
      // O jardineiro do Cérebro, enquanto o computador descansa: no máximo uma vez por hora.
      tendWhenIdle();
      // As duas coisas mais feitas, a um clique com o botão direito na barra de tarefas.
      if (app.isPackaged && process.platform === 'win32') {
        const task = (argument: string, title: string): Electron.Task => ({
          program: process.execPath,
          arguments: argument,
          title,
          description: title,
          iconPath: process.execPath,
          iconIndex: 0,
        });
        app.setUserTasks([task('--anotar', t.tray.capture), task('--pegar', t.tray.pick)]);
      }
    } else if (isTestRun && process.env['HARNESS_LOCAL_AI_NOW'] === '1') {
      // Um teste não espera o computador descansar: uma rodada com a IA local, assim que os modelos forem conhecidos.
      void thinkNowForTest();
    }
    if (!isSmokeRun) {
      // Fazer checkout da branch de uma tarefa a torna a tarefa atual; o canto avisa.
      followBranches({ switched: (taskId) => showFocus({ kind: 'switched', taskId }) });
      // Reuniões: enquanto uma acontece, os avisos esperam, e o fim dela lembra a pessoa da tarefa atual.
      followMeetings({ started: meetingStarted, ended: meetingEnded });
    }
    if (isSmokeRun) void runSmokeCheck(window);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  // Nada digitado no último instante se perde: o app só sai quando tudo está no disco.
  let kept = false;
  let stopped = false;
  app.on('before-quit', (event) => {
    leaving = true;
    if (kept) return;
    event.preventDefault();
    // O que a IA está fazendo para; uma leitura de código interrompida avisa quando o app abrir de novo.
    if (!stopped) {
      stopped = true;
      try {
        data().dispose();
      } catch {
        // Os dados nunca abriram: não há nada em andamento.
      }
    }
    // Guardado ou não, o app sai: um disco em que não dá para escrever não pode mantê-lo aberto para sempre.
    void dataKept()
      .catch(() => undefined)
      .then(() => {
        kept = true;
        app.quit();
      });
  });

  app.on('will-quit', () => {
    void stopServices();
    releaseShortcuts();
    stopReader();
    closeNotice();
    removeTray();
  });
}
