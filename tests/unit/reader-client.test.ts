import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { parseReading } from '@shared/capture/parse';
import { ScreenReader } from '../../src/main/capture/reader-client';

const FAKE = fileURLToPath(new URL('../fixtures/fake-reader.mjs', import.meta.url));
const QUICK = { helloMs: 1500, wakeMs: 300, readMs: 400 };

const readers: ScreenReader[] = [];

/** A reader running the stand-in program in the given mood. */
function reader(mode: string): ScreenReader {
  process.env['FAKE_READER'] = mode;
  const created = new ScreenReader({ command: process.execPath, args: [FAKE] }, QUICK);
  readers.push(created);
  return created;
}

afterEach(() => {
  for (const created of readers.splice(0)) created.stop();
  delete process.env['FAKE_READER'];
});

describe('talking to the screen reader', () => {
  it('starts it, wakes the window and reads what is under the mouse', async () => {
    const screen = reader('ok');
    expect(screen.installed).toBe(true);
    expect(await screen.start()).toMatchObject({ hello: 1, uia: true });

    await screen.wake();
    const reading = await screen.read([1234]);
    expect(reading.ok).toBe(true);
    if (reading.ok) {
      expect(parseReading(reading)).toMatchObject({
        how: 'message',
        from: 'Marina Duarte',
        text: 'No extrato em PDF, o total precisa vir em negrito.',
      });
    }
  });

  it('answers "unavailable" where there is no reader at all', async () => {
    const none = new ScreenReader(null);
    expect(none.installed).toBe(false);
    expect(await none.start()).toBeNull();
    expect(await none.read([])).toEqual({ ok: false, error: 'unavailable', detail: '' });
  });

  it('answers "unavailable", with the reason, when the computer does not let it see other windows', async () => {
    const screen = reader('blind');
    expect(await screen.start()).toBeNull();
    expect(await screen.read([])).toEqual({ ok: false, error: 'unavailable', detail: 'blocked on this computer' });
  });

  it('gives up on a reader that never says hello', async () => {
    const screen = new ScreenReader({ command: process.execPath, args: [FAKE] }, { ...QUICK, helloMs: 300 });
    readers.push(screen);
    process.env['FAKE_READER'] = 'mute';
    expect(await screen.start()).toBeNull();
    expect(await screen.read([])).toMatchObject({ ok: false, error: 'unavailable' });
  });

  it('does not keep trying a reader that failed to start: the next captures answer at once', async () => {
    const screen = new ScreenReader({ command: process.execPath, args: [FAKE] }, { ...QUICK, helloMs: 300 });
    readers.push(screen);
    process.env['FAKE_READER'] = 'mute';
    expect(await screen.start()).toBeNull();

    // Even a reader that would work now is left alone for a while.
    process.env['FAKE_READER'] = 'ok';
    const started = Date.now();
    expect(await screen.read([])).toMatchObject({ ok: false, error: 'unavailable' });
    await screen.wake([1234]);
    expect(Date.now() - started).toBeLessThan(200);
  });

  it('asks to wake one window at a time, looking through the app\'s own windows', async () => {
    const screen = reader('ok');
    await screen.start();
    // Three requests in a row while the first is still out: only one is sent.
    await Promise.all([screen.wake([1234]), screen.wake([1234]), screen.wake([1234])]);
    const reading = await screen.read([1234]);
    expect(reading.ok && reading.attempts).toBe(1);
  });

  it('stops a reader that takes too long, and starts a fresh one for the next request', async () => {
    const screen = reader('slow');
    expect(await screen.read([])).toEqual({ ok: false, error: 'timeout' });

    // The next request does not inherit the stuck one.
    process.env['FAKE_READER'] = 'ok';
    expect((await screen.read([])).ok).toBe(true);
  });

  it('does not hang when the reader dies or talks nonsense', async () => {
    expect(await reader('crash').read([])).toMatchObject({ ok: false, error: 'unavailable' });
    expect(await reader('garbage').read([])).toMatchObject({ ok: false, error: 'timeout' });
  });

  it('a reader that died an instant ago costs one answer, and is not an error thrown at nobody', async () => {
    // Says hello and dies right after: by the next question the app has not been told yet.
    const hello = JSON.stringify({ hello: 1, protocol: 1, reader: 'dying', os: 'test', uia: true });
    const dying = new ScreenReader(
      { command: process.execPath, args: ['-e', `console.log(${JSON.stringify(hello)}); setTimeout(() => process.exit(0), 20)`] },
      QUICK,
    );
    readers.push(dying);
    // An error nobody listens for stops a whole app; here it is only counted.
    const thrown: unknown[] = [];
    const count = (error: unknown): void => void thrown.push(error);
    process.on('uncaughtException', count);
    try {
      expect(await dying.start()).toMatchObject({ uia: true });
      // Busy, so that the reader is gone and the news of it has not been handed out.
      for (const until = Date.now() + 400; Date.now() < until; );

      expect(await dying.read([])).toMatchObject({ ok: false, error: 'unavailable' });
      // Long enough for the broken pipe to have been thrown, if it were going to be.
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(thrown).toEqual([]);
    } finally {
      process.off('uncaughtException', count);
    }
  });

  it('answers "unavailable" when the program cannot even be started', async () => {
    const missing = new ScreenReader({ command: '/no/such/program', args: [] }, QUICK);
    readers.push(missing);
    expect(await missing.read([])).toMatchObject({ ok: false, error: 'unavailable' });
  });
});
