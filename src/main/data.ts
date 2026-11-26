import { join } from 'node:path';
import { ipcMain, shell } from 'electron';
import type { BrowserWindow } from 'electron';
import { CHANNELS, DATA_METHODS } from '@shared/desktop';
import type { DataMethod, DataReply, Pictured } from '@shared/desktop';
import type { AppProblem } from '@shared/domain';
import { createEngine } from '@shared/engine/engine';
import type { Engine } from '@shared/engine/engine';
import { createMemoryStore } from '@shared/engine/memory';
import type { Services } from '@shared/engine/services';
import { createBrainFolder } from './brain-store';
import { saveConnectionDiagnostics } from './connect/diagnostics';
import { openSecrets } from './connect/secrets';
import type { Secrets } from './connect/secrets';
import { dataDir } from './paths';
import { createJsonStore } from './store/jsonStore';

/**
 * The person's data, on this side of the bridge: the engine that keeps it in
 * a file, and the two questions a window may ask about it ("what is there?"
 * and "do this"). Every answer carries the picture as it was right after, so
 * a window never shows something older than what it was just told.
 */

let engine: Engine | null = null;

/** The second brain's folder, beside the data file. */
const brainDir = (): string => join(dataDir(), 'cerebro');
let secrets: Secrets | null = null;
let revision = 0;

export interface OpenDataOptions {
  /** Azure, the repositories and the AI, made once the secrets they may need are open. */
  services?: (secrets: Secrets | null) => Services;
}

/** Opens the data file and the secrets. Call once, before any window exists. */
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
    // The second brain is a folder of its own, beside the data file: one Markdown file per note, and a journal.
    const brain = createBrainFolder({ dir: brainDir(), backups: join(dataDir(), 'backups') });
    engine = await createEngine({ store: createJsonStore({ dir: dataDir() }), brain, onSaveFailed, services, secretsKept });
  } catch (error) {
    // The folder cannot even be opened. The app still works, and says that nothing will be kept.
    console.error('could not open the data', error);
    engine = await createEngine({ store: createMemoryStore(), services, secretsKept });
    engine.setProblem({ kind: 'data-not-kept' }, true);
  }
  return engine;
}

/** The engine, for the parts of the app that change the data themselves (a capture, for one). */
export function data(): Engine {
  if (!engine) throw new Error('The data was asked for before it was opened.');
  return engine;
}

const picture = (): Pictured => ({ revision, snapshot: data().getSnapshot() });

/**
 * `extras` are requests the app answers itself instead of the engine: things
 * that touch the computer, like picking from the screen.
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
      // Started, not waited for: a pick ends when the person clicks, which may be a while.
      extra();
      return { result: undefined, ...picture() };
    }
    const run = data()[method] as ((...given: unknown[]) => Promise<unknown>) | undefined;
    if (!run) throw new Error(`Unknown request "${String(method)}".`);
    const result = await run(...args);
    return { result, ...picture() };
  });

  // A secret comes in and is kept; only whether it is kept goes back.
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
    // Under test the folder is not opened on the screen: the test looks at the files itself.
    if (process.env['HARNESS_TEST'] !== '1') await shell.openPath(brainDir());
  });

  ipcMain.handle(CHANNELS.diagnosticsSave, async (event): Promise<void> => {
    if (!fromMainWindow(event)) throw new Error('Not allowed from this window.');
    await saveConnectionDiagnostics(data().getSnapshot());
  });

  // Whatever changes the data, a window that is open hears about it.
  data().subscribe(() => {
    revision += 1;
    if (!window.isDestroyed()) window.webContents.send(CHANNELS.dataChanged, picture());
  });
}

/** Shows a problem with the app to the person. Safe at any time: before the data is open there is nobody to tell yet. */
export const sayProblem = (problem: AppProblem): void => engine?.setProblem(problem, true);

/** Resolves when everything changed so far is on the disk. */
export const dataKept = (): Promise<void> => engine?.flush() ?? Promise.resolve();
