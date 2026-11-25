import { net, powerMonitor } from 'electron';
import { data } from './data';

/**
 * Keeps the person's meetings fresh, once the Microsoft 365 calendar is
 * connected: it is read every ten minutes, and right after the computer
 * wakes up. Reading only: nothing here writes to the calendar. The meetings
 * stay in memory; the engine says when the calendar needs the person again.
 */

const isTest = process.env['HARNESS_TEST'] === '1';
const EVERY_MS = (isTest && Number(process.env['HARNESS_CALENDAR_READ_MS'])) || 10 * 60_000;
/** The first reading, a moment after the app opens: the window comes first. */
const FIRST_AFTER_MS = isTest ? 500 : 10_000;

export function keepMeetingsFresh(): () => void {
  let timer: NodeJS.Timeout | null = null;
  let asleep = false;

  const schedule = (ms: number): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void read(), ms);
  };

  async function read(): Promise<void> {
    timer = null;
    // Asleep: the network may not be there. Waking up reads again.
    if (asleep) return;
    // Offline, or the calendar is not connected: the engine reads nothing, and the next look is the usual one.
    if (net.isOnline()) await data().refreshMeetings().catch(() => undefined);
    schedule(EVERY_MS);
  }

  const sleep = (): void => {
    asleep = true;
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const wake = (): void => {
    asleep = false;
    schedule(3_000);
  };

  powerMonitor.on('suspend', sleep);
  powerMonitor.on('resume', wake);
  powerMonitor.on('unlock-screen', wake);
  schedule(FIRST_AFTER_MS);

  return () => {
    if (timer) clearTimeout(timer);
    powerMonitor.off('suspend', sleep);
    powerMonitor.off('resume', wake);
    powerMonitor.off('unlock-screen', wake);
  };
}
