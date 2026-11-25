import { net, powerMonitor } from 'electron';
import { data } from './data';

/**
 * Keeps the person's cards fresh: they are read from Azure every few
 * minutes while the computer is in use, right after it wakes up or is
 * unlocked, and less often after a reading failed (the connection shows
 * why). Reading only: nothing here writes to Azure.
 */

const EVERY_MS = 5 * 60_000;
/** The first reading, a moment after the app opens: the window comes first. */
const FIRST_AFTER_MS = 15_000;
/** After failures, the wait doubles up to this. */
const AT_MOST_MS = 30 * 60_000;

export function keepCardsFresh(): () => void {
  let timer: NodeJS.Timeout | null = null;
  let failures = 0;
  let asleep = false;

  const schedule = (ms: number): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void read(), ms);
  };

  async function read(): Promise<void> {
    timer = null;
    // Asleep or locked: nobody is looking, and the network may not be there. Waking up reads again.
    if (asleep) return;
    if (!net.isOnline()) return schedule(EVERY_MS);
    try {
      await data().refreshCards();
      failures = 0;
    } catch {
      failures += 1;
    }
    schedule(Math.min(EVERY_MS * 2 ** failures, AT_MOST_MS));
  }

  const sleep = (): void => {
    asleep = true;
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const wake = (): void => {
    asleep = false;
    schedule(5_000);
  };
  powerMonitor.on('suspend', sleep);
  powerMonitor.on('lock-screen', sleep);
  powerMonitor.on('resume', wake);
  powerMonitor.on('unlock-screen', wake);
  schedule(FIRST_AFTER_MS);

  return () => {
    if (timer) clearTimeout(timer);
    powerMonitor.off('suspend', sleep);
    powerMonitor.off('lock-screen', sleep);
    powerMonitor.off('resume', wake);
    powerMonitor.off('unlock-screen', wake);
  };
}
