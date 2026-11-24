import { copyFile, mkdir, open, readFile, readdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { AppProblem } from '@shared/domain';
import type { Store } from '@shared/engine/engine';
import { NewerVersionError, emptyState, migrate } from '@shared/engine/persisted';
import type { PersistedState } from '@shared/engine/persisted';

/**
 * Keeps the person's data in one file on this computer.
 *
 *   state.json                      what the app knows now
 *   state.json.bak                  what it knew before the last change
 *   backups/state-2026-11-25.json   how each day started (the latest few)
 *   state.unreadable-….json         a file the app could not read, set aside untouched
 *
 * Two promises are kept here. A file is never left half-written: the new
 * contents go to a temporary file first and take the place of the old one in
 * a single step. And a file the app cannot read is never written over: it is
 * set aside, and the app carries on from the most recent copy that is good.
 */

const FILE = 'state.json';
const BACKUP_DAYS = 14;
/** Another program (an antivirus, a backup) may hold the file for a moment; wait this often, this many times. */
const RETRY_MS = 60;
const RETRIES = 15;

export interface JsonStoreOptions {
  /** The folder the files live in. Created when missing. */
  dir: string;
  now?: () => Date;
}

const two = (value: number): string => String(value).padStart(2, '0');
const dayOf = (date: Date): string => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
const stampOf = (date: Date): string =>
  `${dayOf(date)}_${two(date.getHours())}-${two(date.getMinutes())}-${two(date.getSeconds())}`;

const isMissing = (error: unknown): boolean => (error as NodeJS.ErrnoException | null)?.code === 'ENOENT';
const isBusy = (error: unknown): boolean =>
  ['EPERM', 'EBUSY', 'EACCES'].includes((error as NodeJS.ErrnoException | null)?.code ?? '');

async function patiently<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      if (!isBusy(error) || attempt >= RETRIES) throw error;
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    }
  }
}

/** What a file holds, in today's shape. `null` when there is no such file; throws when it cannot be understood. */
async function read(path: string, options: { allowNewer?: boolean } = {}): Promise<PersistedState | null> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
  return migrate(JSON.parse(text), options);
}

export function createJsonStore({ dir, now = () => new Date() }: JsonStoreOptions): Store {
  const file = join(dir, FILE);
  const previous = `${file}.bak`;
  const backups = join(dir, 'backups');

  /** Good copies, newest first: the one from before the last change, then one per day. */
  async function copies(): Promise<string[]> {
    const days = (await readdir(backups).catch(() => [] as string[]))
      .filter((name) => /^state-\d{4}-\d{2}-\d{2}\.json$/.test(name))
      .sort()
      .reverse();
    return [previous, ...days.map((name) => join(backups, name))];
  }

  async function restore(): Promise<PersistedState | null> {
    for (const copy of await copies()) {
      try {
        const state = await read(copy);
        if (state) return state;
      } catch {
        // This copy is no good either; try an older one.
      }
    }
    return null;
  }

  /** Once a day, how the day started is kept; older days than the latest few are let go. */
  async function keepToday(): Promise<void> {
    await mkdir(backups, { recursive: true });
    const today = join(backups, `state-${dayOf(now())}.json`);
    const kept = await readdir(backups);
    if (!kept.includes(`state-${dayOf(now())}.json`)) await copyFile(file, today);
    const days = [...kept, `state-${dayOf(now())}.json`].filter((name) => /^state-\d{4}-\d{2}-\d{2}\.json$/.test(name));
    const old = [...new Set(days)].sort().reverse().slice(BACKUP_DAYS);
    await Promise.all(old.map((name) => rm(join(backups, name), { force: true })));
  }

  return {
    async load() {
      await mkdir(dir, { recursive: true });
      const problems: AppProblem[] = [];

      let state: PersistedState | null;
      try {
        state = await read(file);
      } catch (error) {
        // A newer app's file is opened only to be read: it is not this version's to change, or to set aside.
        if (error instanceof NewerVersionError) {
          const newer = await read(file, { allowNewer: true }).catch(() => null);
          return { state: newer ?? emptyState(), problems: [{ kind: 'data-newer' }], readOnly: true };
        }
        // Not readable: out of the way it goes, exactly as it is, and never written over.
        await patiently(() => rename(file, join(dir, `state.unreadable-${stampOf(now())}.json`))).catch(() => undefined);
        state = await restore();
        problems.push({ kind: state ? 'data-restored' : 'data-unreadable' });
        return { state: state ?? emptyState(), problems };
      }

      if (state) {
        await keepToday().catch(() => undefined);
        return { state, problems };
      }

      // No file at all. A first start has no copies either; anything else means the file went missing.
      const copy = await restore();
      if (copy) problems.push({ kind: 'data-restored' });
      return { state: copy ?? emptyState(), problems };
    },

    async save(state) {
      await mkdir(dir, { recursive: true });
      const temporary = `${file}.tmp`;
      const handle = await open(temporary, 'w');
      try {
        // Keys only a newer version knows go back to the top of the file, where it left them.
        const { extra, ...known } = state;
        await handle.writeFile(`${JSON.stringify({ ...extra, ...known }, null, 2)}\n`, 'utf8');
        // On the disk for real before it takes the old file's place.
        await handle.sync();
      } finally {
        await handle.close();
      }
      await patiently(() => copyFile(file, previous)).catch((error: unknown) => {
        if (!isMissing(error)) throw error;
      });
      await patiently(() => rename(temporary, file));
    },
  };
}
