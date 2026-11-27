import { readFileSync } from 'node:fs';
import { appendFile, mkdir } from 'node:fs/promises';
import { cpus } from 'node:os';
import { join } from 'node:path';
import { BrowserWindow, app, dialog, session, shell } from 'electron';
import type { OpenDialogOptions } from 'electron';
import type { LocalAiPurpose } from '@shared/domain';
import type { Services } from '@shared/engine/services';
import { variableValue } from '@shared/rules/variables';
import { createFakeServices } from '@shared/sample/fake-services';
import { t } from '@shared/textos';
import { data } from '../data';
import { createLocalAiService } from '../local-ai/service';
import { modelHere } from '../local-ai/models';
import type { ModelCatalog } from '../local-ai/models';
import { forkLocalAi } from '../local-ai/utility';
import { dataDir, localAiDir, motorDir } from '../paths';
import { createAzCli, findAz, runAz } from './az';
import type { Runner } from './az';
import { createAzureService } from './azure';
import { createCopilotService } from './copilot';
import type { CopilotService } from './copilot';
import { createHttp } from './http';
import { createM365Service } from './m365';
import { maskUrl, note } from './journal';
import { downloadMotor, motorHere } from './motor';
import { createReposService } from './repos';
import { voiceAddonPath, voiceResource } from '../voice/addon';
import { createVoiceService, voiceThreads } from '../voice/service';
import { forkVoice } from '../voice/utility';
import type { Secrets } from './secrets';

/**
 * The real Azure DevOps, repositories and AI, as the engine asks for them.
 *
 * Requests go through a session of their own, which follows the proxy and
 * the certificates Windows knows. When the person keeps a proxy in
 * Ajustes › Administração (HTTPS_PROXY), that one is used instead, with its
 * user and password answered here, never written down.
 */

/** The proxy kept in Ajustes › Administração, split into what Chromium takes and the sign-in it may need. */
function proxyOf(value: string | undefined): { rules: string; username?: string; password?: string } | null {
  if (!value) return null;
  try {
    const url = new URL(value.includes('://') ? value : `http://${value}`);
    return {
      rules: `${url.protocol}//${url.host}`,
      ...(url.username ? { username: decodeURIComponent(url.username), password: decodeURIComponent(url.password) } : {}),
    };
  } catch {
    return null;
  }
}

/** Started services that must stop when the app closes. */
let copilot: CopilotService | null = null;

/**
 * Under test, with HARNESS_FAKE_AI=1, a pretend AI answers instead of
 * GitHub's, so the flows that need one can be followed without an account.
 */
const isTest = process.env['HARNESS_TEST'] === '1';
const pretendAi = isTest && process.env['HARNESS_FAKE_AI'] === '1';
/** And with HARNESS_FAKE_LOCAL_AI=1, a pretend local AI with both models, instead of the real one. */
const pretendLocalAi = isTest && process.env['HARNESS_FAKE_LOCAL_AI'] === '1';
/**
 * And with HARNESS_FAKE_VOICE_ENGINE=1, the voice's real process with a
 * stand-in engine, which answers HARNESS_FAKE_VOICE_TEXT and how much sound it got.
 */
const pretendVoiceEngine = isTest && process.env['HARNESS_FAKE_VOICE_ENGINE'] === '1';

/** Each part of the local AI's file, as Administração names it. */
const LOCAL_AI_VARIABLE: Readonly<Record<LocalAiPurpose, string>> = { search: 'IA_LOCAL_BUSCA', gardener: 'IA_LOCAL_MODELO', voice: 'IA_LOCAL_VOZ' };

/** Where the app's own files are: installed, or in the repository while developing. */
const appFiles = () => ({ packaged: app.isPackaged, resourcesPath: process.resourcesPath, appPath: app.getAppPath() });
/** The tests point Microsoft's sign-in and Graph at stand-ins on this computer. */
const m365Authority = (isTest && process.env['HARNESS_M365_AUTHORITY']) || undefined;
const graphUrl = (isTest && process.env['HARNESS_GRAPH_URL']) || undefined;

/** Stops the AI engine; call when the app is closing. */
export const stopServices = (): Promise<void> => copilot?.dispose() ?? Promise.resolve();

/** A value from Ajustes › Administração, as it is now. */
const variable = (name: string): string | undefined => {
  try {
    return variableValue(data().getSnapshot().variables, name);
  } catch {
    return undefined;
  }
};

/**
 * The local AI's files, chosen by the person in the system's window. Under
 * test, HARNESS_PICK_FILES (a JSON list of paths) stands in for the window,
 * and HARNESS_LOCAL_AI_CATALOG for the catalog (the tests' tiny model).
 */
async function pickModelFiles(): Promise<string[]> {
  const given = isTest ? process.env['HARNESS_PICK_FILES'] : undefined;
  if (given !== undefined) return JSON.parse(given) as string[];
  const options: OpenDialogOptions = {
    title: t.settings.localAiPickTitle,
    buttonLabel: t.settings.localAiPickButton,
    properties: ['openFile', 'multiSelections'],
  };
  const window = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
  const result = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
  return result.canceled ? [] : result.filePaths;
}

function testCatalog(): ModelCatalog | undefined {
  const path = isTest ? process.env['HARNESS_LOCAL_AI_CATALOG'] : undefined;
  return path ? (JSON.parse(readFileSync(path, 'utf8')) as ModelCatalog) : undefined;
}

/** Under test no browser opens: the address is written down for the test to read. */
async function openInBrowser(url: string): Promise<void> {
  if (process.env['HARNESS_TEST'] === '1') {
    await mkdir(dataDir(), { recursive: true });
    await appendFile(join(dataDir(), 'enderecos-abertos.log'), `${url}\n`);
    return;
  }
  await shell.openExternal(url);
}

export function createServices(secrets: Secrets | null): Services {
  const connect = session.fromPartition('conexoes');
  let proxyApplied: string | undefined;

  /** Puts the kept proxy in place before a request, when it changed. */
  async function followProxy(): Promise<void> {
    const kept = secrets?.get('HTTPS_PROXY');
    if (kept === proxyApplied) return;
    proxyApplied = kept;
    const proxy = proxyOf(kept);
    await connect.setProxy(proxy ? { proxyRules: proxy.rules } : { mode: 'system' });
  }

  // A proxy that asks who is there gets the user and password kept with it.
  app.on('login', (event, _webContents, details, authInfo, callback) => {
    const proxy = proxyOf(secrets?.get('HTTPS_PROXY'));
    if (!authInfo.isProxy || !proxy?.username) return;
    event.preventDefault();
    callback(proxy.username, proxy.password ?? '');
    void details;
  });

  const fetchHere = async (url: string, init?: RequestInit): Promise<Response> => {
    await followProxy();
    return connect.fetch(url, init);
  };
  const http = createHttp({
    fetch: fetchHere,
    onResponse: ({ url, status, error, ms }) => note('azure devops', { url: maskUrl(url), ...(status ? { status } : {}), ...(error ? { error } : {}), ms }),
  });

  /** The Azure CLI, with what it did written down: the command, how it ended and its last words. Never what it printed. */
  const runNoted: Runner = async (command, args, runOptions) => {
    const started = Date.now();
    try {
      const ran = await runAz(command, args, runOptions);
      const said = ran.stderr.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(-3).join(' ').slice(0, 400);
      note('azure cli', { command: args.slice(0, 2).join(' '), how: command.kind, code: ran.code, said, ms: Date.now() - started });
      return ran;
    } catch (error) {
      note('azure cli', { command: args.slice(0, 2).join(' '), how: command.kind, error: String((error as Error)?.message ?? error), ms: Date.now() - started });
      throw error;
    }
  };

  copilot = createCopilotService({
    async motor(step, signal) {
      const here = await motorHere({ cacheDir: motorDir(), variable: variable('COPILOT_MOTOR') });
      if (here) return here;
      step({ kind: 'downloading', percent: 0 });
      return downloadMotor({ cacheDir: motorDir(), fetch: fetchHere, signal, onProgress: (percent) => step({ kind: 'downloading', percent }) });
    },
    home: join(dataDir(), 'copilot'),
    token: () => secrets?.get('COPILOT_GITHUB_TOKEN'),
    githubHost: () => variable('GITHUB_HOST'),
    model: () => variable('COPILOT_MODELO'),
    openUrl: (url) => void openInBrowser(url).catch(() => undefined),
    // The engine asks the app which proxy to use: the one kept in Administração, or the one Windows uses.
    async resolveProxy(url) {
      const kept = proxyOf(secrets?.get('HTTPS_PROXY'));
      if (kept) return `PROXY ${kept.rules.replace(/^[a-z]+:\/\//, '')}`;
      await followProxy();
      return (await connect.resolveProxy(url)) || undefined;
    },
    proxyLogin() {
      const kept = proxyOf(secrets?.get('HTTPS_PROXY'));
      return kept?.username ? { username: kept.username, password: kept.password ?? '' } : undefined;
    },
    note,
  });

  return {
    azure: createAzureService({
      http,
      az: () => {
        const command = findAz();
        return command ? createAzCli({ command, run: runNoted }) : null;
      },
      pat: () => secrets?.get('AZURE_DEVOPS_PAT'),
    }),
    repos: createReposService(),
    calendar: createM365Service({
      fetch: fetchHere,
      authority: m365Authority,
      graph: graphUrl,
      clientId: () => variable('M365_CLIENT_ID'),
      tenant: () => variable('AZURE_TENANT_ID'),
      openUrl: (url) => void openInBrowser(url).catch(() => undefined),
      kept: {
        get: () => secrets?.get('M365_REFRESH_TOKEN'),
        async set(value) {
          if (!secrets) throw new Error('Secrets cannot be kept on this computer.');
          await secrets.keep('M365_REFRESH_TOKEN', value);
        },
      },
      note: ({ url, ...rest }) => note('microsoft 365', { url: maskUrl(String(url)), ...rest }),
    }),
    // The local AI: its files in a folder of their own, its models in a process of their own.
    localAi: pretendLocalAi
      ? createFakeServices({ delayMs: 50, projects: () => [], localAi: { search: true, gardener: true } }).localAi
      : createLocalAiService({
          dir: localAiDir,
          variable: (purpose) => variable(LOCAL_AI_VARIABLE[purpose]),
          pickFiles: pickModelFiles,
          fork: () => forkLocalAi(),
          // Made from the notes, next to them; never in the backups, and made again when missing.
          vectorsFile: () => join(dataDir(), 'cerebro', '.indice', 'vetores.json'),
          catalog: testCatalog(),
        }),
    // The voice: the speech model is one of the local AI's files; it runs in a process of its own.
    voice: createVoiceService({
      async model() {
        const here = await modelHere('voice', { dir: localAiDir(), variable: variable(LOCAL_AI_VARIABLE.voice), catalog: testCatalog() });
        if (!here || here.from === 'bad-variable') return null;
        return { path: here.path, bytes: here.from === 'chosen' ? here.pin.bytes : here.bytes };
      },
      fork: () =>
        forkVoice({
          addon: voiceAddonPath(appFiles()),
          ...(pretendVoiceEngine ? { fakeText: process.env['HARNESS_FAKE_VOICE_TEXT'] ?? 'Parei na validação do valor.' } : {}),
        }),
      testClip: () => voiceResource('teste.wav', appFiles()),
      threads: voiceThreads(cpus().length),
    }),
    // HARNESS_FAKE_AI_MS: how long each pretend step takes, for a test that needs time in between.
    ai: pretendAi ? createFakeServices({ delayMs: Number(process.env['HARNESS_FAKE_AI_MS']) || 300, projects: () => [] }).ai : copilot,
  };
}
