import { appendFile, mkdir, rename, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { UNEXPECTED_ERROR_MARK } from '@shared/desktop';
import { redact } from './connect/secrets';
import { diagnosticsDir } from './paths';

/**
 * An error nobody caught must not stop the app.
 *
 * Left alone, the system answers such an error with a box of technical text,
 * and while that box is open the app does nothing at all: no shortcut, no
 * window, no leaving. Here the error is written down instead (on the terminal
 * and in a file in the diagnostics folder), the person is told in plain words,
 * and the app carries on.
 *
 * A promise that failed with nobody waiting for it never stopped the app; it
 * was only mentioned on the terminal. It is written down in the same file, so
 * it can be looked into, and the person is left alone.
 */

const FILE = 'erros.log';
const FILE_BEFORE = 'erros-anteriores.log';
/** The file starts over when it gets this big; the one before it is kept, once. */
const MAX_BYTES = 256 * 1024;

/** What was thrown, as text: with the trace when there is one, and never with a token in it. */
const describe = (thrown: unknown): string =>
  redact(thrown instanceof Error ? (thrown.stack ?? `${thrown.name}: ${thrown.message}`) : String(thrown));

async function write(entry: string): Promise<void> {
  const dir = diagnosticsDir();
  await mkdir(dir, { recursive: true });
  const file = join(dir, FILE);
  const size = await stat(file).then(
    (found) => found.size,
    () => 0,
  );
  if (size > MAX_BYTES) await rename(file, join(dir, FILE_BEFORE)).catch(() => undefined);
  await appendFile(file, entry, 'utf8');
}

export interface ErrorPolicy {
  /** Tells the person, in the app's own way, that something went wrong. */
  tell: () => void;
  /** Called once an error that would have stopped the app is written down, when the app should not carry on (a self-check run, for one). */
  giveUp?: () => void;
}

/** Call once, as early as the folders are known. */
export function keepGoingAfterErrors({ tell, giveUp }: ErrorPolicy): void {
  // One after the other, so two errors in a row do not write over each other.
  let writing: Promise<void> = Promise.resolve();

  const record = (what: string, thrown: unknown, wouldHaveStoppedTheApp: boolean): void => {
    // Nothing in here may throw: that would be an error about an error, without end.
    try {
      const text = describe(thrown);
      console.error(`${UNEXPECTED_ERROR_MARK} (${what})\n${text}`);
      writing = writing.then(() => write(`${new Date().toISOString()} ${what}\n${text}\n\n`)).catch(() => undefined);
      if (!wouldHaveStoppedTheApp) return;
      if (giveUp) void writing.then(giveUp);
      tell();
    } catch {
      // Said on the terminal if it got that far; there is nothing more to do about it here.
    }
  };

  process.on('uncaughtException', (error) => record('uncaught exception', error, true));
  process.on('unhandledRejection', (reason) => record('unhandled rejection', reason, false));
}
