import { createReadStream, createWriteStream } from 'node:fs';
import { chmod, mkdir } from 'node:fs/promises';
import { dirname, join, normalize, sep } from 'node:path';
import { createGunzip } from 'node:zlib';

/**
 * Tira alguns arquivos de um `.tgz` do jeito que o npm empacota (ustar, com as
 * extensões para nomes longos), sem carregar tudo na memória. Só saem arquivos
 * comuns que estão em `prefix`, e nada pode parar fora de `into`.
 */

const BLOCK = 512;

const text = (block: Buffer, start: number, length: number): string => {
  const raw = block.subarray(start, start + length);
  const end = raw.indexOf(0);
  return raw.subarray(0, end < 0 ? raw.length : end).toString('utf8');
};

const octal = (block: Buffer, start: number, length: number): number => {
  const value = text(block, start, length).trim();
  return value ? Number.parseInt(value, 8) : 0;
};

/** O `path=` e o `size=` que um cabeçalho pax dá para a próxima entrada. */
function paxRecords(data: Buffer): Record<string, string> {
  const records: Record<string, string> = {};
  let at = 0;
  while (at < data.length) {
    const space = data.indexOf(0x20, at);
    if (space < 0) break;
    const length = Number(data.subarray(at, space).toString('utf8'));
    if (!Number.isFinite(length) || length <= 0) break;
    const record = data.subarray(space + 1, at + length - 1).toString('utf8');
    const equals = record.indexOf('=');
    if (equals > 0) records[record.slice(0, equals)] = record.slice(equals + 1);
    at += length;
  }
  return records;
}

interface Entry {
  out: NodeJS.WritableStream | null;
  left: number;
  padding: number;
  collect?: Buffer[];
  kind: string;
}

export interface Extracted {
  /** Caminhos gravados, relativos a `into`. */
  files: string[];
}

/** Extrai os arquivos comuns que estão em `prefix` (ex.: "package/prebuilds/win32-x64/") para `into`, sem o prefixo. */
export async function extractTgz(file: string, prefix: string, into: string): Promise<Extracted> {
  const files: string[] = [];
  const root = normalize(into);
  let pending: Buffer = Buffer.alloc(0);
  /** A entrada sendo lida: para onde vão os bytes dela, e quantos faltam (com o preenchimento até o próximo bloco). */
  let entry: Entry | null = null;
  let nextName: string | null = null;
  let nextSize: number | null = null;
  let ended = false;
  const opened: Array<Promise<void>> = [];

  const write = (out: NodeJS.WritableStream, chunk: Buffer): Promise<void> =>
    new Promise((resolve, reject) => {
      const failed = (error: Error): void => reject(error);
      const done = (): void => {
        out.removeListener('error', failed);
        resolve();
      };
      out.once('error', failed);
      if (out.write(chunk)) done();
      else out.once('drain', done);
    });

  async function header(block: Buffer): Promise<void> {
    if (block.every((byte) => byte === 0)) {
      ended = true;
      return;
    }
    const kind = String.fromCharCode(block[156] || 0x30);
    const magic = text(block, 257, 6);
    const prefixField = magic.startsWith('ustar') ? text(block, 345, 155) : '';
    let name = nextName ?? (prefixField ? `${prefixField}/${text(block, 0, 100)}` : text(block, 0, 100));
    const size = nextSize ?? octal(block, 124, 12);
    const mode = octal(block, 100, 8);
    nextName = null;
    nextSize = null;
    const padding = (BLOCK - (size % BLOCK)) % BLOCK;

    if (kind === 'x' || kind === 'L' || kind === 'g') {
      entry = { out: null, left: size, padding, collect: [], kind };
      return;
    }
    name = name.replace(/\\/g, '/');
    const wanted = (kind === '0' || kind === '\0' || kind === '7') && name.startsWith(prefix) && name.length > prefix.length;
    if (!wanted) {
      entry = { out: null, left: size, padding, kind };
      return;
    }
    const relative = name.slice(prefix.length);
    const target = normalize(join(root, relative));
    if (!target.startsWith(root + sep) || relative.split('/').includes('..')) throw new Error(`refused a path outside the folder: ${relative}`);
    await mkdir(dirname(target), { recursive: true });
    const out = createWriteStream(target);
    opened.push(
      new Promise<void>((resolve, reject) => {
        out.once('close', resolve);
        out.once('error', reject);
      }).then(() => (process.platform === 'win32' ? undefined : chmod(target, mode & 0o755 || 0o644))),
    );
    files.push(relative);
    entry = { out, left: size, padding, kind };
    if (size === 0) {
      out.end();
      entry = { out: null, left: 0, padding, kind };
    }
  }

  for await (const chunk of createReadStream(file).pipe(createGunzip()) as AsyncIterable<Buffer>) {
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
    while (!ended) {
      if (entry) {
        const current: Entry = entry;
        if (current.left > 0) {
          if (pending.length === 0) break;
          const piece = pending.subarray(0, Math.min(current.left, pending.length));
          pending = pending.subarray(piece.length);
          current.left -= piece.length;
          if (current.out) await write(current.out, Buffer.from(piece));
          else current.collect?.push(Buffer.from(piece));
          if (current.left > 0) break;
          if (current.out) current.out.end();
          if (current.collect) {
            const data = Buffer.concat(current.collect);
            if (current.kind === 'x') {
              const records = paxRecords(data);
              if (records['path']) nextName = records['path'];
              if (records['size']) nextSize = Number(records['size']);
            } else if (current.kind === 'L') {
              nextName = text(data, 0, data.length);
            }
          }
        }
        if (pending.length < current.padding) break;
        pending = pending.subarray(current.padding);
        entry = null;
        continue;
      }
      if (pending.length < BLOCK) break;
      const block = pending.subarray(0, BLOCK);
      pending = pending.subarray(BLOCK);
      await header(Buffer.from(block));
    }
    if (ended) break;
  }
  await Promise.all(opened);
  return { files };
}
