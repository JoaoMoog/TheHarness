import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { mkdtemp, readFile, readdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { MOTOR_PINS, MOTOR_VERSION, downloadMotor, downloadedDir, machine, motorHere } from '../../src/main/adapters/ai/motor';

/* -------------------------------------------------- um pacote, feito à mão */

function header(name: string, size: number, kind = '0', mode = 0o755): Buffer {
  const block = Buffer.alloc(512);
  block.write(name.slice(0, 100), 0, 'utf8');
  block.write(`${mode.toString(8).padStart(7, '0')}\0`, 100);
  block.write('0000000\0', 108);
  block.write('0000000\0', 116);
  block.write(`${size.toString(8).padStart(11, '0')}\0`, 124);
  block.write('00000000000\0', 136);
  block.write('        ', 148);
  block.write(kind, 156);
  block.write('ustar\0', 257);
  block.write('00', 263);
  let sum = 0;
  for (const byte of block) sum += byte;
  block.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
  return block;
}

const padded = (data: Buffer): Buffer => Buffer.concat([data, Buffer.alloc((512 - (data.length % 512)) % 512)]);

/** Um registro pax, "<length> path=<value>\n", em que o tamanho conta a si mesmo. */
function paxRecord(key: string, value: string): string {
  const body = ` ${key}=${value}\n`;
  let length = body.length + 1;
  while (`${length}${body}`.length !== length) length = `${length}${body}`.length;
  return `${length}${body}`;
}

function tgz(files: Array<{ name: string; data: Buffer; longName?: boolean }>): Buffer {
  const parts: Buffer[] = [];
  for (const file of files) {
    if (file.longName) {
      const pax = Buffer.from(paxRecord('path', file.name));
      parts.push(header('PaxHeader', pax.length, 'x', 0o644), padded(pax));
      parts.push(header(file.name.slice(-90), file.data.length), padded(file.data));
    } else {
      parts.push(header(file.name, file.data.length), padded(file.data));
    }
  }
  parts.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(parts));
}

const integrity = (data: Buffer): string => `sha512-${createHash('sha512').update(data).digest('base64')}`;

/* --------------------------------------------------------- um registro aqui */

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))));
});

async function serve(body: Buffer, { delayMs = 0 } = {}): Promise<string> {
  const server = createServer((_request, response) => {
    response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(body.length) });
    // Em duas metades, para haver progresso para ver (e um momento para interromper).
    response.write(body.subarray(0, body.length >> 1));
    setTimeout(() => response.end(body.subarray(body.length >> 1)), delayMs);
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  return `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}/motor.tgz`;
}

const fetcher = (url: string, init?: RequestInit): Promise<Response> => fetch(url, init);
const HERE = machine('linux', 'x64');

describe('o motor da IA, baixado quando preciso', () => {
  it('está fixado exatamente no que o package-lock.json diz', async () => {
    const lock = JSON.parse(await readFile('package-lock.json', 'utf8')) as { packages: Record<string, { resolved?: string; integrity?: string }> };
    for (const [kind, pin] of Object.entries(MOTOR_PINS)) {
      const locked = lock.packages[`node_modules/@microsoft/copilot-sdk-${kind}`];
      expect(locked, kind).toBeDefined();
      expect(pin, kind).toEqual({ tarball: locked!.resolved, integrity: locked!.integrity });
    }
    const sdk = lock.packages['node_modules/@microsoft/copilot-sdk'] as { version?: string };
    expect(Object.values(MOTOR_PINS).every((pin) => pin.tarball.endsWith(`-${sdk.version}.tgz`))).toBe(true);
  });

  it('baixa, confere, desempacota só o motor, e é encontrado lá depois', async () => {
    const cacheDir = await mkdtemp(join(tmpdir(), 'motor-'));
    const program = Buffer.from('#!/bin/sh\necho motor\n');
    const big = Buffer.alloc(300_000, 7);
    const archive = tgz([
      { name: 'package/package.json', data: Buffer.from('{"name":"x"}') },
      { name: `package/prebuilds/${HERE}/copilot-runtime`, data: program },
      { name: `package/prebuilds/${HERE}/${'a-very-long-name-'.repeat(8)}runtime.node`, data: big, longName: true },
      { name: 'package/prebuilds/win32-x64/copilot-runtime.exe', data: Buffer.from('not for here') },
    ]);
    const url = await serve(archive);
    const progress: number[] = [];

    const path = await downloadMotor({ cacheDir, platform: 'linux', arch: 'x64', fetch: fetcher, pin: { tarball: url, integrity: integrity(archive) }, onProgress: (percent) => progress.push(percent) });
    expect(path).toBe(join(downloadedDir({ cacheDir, platform: 'linux', arch: 'x64' }), 'copilot-runtime'));
    expect(await readFile(path)).toEqual(program);
    // Executável onde isso é uma propriedade do arquivo.
    if (process.platform !== 'win32') expect((await stat(path)).mode & 0o111).not.toBe(0);
    const unpacked = (await readdir(join(cacheDir, MOTOR_VERSION, HERE))).sort();
    expect(unpacked).toEqual(['.conferido', `${'a-very-long-name-'.repeat(8)}runtime.node`, 'copilot-runtime']);
    expect((await readFile(join(cacheDir, MOTOR_VERSION, HERE, unpacked[1]!))).equals(big)).toBe(true);
    expect(progress.at(-1)).toBe(100);
    // Marcado como conferido, com aquilo contra o que foi conferido.
    expect((await readFile(join(cacheDir, MOTOR_VERSION, HERE, '.conferido'), 'utf8')).trim()).toBe(integrity(archive));
    // Nada fica largado por aí.
    expect((await readdir(join(cacheDir, MOTOR_VERSION))).filter((name) => name.startsWith('.'))).toEqual([]);
  });

  it('recusa um arquivo que não é exatamente o esperado, e não guarda nada dele', async () => {
    const cacheDir = await mkdtemp(join(tmpdir(), 'motor-'));
    const archive = tgz([{ name: `package/prebuilds/${HERE}/copilot-runtime`, data: Buffer.from('changed on the way') }]);
    const url = await serve(archive);
    await expect(
      downloadMotor({ cacheDir, platform: 'linux', arch: 'x64', fetch: fetcher, pin: { tarball: url, integrity: integrity(Buffer.from('the real one')) } }),
    ).rejects.toMatchObject({ kind: 'engine-download-failed' });
    expect(await readdir(join(cacheDir, MOTOR_VERSION))).toEqual([]);
    // E o que não foi verificado nunca é usado.
    expect(await motorHere({ cacheDir, platform: 'linux', arch: 'x64', env: {}, lookBesideApp: false })).toBeNull();
  });

  it('para quando pedem, e não guarda nada', async () => {
    const cacheDir = await mkdtemp(join(tmpdir(), 'motor-'));
    const archive = tgz([{ name: `package/prebuilds/${HERE}/copilot-runtime`, data: Buffer.alloc(200_000, 1) }]);
    const url = await serve(archive, { delayMs: 2000 });
    const controller = new AbortController();
    const download = downloadMotor({ cacheDir, platform: 'linux', arch: 'x64', fetch: fetcher, signal: controller.signal, pin: { tarball: url, integrity: integrity(archive) } });
    setTimeout(() => controller.abort(), 100);
    await expect(download).rejects.toMatchObject({ name: 'AbortError' });
    expect(await readdir(join(cacheDir, MOTOR_VERSION))).toEqual([]);
  });

  it('usa o motor que a pessoa indicou, ou o que os testes fornecem, antes de qualquer download', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'motor-'));
    await expect(motorHere({ cacheDir: folder, variable: join(folder, 'missing.exe'), env: {} })).rejects.toMatchObject({ kind: 'engine-blocked' });
    expect(await motorHere({ cacheDir: folder, platform: 'win32', arch: 'x64', env: { HARNESS_COPILOT_RUNTIME: '/x/copilot-runtime' } })).toBe('/x/copilot-runtime');
  });

  // Só quando pedido: baixa o motor de verdade (cerca de 100 MB) do registro do npm.
  it.runIf(process.env['REAL_MOTOR'] === '1')('baixa o motor de verdade para este computador', async () => {
    const cacheDir = await mkdtemp(join(tmpdir(), 'motor-real-'));
    const path = await downloadMotor({ cacheDir, fetch: fetcher });
    expect((await stat(path)).size).toBeGreaterThan(100_000);
    expect(await motorHere({ cacheDir, env: {}, lookBesideApp: false })).toBe(path);
  }, 600_000);
});
