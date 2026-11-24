import { open, rename } from 'node:fs/promises';

/** Small promises about files that more than one part of the app keeps. */

export const isMissing = (error: unknown): boolean => (error as NodeJS.ErrnoException | null)?.code === 'ENOENT';

const isBusy = (error: unknown): boolean =>
  ['EPERM', 'EBUSY', 'EACCES'].includes((error as NodeJS.ErrnoException | null)?.code ?? '');

/** Another program (an antivirus, a backup) may hold a file for a moment; wait this often, this many times. */
const RETRY_MS = 60;
const RETRIES = 15;

/** Does `work`, trying again for a moment while another program holds the file. */
export async function patiently<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      if (!isBusy(error) || attempt >= RETRIES) throw error;
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    }
  }
}

/** Writes `text` to a file that is on the disk for real when this resolves. */
export async function writeToDisk(path: string, text: string, mode?: number): Promise<void> {
  const handle = await open(path, 'w', mode);
  try {
    await handle.writeFile(text, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** Replaces a file in a single step: it is never seen half-written. */
export async function replaceFile(path: string, text: string, mode?: number): Promise<void> {
  const temporary = `${path}.tmp`;
  await writeToDisk(temporary, text, mode);
  await patiently(() => rename(temporary, path));
}
