import { join } from 'node:path';
import { app } from 'electron';

/**
 * Where the app keeps its things on this computer.
 *
 * On Windows everything goes under the "Local" application-data folder, not
 * the roaming one: what is kept includes prints of conversations, and a
 * roaming profile would copy those to the company's servers.
 *
 * `HARNESS_DATA_DIR` moves it all somewhere else; the tests use it so they
 * never touch a person's real data.
 */

function base(): string {
  const override = process.env['HARNESS_DATA_DIR'];
  if (override) return override;
  const local = process.env['LOCALAPPDATA'];
  return process.platform === 'win32' && local ? join(local, 'Harness') : app.getPath('userData');
}

/** Call before the app is ready: the browser part of the app keeps its files here too. */
export function configureDataLocation(): void {
  if (process.env['HARNESS_DATA_DIR'] || process.platform === 'win32') {
    app.setPath('userData', join(base(), 'perfil'));
  }
}

export const dataDir = (): string => join(base(), 'dados');

/**
 * Where the AI engine is kept once downloaded. Not in "dados": it is a
 * program, about 370 MB, and nothing in it is the person's.
 */
export const motorDir = (): string => join(base(), 'motor', 'copilot');

/**
 * Where the local AI's model files are kept, once checked. Not in "dados"
 * either: they are big (up to 3.4 GB), never the person's, and stay out of the
 * backups.
 */
export const localAiDir = (): string => join(base(), 'ia-local');

/** One folder per capture, kept so a problem can be looked into afterwards. */
export const diagnosticsDir = (): string => join(dataDir(), 'diagnostico');
