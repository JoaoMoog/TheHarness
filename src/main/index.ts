import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { app, BrowserWindow, clipboard, ipcMain, nativeTheme, Notification, safeStorage, shell } from 'electron';
import { CHANNELS } from '@shared/contracts/desktop';
import type { AppCommand } from '@shared/contracts/desktop';
import { tasksCheckedOut } from '@shared/domain/delivery/branches';
import { freeMinutes } from '@shared/domain/calendar/calendar';
import { t } from '@shared/presentation/textos';
import { followMeetings, keepMeetingsFresh, whenAtTheComputer } from './jobs/calendar';
import { keepTeamsFresh } from './jobs/teams';
import { keepCardsFresh } from './jobs/cards';
import { closeNotice, followAutomatic, quietNotices, showFocus } from './platform/notice';
import { data, dataKept, keepMcpServer, openData, sayProblem, stopMcpServer, wireData } from './app/data';
import { watchFollowUps } from './jobs/follow-up';
import { focusModeOn } from '@shared/domain/control/focus-mode';
import { currentTask, oneThingOn } from '@shared/domain/control/thread';
import type { Meeting } from '@shared/domain/calendar/model';
import { watchHealthNotices } from './jobs/health-notice';
import { createServices, stopServices } from './adapters';
import { keepGoingAfterErrors } from './platform/errors';
import { registerImageScheme, serveImages, sweepImages } from './platform/images';
import { loadPage } from './platform/pages';
import { tendWhenIdle } from './jobs/brain';
import { checkLocalAi } from './workers/local-ai/smoke';
import { voiceAddonPath, voiceResource } from './workers/voice/addon';
import { checkVoice } from './workers/voice/smoke';
import { createReadingService, readingFiles } from './workers/reading/service';
import type { ReadingService } from './workers/reading/service';
import { answerMicAccess, guardPermissions, guardWindows } from './platform/permissions';
import { followBranches } from './jobs/branches';
import { configureDataLocation } from './platform/paths';
import { keepShortcutsAlive, registerShortcut, releaseShortcuts, unregisterShortcut } from './platform/shortcuts';
import { createTray, removeTray, sayStillHere, setTrayTitle } from './platform/tray';
import { forgetTaskbar, showOnTaskbar } from './platform/taskbar';
import { taskbarState } from '@shared/domain/control/taskbar';
import { MAGNIFIER_MAX_CHARS } from '@shared/domain/control/magnifier';
import { DEEP_LINK_SCHEME, taskOfDeepLink } from '@shared/domain/mcp/card-app';
import { magnifierKeys } from '@shared/domain/settings/outside';
import { mayQuit, stopWatchingReleases, watchScheduledReleases } from './jobs/releases';

guardWindows();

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

/** O ícone da janela e da barra de tarefas (o instalador põe o mesmo no programa). */
function windowIcon(): string | undefined {
  const name = process.platform === 'win32' ? 'icon.ico' : 'icon.png';
  const candidates = [join(process.resourcesPath, 'icons', name), join(app.getAppPath(), 'resources', 'icons', name)];
  return candidates.find((candidate) => existsSync(candidate));
}

function createMainWindow(): BrowserWindow {
  const icon = windowIcon();
  const window = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 400,
    minHeight: 560,
    show: false,
    title: 'Maestro',
    ...(icon ? { icon } : {}),
    // Sem a barra de título do Windows: a barra de cima é do próprio app (shell.tsx), com minimizar,
    // maximizar e fechar. A borda, a sombra e o arrastar para os cantos da tela continuam do sistema.
    titleBarStyle: 'hidden',
    autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0B0F17' : '#FAFAFA',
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
    if (leaving) return;
    if (!staysInBackground) {
      // Sem a bandeja, fechar a janela é sair: uma Subida marcada para as próximas horas pergunta antes.
      if (!isTestRun && !isSmokeRun && !mayQuit(window)) event.preventDefault();
      return;
    }
    event.preventDefault();
    firstShowPending = false;
    window.hide();
    if (!saidStillHere) {
      saidStillHere = true;
      sayStillHere(data().getSnapshot().settings.captureShortcut);
    }
  });
  // O aviso do canto também é uma janela; ele vai embora quando a janela do próprio app vai.
  window.on('closed', () => {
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

  // A voz que lê as perguntas: instalada, ela precisa falar; no desenvolvimento, só se os arquivos dela estiverem aqui.
  const present = readingFiles(where) !== null;
  const said = present ? await reading?.say('Oi! O que tem de novo?') : null;
  const readingOk = present ? Boolean(said && said.samples.length > 0) : !app.isPackaged;
  if (!readingOk) console.error('smoke: the reading voice did not speak');

  clearTimeout(timeout);
  console.log(`smoke: ${JSON.stringify({ ...result, ai, localAi: localAi.ok, voice: voice.ok, reading: readingOk })}`);
  console.log(`smoke-local-ai: ${JSON.stringify(localAi)}`);
  console.log(`smoke-voice: ${JSON.stringify(voice)}`);
  console.log(`smoke-reading: ${JSON.stringify({ present, samples: said?.samples.length ?? 0, sampleRate: said?.sampleRate ?? 0 })}`);
  app.exit(result.ok && result.desktop && ai && localAi.ok && voice.ok && readingOk ? 0 : 1);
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
 * um atalho, ou a bandeja. "Novo pedido ou card" volta para onde a pessoa estava
 * quando é fechado.
 */
function summon(window: BrowserWindow, command: AppCommand): void {
  if (window.isDestroyed()) return;
  // "Novo pedido ou card" e a lupa voltam para onde a pessoa estava quando fecham; o resto fica.
  const returns = command === 'capture' || (typeof command === 'object' && command.kind === 'magnifier');
  calledFrom = !returns ? null : !window.isVisible() ? 'hidden' : window.isMinimized() ? 'minimized' : null;
  bringUp(window);
  window.webContents.send(CHANNELS.appCommand, command);
}

/* ------------------------------------------------------- atalhos e avisos */

/** Os atalhos globais como estão registrados agora, e se o sistema os deu ao app. */
const shortcuts = {
  capture: { keys: '', registered: false },
  magnifier: { keys: '', registered: false },
};

/**
 * Uma reunião começa daqui a pouco: com "uma coisa por vez" e uma tarefa em
 * andamento, o Windows pergunta se a pessoa quer guardar onde parou. Clicar
 * abre o modal; nada é guardado sem ela.
 */
function meetingSoon(meeting: Meeting, save: () => void): void {
  const snapshot = data().getSnapshot();
  if (!oneThingOn(snapshot.settings) || focusModeOn(snapshot, new Date()) || !Notification.isSupported()) return;
  const task = currentTask(snapshot);
  if (!task || task.stage !== 'doing') return;
  const minutes = Math.max(1, Math.round((Date.parse(meeting.start) - Date.now()) / 60_000));
  const notice = new Notification({ title: t.foco.meeting.noticeTitle(minutes), body: t.foco.meeting.noticeBody(task.title) });
  notice.on('click', save);
  notice.show();
}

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
    // No modo foco, o canto não puxa assunto: o resumo do fim do foco faz isso.
    if (focusModeOn(snapshot, new Date())) return;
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
/**
 * Mantém os dois atalhos globais de acordo com o que os ajustes dizem. Quando o
 * sistema recusa um (outro programa já o usa), a pessoa fica sabendo.
 */
function keepShortcutsInStep(window: BrowserWindow): void {
  const actions = {
    capture: (): void => summon(window, 'capture'),
    // A lupa: o que está copiado, de qualquer programa, vai para o modal "O que eu sei sobre isso".
    magnifier: (): void =>
      void Promise.resolve(clipboard.readText())
        .catch(() => '')
        .then((text) => summon(window, { kind: 'magnifier', text: text.slice(0, MAGNIFIER_MAX_CHARS) })),
  };
  const sync = (): void => {
    const { settings } = data().getSnapshot();
    const wanted = { capture: settings.captureShortcut, magnifier: magnifierKeys(settings) };
    for (const name of ['capture', 'magnifier'] as const) {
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

/**
 * O ícone na barra de tarefas mostra como está o dia (0.49.0): a cada mudança
 * nos dados e a cada minuto (o dia muda com a hora, sem mudar nos dados).
 */
function keepTaskbarInStep(window: BrowserWindow): void {
  const actions = {
    approve: (): void => {
      if (window.isDestroyed()) return;
      calledFrom = null;
      bringUp(window);
      window.webContents.send(CHANNELS.appCommand, { kind: 'open-approvals' } satisfies AppCommand);
    },
    capture: (): void => summon(window, 'capture'),
    focus: (): void => void (focusModeOn(data().getSnapshot(), new Date()) ? data().endFocusMode() : data().startFocusMode()),
  };
  const draw = (): void => {
    if (window.isDestroyed()) return;
    showOnTaskbar(window, taskbarState(data().getSnapshot(), new Date()), actions);
  };
  draw();
  data().subscribe(draw);
  const timer = setInterval(draw, 60_000);
  window.on('closed', () => clearInterval(timer));
  // O Windows esquece os botões da miniatura quando a janela some e volta.
  window.on('show', () => {
    forgetTaskbar();
    draw();
  });
}

/**
 * A barra de cima do app faz o que a moldura do Windows fazia: minimizar,
 * maximizar (ou voltar) e fechar. Fechar passa pelo mesmo caminho do X: com a
 * bandeja, a janela só se esconde.
 */
function wireWindowControls(window: BrowserWindow): void {
  const fromMainWindow = (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): boolean =>
    !window.isDestroyed() && event.sender.id === window.webContents.id;
  ipcMain.on(CHANNELS.windowMinimize, (event) => {
    if (fromMainWindow(event)) window.minimize();
  });
  ipcMain.on(CHANNELS.windowToggleMaximize, (event) => {
    if (!fromMainWindow(event)) return;
    if (window.isMaximized()) window.unmaximize();
    else window.maximize();
  });
  ipcMain.on(CHANNELS.windowClose, (event) => {
    if (fromMainWindow(event)) window.close();
  });
  ipcMain.handle(CHANNELS.windowIsMaximized, (event) => fromMainWindow(event) && window.isMaximized());
  const tell = (): void => {
    if (!window.isDestroyed()) window.webContents.send(CHANNELS.windowMaximized, window.isMaximized());
  };
  window.on('maximize', tell);
  window.on('unmaximize', tell);
}

let reading: ReadingService | null = null;

/** A voz neural que lê as perguntas: só a janela principal pede, e só texto entra. */
function wireReading(window: BrowserWindow): void {
  reading = createReadingService(readingFiles({ packaged: app.isPackaged, resourcesPath: process.resourcesPath, appPath: app.getAppPath() }));
  const fromMainWindow = (event: Electron.IpcMainInvokeEvent): boolean => !window.isDestroyed() && event.sender.id === window.webContents.id;
  ipcMain.handle(CHANNELS.speechAvailable, (event) => ({
    faber: fromMainWindow(event) && Boolean(reading?.available()),
  }));
  ipcMain.handle(CHANNELS.speechSay, async (event, text: unknown) => {
    if (!fromMainWindow(event) || typeof text !== 'string') return null;
    return reading ? reading.say(text) : null;
  });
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
// Um app sendo testado é guiado por robô: as telas sabem disso (navigator.webdriver) e não abrem o passeio da primeira vez.
if (isTestRun || isSmokeRun) app.commandLine.appendSwitch('enable-automation');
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

/**
 * `maestro://tarefa/<id>`: o botão "Abrir no Maestro" do cartão que o VS Code
 * mostra (MCP Apps). O sistema abre o app com o endereço; o app vai para a
 * tarefa. Nada além de abrir uma tarefa passa por aqui.
 */
if (!isTestRun && !isSmokeRun) {
  if (app.isPackaged) app.setAsDefaultProtocolClient(DEEP_LINK_SCHEME);
  else if (process.argv[1]) app.setAsDefaultProtocolClient(DEEP_LINK_SCHEME, process.execPath, [join(process.cwd(), process.argv[1])]);
}
const taskInArgs = (argv: readonly string[]): string | null => {
  for (const arg of argv) {
    const taskId = arg.startsWith(`${DEEP_LINK_SCHEME}:`) ? taskOfDeepLink(arg) : null;
    if (taskId) return taskId;
  }
  return null;
};
let openTaskFromLink: (taskId: string) => void = () => undefined;
// No macOS o endereço chega por evento, não pelos argumentos.
let linkBeforeReady: string | null = taskInArgs(process.argv);
app.on('open-url', (event, url) => {
  event.preventDefault();
  const taskId = taskOfDeepLink(url);
  if (taskId) {
    linkBeforeReady = taskId;
    openTaskFromLink(taskId);
  }
});

if (!app.requestSingleInstanceLock()) {
  // Sem isto, o terminal só mostra o app fechando, sem dizer por quê.
  console.log('Maestro is already running (another window or the tray holds it): this one closes and brings that one up.');
  app.quit();
} else {
  // Quando uma parte do app cai sem erro de JavaScript (a tela, a GPU, um módulo nativo), o terminal diz qual e por quê.
  app.on('render-process-gone', (_event, _contents, details) => console.error('the screen process is gone:', details.reason, details.exitCode));
  app.on('child-process-gone', (_event, details) =>
    console.error('a child process is gone:', details.type, details.name ?? '', details.reason, details.exitCode),
  );
  app.on('quit', (_event, exitCode) => {
    if (!app.isPackaged) console.log(`Maestro closed (exit code ${exitCode}).`);
  });
  // Abrir o app de novo enquanto ele roda (pelo menu Iniciar, por exemplo) traz a janela dele para a
  // frente. Aberto com "--anotar", ele vai direto para isso: o menu da barra de tarefas
  // usa esses argumentos, e também pode usá-los qualquer outra coisa capaz de iniciar um programa.
  let mainWindow: BrowserWindow | null = null;
  app.on('second-instance', (_event, argv) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const linked = taskInArgs(argv);
    if (linked) openTaskFromLink(linked);
    else if (argv.includes('--anotar')) summon(mainWindow, 'capture');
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
    // O Copilot do VS Code pode consultar o Maestro, só lendo, quando a pessoa liga em Ajustes.
    keepMcpServer();
    if (!isSmokeRun && !isTestRun) {
      const tray = createTray({
        open: () => mainWindow && bringUp(mainWindow),
        capture: () => mainWindow && summon(mainWindow, 'capture'),
        // Sair de verdade, com uma Subida marcada para as próximas horas, pergunta antes: com o app fechado ela não sobe.
        quit: () => {
          if (mayQuit(mainWindow)) app.quit();
        },
        shortcuts: () => {
          const { captureShortcut } = data().getSnapshot().settings;
          return { capture: captureShortcut };
        },
        now: nowForTray,
        suggest: suggestNow,
        focus: {
          on: () => focusModeOn(data().getSnapshot(), new Date()),
          toggle: () => void (focusModeOn(data().getSnapshot(), new Date()) ? data().endFocusMode() : data().startFocusMode()),
        },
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
      // Produção ruim depois de uma Subida: um aviso do sistema, que abre o app.
      watchHealthNotices(() => mainWindow && bringUp(mainWindow));
    }

    const window = createMainWindow();
    mainWindow = window;
    wireData(window);
    wireWindowControls(window);
    wireReading(window);
    openTaskFromLink = (taskId) => {
      if (window.isDestroyed()) return;
      linkBeforeReady = null;
      bringUp(window);
      window.webContents.send(CHANNELS.appCommand, { kind: 'open-task', taskId } satisfies AppCommand);
    };
    if (linkBeforeReady) {
      const taskId = linkBeforeReady;
      window.webContents.once('did-finish-load', () => setTimeout(() => openTaskFromLink(taskId), 300));
    }
    followAutomatic({
      // "Abrir tarefa" no canto: o app aparece naquela tarefa, e fica.
      open: (taskId) => {
        if (window.isDestroyed()) return;
        calledFrom = null;
        bringUp(window);
        window.webContents.send(CHANNELS.appCommand, { kind: 'open-task', taskId } satisfies AppCommand);
      },
      // "Criar card no Azure" no canto: o app aparece com o rascunho do card daquele pedido.
      cardDraft: (inboxId) => {
        if (window.isDestroyed()) return;
        calledFrom = null;
        bringUp(window);
        window.webContents.send(CHANNELS.appCommand, { kind: 'card-draft', inboxId } satisfies AppCommand);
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
      keepTaskbarInStep(window);
      keepLoginItemInStep();
      // Os cards da pessoa, a cada poucos minutos: um teste os pede por conta própria.
      keepCardsFresh();
      // As Subidas agendadas: o computador acordado perto da hora e os avisos.
      watchScheduledReleases(() => {
        if (window.isDestroyed()) return;
        bringUp(window);
        window.webContents.send(CHANNELS.appCommand, { kind: 'open-releases' } satisfies AppCommand);
      });
      // Parado e prazos e o modo foco: o prazo perto, o card de outro time que andou, os avisos segurados e o resumo do fim do foco.
      watchFollowUps({
        open: () => !window.isDestroyed() && bringUp(window),
        openTask: (taskId) => {
          if (window.isDestroyed()) return;
          bringUp(window);
          window.webContents.send(CHANNELS.appCommand, { kind: 'open-task', taskId } satisfies AppCommand);
        },
      });
      // As reuniões da pessoa, a cada dez minutos, depois que o calendário é conectado.
      keepMeetingsFresh();
      // As conversas do Teams, a cada minuto, depois que ele é conectado: o agente do Teams lê o que chegou.
      keepTeamsFresh();
      // O jardineiro do Cérebro, enquanto o computador descansa: no máximo uma vez por hora.
      tendWhenIdle();
      // "Novo pedido ou card", a um clique com o botão direito na barra de tarefas.
      if (app.isPackaged && process.platform === 'win32') {
        const task = (argument: string, title: string): Electron.Task => ({
          program: process.execPath,
          arguments: argument,
          title,
          description: title,
          iconPath: process.execPath,
          iconIndex: 0,
        });
        app.setUserTasks([task('--anotar', t.tray.capture)]);
      }
    } else if (isTestRun && process.env['HARNESS_LOCAL_AI_NOW'] === '1') {
      // Um teste não espera o computador descansar: uma rodada com a IA local, assim que os modelos forem conhecidos.
      void thinkNowForTest();
    }
    if (!isSmokeRun) {
      // Fazer checkout da branch de uma tarefa a torna a tarefa atual; o canto avisa.
      followBranches({ switched: (taskId) => showFocus({ kind: 'switched', taskId }) });
      // Reuniões: enquanto uma acontece, os avisos esperam, e o fim dela lembra a pessoa da tarefa atual.
      followMeetings({
        started: meetingStarted,
        ended: meetingEnded,
        // Com "uma coisa por vez", 10 min antes: guardar onde parou, num aviso do Windows.
        soon: (meeting) => {
          if (window.isDestroyed()) return;
          meetingSoon(meeting, () => {
            if (window.isDestroyed()) return;
            bringUp(window);
            window.webContents.send(CHANNELS.appCommand, { kind: 'save-thread' } satisfies AppCommand);
          });
        },
      });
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
    stopWatchingReleases();
    void stopMcpServer();
    void stopServices();
    reading?.stop();
    releaseShortcuts();
    closeNotice();
    removeTray();
  });
}
