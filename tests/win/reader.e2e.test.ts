import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { parseReading } from '@shared/capture/parse';
import { READ_DEFAULTS } from '@shared/capture/protocol';
import type { ReadReply } from '@shared/capture/protocol';
import { ScreenReader } from '../../src/main/capture/reader-client';
import { openFakeChat } from '../fixtures/fake-chat';
import type { FakeChat } from '../fixtures/fake-chat';

/**
 * The real Windows reader against a real window. It only runs where there is
 * a Windows desktop and the reader has been built (native/reader/build.ps1),
 * which in practice means the Windows job on GitHub.
 *
 * The window shows a conversation built the way Teams builds its own, inside
 * the same browser engine Teams uses, so this proves the whole path: waking
 * the window, finding the element under a point, and understanding it.
 */

const at = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
const READER = at('../../resources/bin/harness-reader.exe');
const canRun = process.platform === 'win32' && existsSync(READER);

const children: ChildProcessWithoutNullStreams[] = [];
let chat: FakeChat | null = null;
afterAll(() => {
  chat?.close();
  for (const child of children) {
    child.stdin.end();
    child.kill();
  }
});

/** One command to the reader program itself, without the app's client in between. */
function askReader(command: Record<string, unknown>): Promise<Record<string, unknown>[]> {
  const child = spawn(READER, [], { stdio: ['pipe', 'pipe', 'pipe'] });
  children.push(child);
  const lines: Record<string, unknown>[] = [];
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`the reader did not answer: ${JSON.stringify(lines)}`)), 20_000);
    createInterface({ input: child.stdout }).on('line', (line) => {
      lines.push(JSON.parse(line) as Record<string, unknown>);
      if (lines.length === 1) child.stdin.write(`${JSON.stringify({ id: 1, ...command })}\n`);
      if (lines.length === 2) {
        clearTimeout(timer);
        child.stdin.end();
        resolve(lines);
      }
    });
    child.on('error', reject);
  });
}

describe.skipIf(!canRun)('the Windows screen reader', () => {
  it('says hello, and that it can see other windows', async () => {
    const [hello, reply] = await askReader({ cmd: 'nonsense' });
    expect(hello).toMatchObject({ hello: 1, protocol: 1, uia: true });
    expect(reply).toMatchObject({ id: 1, ok: false, error: 'exception' });
  });

  it('reads the message under a point in a browser-based window, and the app understands it', async () => {
    chat = await openFakeChat();
    const [, woke] = await askReader({ cmd: 'wake', at: chat.point });
    console.log(`fake chat: ${JSON.stringify({ point: chat.point, scale: chat.scale, display: chat.display })} wake: ${JSON.stringify(woke)}`);
    expect(woke).toMatchObject({ ok: true });

    const [, reply] = await askReader({ cmd: 'read', at: chat.point, skipPids: [], ...READ_DEFAULTS, budgetMs: 6000 });

    // Kept by the workflow and shown in its log: a real reading to look at when this fails, and to use as a sample.
    const written = JSON.stringify(reply, null, 1);
    mkdirSync(at('../../test-results'), { recursive: true });
    writeFileSync(at('../../test-results/reader-fake-chat.json'), `${written}\n`);
    console.log(`reading: ${JSON.stringify(reply).slice(0, 12_000)}`);

    expect(reply).toMatchObject({ ok: true });
    const reading = reply as unknown as ReadReply;
    expect(JSON.stringify(reading)).toContain('message-body-1001');
    expect(reading.anchorIndex).toBeGreaterThanOrEqual(0);
    expect(reading.window?.title).toContain('Conversa de teste');
    expect(reading.monitor?.w).toBeGreaterThan(0);

    const message = parseReading(reading);
    expect(message).toMatchObject({ how: 'message', from: 'Marina Duarte', text: 'No extrato em PDF, o total precisa vir em negrito.' });
    // The rectangle is on the screen, around the point that was asked about.
    const [x, y, width, height] = message.rect!;
    expect(chat.point.x).toBeGreaterThanOrEqual(x);
    expect(chat.point.x).toBeLessThan(x + width);
    expect(chat.point.y).toBeGreaterThanOrEqual(y);
    expect(chat.point.y).toBeLessThan(y + height);
  }, 120_000);

  it('answers through the app\'s own client the same way', async () => {
    const reader = new ScreenReader({ command: READER, args: [] });
    try {
      expect(await reader.start()).toMatchObject({ uia: true });
      // Whatever is under the mouse on this machine: the point is that an answer comes back.
      const reading = await reader.read([]);
      expect(reading).toHaveProperty('ok');
    } finally {
      reader.stop();
    }
  }, 30_000);
});
