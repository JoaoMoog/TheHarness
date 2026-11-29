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
 * O leitor de verdade do Windows contra uma janela de verdade. Só roda onde há
 * uma área de trabalho do Windows e o leitor foi gerado (native/reader/build.ps1),
 * o que na prática quer dizer o job do Windows no GitHub.
 *
 * A janela mostra uma conversa montada do jeito que o Teams monta as dele, dentro
 * do mesmo motor de navegador que o Teams usa, então isto prova o caminho todo:
 * acordar a janela, achar o elemento sob um ponto e entendê-lo.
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

/** Um comando para o próprio programa do leitor, sem o cliente do app no meio. */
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

/** Guardada pelo workflow e mostrada no log: uma leitura de verdade para ver quando um teste falha e usar de amostra. */
function keep(name: string, reply: Record<string, unknown> | undefined): void {
  mkdirSync(at('../../test-results'), { recursive: true });
  writeFileSync(at(`../../test-results/${name}`), `${JSON.stringify(reply, null, 1)}\n`);
  console.log(`${name}: ${JSON.stringify(reply).slice(0, 12_000)}`);
}

/** A resposta é uma leitura da primeira mensagem da conversa de mentira, e o app a entende. */
function expectTheMessage(reply: Record<string, unknown> | undefined, where: FakeChat): void {
  expect(reply).toMatchObject({ ok: true });
  const reading = reply as unknown as ReadReply;
  expect(JSON.stringify(reading)).toContain('message-body-1001');
  expect(reading.anchorIndex).toBeGreaterThanOrEqual(0);
  expect(reading.window?.title).toContain('Conversa de teste');
  expect(reading.monitor?.w).toBeGreaterThan(0);

  const message = parseReading(reading);
  expect(message).toMatchObject({ how: 'message', from: 'Marina Duarte', text: 'No extrato em PDF, o total precisa vir em negrito.' });
  // O retângulo está na tela, em volta do ponto que foi perguntado.
  const [x, y, width, height] = message.rect!;
  expect(where.point.x).toBeGreaterThanOrEqual(x);
  expect(where.point.x).toBeLessThan(x + width);
  expect(where.point.y).toBeGreaterThanOrEqual(y);
  expect(where.point.y).toBeLessThan(y + height);
}

describe.skipIf(!canRun)('o leitor de tela do Windows', () => {
  it('manda o hello e diz que consegue ver outras janelas', async () => {
    const [hello, reply] = await askReader({ cmd: 'nonsense' });
    expect(hello).toMatchObject({ hello: 1, protocol: 1, uia: true });
    expect(reply).toMatchObject({ id: 1, ok: false, error: 'exception' });
  });

  it('lê uma janela que nunca foi chamada a se descrever: pede, espera e lê', async () => {
    chat = await openFakeChat();
    const [, reply] = await askReader({ cmd: 'read', at: chat.point, skipPids: [], ...READ_DEFAULTS, budgetMs: 6000 });
    keep('reader-cold.json', reply);
    expectTheMessage(reply, chat);
  }, 120_000);

  it('prepara uma janela antes e depois a lê', async () => {
    // Uma janela nova, que ainda não descreveu nada.
    chat?.close();
    chat = await openFakeChat();

    // Mandado olhar através dessa janela, ele acha o que estiver atrás dela e deixa a janela em paz.
    const [, behind] = await askReader({ cmd: 'wake', at: chat.point, skipPids: [chat.pid] });
    console.log(`wake behind: ${JSON.stringify(behind)}`);
    expect(behind).toMatchObject({ ok: true });
    expect(behind!['cls']).not.toBe('Chrome_WidgetWin_1');

    const [, woke] = await askReader({ cmd: 'wake', at: chat.point, skipPids: [] });
    console.log(`wake: ${JSON.stringify(woke)}`);
    expect(woke).toMatchObject({ ok: true, cls: 'Chrome_WidgetWin_1' });
    expect(woke!['windows']).toBeGreaterThan(0);

    const [, reply] = await askReader({ cmd: 'read', at: chat.point, skipPids: [], ...READ_DEFAULTS, budgetMs: 6000 });
    keep('reader-fake-chat.json', reply);
    expectTheMessage(reply, chat);
  }, 120_000);

  it('responde do mesmo jeito pelo cliente do próprio app', async () => {
    const reader = new ScreenReader({ command: READER, args: [] });
    try {
      expect(await reader.start()).toMatchObject({ uia: true });
      // O que estiver sob o mouse nesta máquina: o que importa é que uma resposta volte.
      const reading = await reader.read([]);
      expect(reading).toHaveProperty('ok');
    } finally {
      reader.stop();
    }
  }, 30_000);
});
