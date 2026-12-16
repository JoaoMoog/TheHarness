import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { app, ipcMain, shell } from 'electron';
import type { BrowserWindow } from 'electron';
import { CHANNELS, DATA_METHODS } from '@shared/contracts/desktop';
import type { DataMethod, DataReply, Pictured } from '@shared/contracts/desktop';
import type { AppProblem } from '@shared/domain/model';
import { SAVE_EVERY_MS, createEngine } from '@shared/application/engine';
import type { Engine } from '@shared/application/engine';
import { createMemoryStore } from '@shared/application/memory-store';
import type { Services } from '@shared/application/ports';
import { createBrainFolder } from '../persistence/brain-store';
import { saveConnectionDiagnostics } from '../adapters/diagnostics';
import { openSecrets } from '../adapters/secrets';
import type { Secrets } from '../adapters/secrets';
import { dataDir } from '../platform/paths';
import { createJsonStore } from '../persistence/jsonStore';
import type { SaveMeasure } from '../persistence/jsonStore';
import { createMcpServer, vsCodeConfig } from '../adapters/mcp/server';
import type { McpServer } from '../adapters/mcp/server';
import { note } from '../adapters/journal';

/**
 * Os dados da pessoa, deste lado da ponte: o motor que os guarda num arquivo,
 * e as duas perguntas que uma janela pode fazer sobre eles ("o que tem aí?" e
 * "faça isto"). Cada resposta leva o retrato de como ficou logo depois, para
 * que uma janela nunca mostre algo mais antigo do que acabou de ouvir.
 */

let engine: Engine | null = null;

/**
 * Quanto pesa guardar os dados, medido no computador da pessoa: a cada minuto
 * no máximo, uma linha no diário do app com o tamanho do state.json, quanto a
 * gravação levou e quantas foram puladas (o texto era o mesmo).
 */
const saves = { count: 0, skipped: 0, slowestMs: 0, bytes: 0, since: Date.now() };
function measureSaves(measure: SaveMeasure): void {
  saves.count += 1;
  if (measure.skipped) saves.skipped += 1;
  saves.slowestMs = Math.max(saves.slowestMs, measure.ms);
  saves.bytes = measure.bytes;
  if (Date.now() - saves.since < 60_000) return;
  note('state saves', { bytes: saves.bytes, saves: saves.count, skipped: saves.skipped, slowestMs: Math.round(saves.slowestMs) });
  Object.assign(saves, { count: 0, skipped: 0, slowestMs: 0, since: Date.now() });
}

/** A pasta do Cérebro, ao lado do arquivo de dados. */
const brainDir = (): string => join(dataDir(), 'cerebro');
let secrets: Secrets | null = null;
let revision = 0;

export interface OpenDataOptions {
  /** O Azure, os repositórios e a IA, criados depois que os segredos de que podem precisar estão abertos. */
  services?: (secrets: Secrets | null) => Services;
}

/** Abre o arquivo de dados e os segredos. Chame uma vez, antes de existir qualquer janela. */
export async function openData(options: OpenDataOptions = {}): Promise<Engine> {
  const onSaveFailed = (error: unknown): void => {
    console.error('could not keep the data', error);
    engine?.setProblem({ kind: 'data-not-kept' }, true);
  };
  secrets = await openSecrets({ dir: dataDir() }).catch((error: unknown) => {
    console.error('could not open the secrets', (error as Error).message);
    return null;
  });
  const services = options.services?.(secrets);
  const secretsKept = secrets?.names() ?? [];
  try {
    // O Cérebro é uma pasta só dele, ao lado do arquivo de dados: um arquivo Markdown por nota, e um diário.
    const brain = createBrainFolder({ dir: brainDir(), backups: join(dataDir(), 'backups') });
    engine = await createEngine({ store: createJsonStore({ dir: dataDir(), onSaved: measureSaves }), brain, onSaveFailed, services, secretsKept, appVersion: app.getVersion(), saveEveryMs: SAVE_EVERY_MS, prepareVoice: process.env['HARNESS_TEST'] !== '1' });
  } catch (error) {
    // Nem dá para abrir a pasta. O app ainda funciona, e avisa que nada será guardado.
    console.error('could not open the data', error);
    engine = await createEngine({ store: createMemoryStore(), services, secretsKept, appVersion: app.getVersion() });
    engine.setProblem({ kind: 'data-not-kept' }, true);
  }
  return engine;
}

/** O motor, para as partes do app que mudam os dados elas mesmas (uma captura, por exemplo). */
export function data(): Engine {
  if (!engine) throw new Error('The data was asked for before it was opened.');
  return engine;
}

const picture = (): Pictured => ({ revision, snapshot: data().getSnapshot() });

/**
 * `extras` são pedidos que o próprio app responde em vez do motor: coisas que
 * mexem no computador, como pegar algo da tela.
 */
export function wireData(window: BrowserWindow, extras: Partial<Record<DataMethod, () => void>> = {}): void {
  const fromMainWindow = (event: Electron.IpcMainInvokeEvent): boolean =>
    !window.isDestroyed() && event.sender.id === window.webContents.id;

  ipcMain.handle(CHANNELS.dataLoad, (event): Pictured | null => (fromMainWindow(event) ? picture() : null));

  ipcMain.handle(CHANNELS.dataCall, async (event, method: DataMethod, args: unknown[]): Promise<DataReply> => {
    if (!fromMainWindow(event)) throw new Error('Not allowed from this window.');
    if (!DATA_METHODS.includes(method) || !Array.isArray(args)) throw new Error(`Unknown request "${String(method)}".`);
    const extra = extras[method];
    if (extra) {
      // Iniciado, sem esperar: uma captura acaba quando a pessoa clica, o que pode demorar.
      extra();
      return { result: undefined, ...picture() };
    }
    const run = data()[method] as ((...given: unknown[]) => Promise<unknown>) | undefined;
    if (!run) throw new Error(`Unknown request "${String(method)}".`);
    const result = await run(...args);
    return { result, ...picture() };
  });

  // Um segredo chega e é guardado; só volta a informação de se ele está guardado.
  ipcMain.handle(CHANNELS.secretSet, async (event, name: unknown, value: unknown): Promise<Pictured> => {
    if (!fromMainWindow(event)) throw new Error('Not allowed from this window.');
    if (typeof name !== 'string' || (value !== null && typeof value !== 'string')) throw new Error('Not a secret.');
    if (!secrets) throw new Error('Secrets cannot be kept on this computer.');
    await secrets.set(name, value);
    data().setSecretPresence(name, secrets.names().includes(name));
    return picture();
  });

  ipcMain.handle(CHANNELS.brainFolderOpen, async (event): Promise<void> => {
    if (!fromMainWindow(event)) throw new Error('Not allowed from this window.');
    // Em teste, a pasta não é aberta na tela: o próprio teste olha os arquivos.
    if (process.env['HARNESS_TEST'] !== '1') await shell.openPath(brainDir());
  });

  // A configuração para o VS Code: o endereço e o token, só para esta janela, e só com o servidor ligado.
  ipcMain.handle(CHANNELS.mcpConfig, async (event): Promise<{ url: string; config: string } | null> => {
    if (!fromMainWindow(event)) throw new Error('Not allowed from this window.');
    const url = mcp?.url();
    return url ? { url, config: vsCodeConfig(url, await mcpToken()) } : null;
  });

  ipcMain.handle(CHANNELS.diagnosticsSave, async (event): Promise<void> => {
    if (!fromMainWindow(event)) throw new Error('Not allowed from this window.');
    await saveConnectionDiagnostics(data().getSnapshot());
  });

  // Seja o que for que mude os dados, uma janela aberta fica sabendo.
  data().subscribe(() => {
    revision += 1;
    if (!window.isDestroyed()) window.webContents.send(CHANNELS.dataChanged, picture());
  });
}

/* ------------------------------------------------ o Maestro para o VS Code */

/** O nome do segredo que guarda o token do servidor MCP. */
const MCP_TOKEN = 'MAESTRO_MCP_TOKEN';
let mcp: McpServer | null = null;
/** Sem o cofre (um computador sem como guardar segredos), o token vale só enquanto o app está aberto. */
let tokenHere: string | null = null;

/** O token do servidor MCP: o guardado no cofre, ou um novo, gerado uma vez e guardado. */
async function mcpToken(): Promise<string> {
  const kept = secrets?.get(MCP_TOKEN) ?? tokenHere;
  if (kept) return kept;
  const fresh = randomBytes(24).toString('base64url');
  tokenHere = fresh;
  await secrets?.set(MCP_TOKEN, fresh).catch(() => undefined);
  return fresh;
}

/**
 * Liga e desliga o servidor MCP só de leitura conforme o ajuste "O Copilot do
 * VS Code pode consultar o Maestro". Chame uma vez, depois de abrir os dados.
 */
export function keepMcpServer(): void {
  let on = false;
  let working: Promise<void> = Promise.resolve();
  const sync = (): void => {
    const wanted = data().getSnapshot().settings.mcpServer === true;
    if (wanted === on) return;
    on = wanted;
    working = working.then(async () => {
      if (!wanted) {
        await mcp?.stop();
        mcp = null;
        return;
      }
      const token = await mcpToken();
      mcp = createMcpServer({
        snapshot: () => data().getSnapshot(),
        token: () => secrets?.get(MCP_TOKEN) ?? tokenHere ?? token,
        version: app.getVersion(),
        note,
        onToolCall: (ok) => data().proofHooks().used('mcp-server', ok ? { ok: true } : { ok: false, problem: 'unknown tool' }),
      });
      await mcp.start().catch((error: unknown) => {
        note('mcp server did not start', { error: String((error as Error)?.message ?? error) });
        mcp = null;
      });
    });
  };
  sync();
  data().subscribe(sync);
}

/**
 * "Pôr à prova": pergunta ao servidor MCP o que o VS Code perguntaria
 * (initialize e tools/list), pela rede deste computador e com o token. Não
 * chama ferramenta nenhuma.
 */
export async function mcpProbe(): Promise<{ on: false } | { on: true; tools: number; address: string }> {
  const url = mcp?.url();
  if (!url) return { on: false };
  const token = await mcpToken();
  const ask = async (method: string, id: number): Promise<Record<string, unknown>> => {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${token}`, 'mcp-protocol-version': '2025-11-25' },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params: method === 'initialize' ? { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'maestro-conferencia', version: '1' } } : {} }),
      signal: AbortSignal.timeout(5000),
    });
    const body = (await response.json().catch(() => ({}))) as { result?: Record<string, unknown>; error?: { message?: string } };
    if (!response.ok || body.error || !body.result) throw new Error(`${response.status} ${body.error?.message ?? ''}`.trim());
    return body.result;
  };
  await ask('initialize', 1);
  const listed = await ask('tools/list', 2);
  const tools = Array.isArray(listed['tools']) ? listed['tools'].length : 0;
  return { on: true, tools, address: new URL(url).host };
}

/** Para o servidor MCP: o app está fechando. */
export const stopMcpServer = (): Promise<void> => mcp?.stop() ?? Promise.resolve();

/** Mostra à pessoa um problema do app. Seguro a qualquer hora: antes de os dados abrirem, ainda não há a quem contar. */
export const sayProblem = (problem: AppProblem): void => engine?.setProblem(problem, true);

/** Resolve quando tudo o que mudou até agora está no disco. */
export const dataKept = (): Promise<void> => engine?.flush() ?? Promise.resolve();
