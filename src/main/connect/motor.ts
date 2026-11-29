import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { ConnectError } from '@shared/engine/services';
import type { Fetch } from './http';
import { extractTgz } from './tar';

/**
 * O motor por trás da IA: o mesmo programa em que o Copilot CLI do GitHub
 * roda, publicado pela Microsoft no registro do npm, um pacote para cada tipo
 * de computador. Ele é grande demais para ir dentro do instalador (uns 370 MB),
 * então é baixado na primeira vez que a pessoa clica em "Conectar", e só é
 * usado quando o checksum dele é exatamente o fixado aqui, copiado do
 * package-lock.json (um teste garante que os dois batem).
 */

export const MOTOR_VERSION = '2.0.2';

interface Pin {
  tarball: string;
  integrity: string;
}

/** Do package-lock.json. O tests/unit/motor.test.ts falha se um dia eles ficarem diferentes. */
export const MOTOR_PINS: Readonly<Record<string, Pin>> = {
  'win32-x64': {
    tarball: 'https://registry.npmjs.org/@microsoft/copilot-sdk-win32-x64/-/copilot-sdk-win32-x64-2.0.2.tgz',
    integrity: 'sha512-OtP+qEdlZPK92CqQLwdOIKtqR2tIGw3mUjXeAV4nLVGpVpa83bEI1jJf1uq2rYMm9M/ZEZ+/Ow0Vrs8Kf8mqCg==',
  },
  'win32-arm64': {
    tarball: 'https://registry.npmjs.org/@microsoft/copilot-sdk-win32-arm64/-/copilot-sdk-win32-arm64-2.0.2.tgz',
    integrity: 'sha512-V37d0s3hjIyvAu77+/zN5sCoUxRt8/8qPsC0ijEKHZB0Lgx+11Y29Dhxs+P4Ncp5q2i9lCuQ7fBlMyIPDppuCg==',
  },
  'linux-x64': {
    tarball: 'https://registry.npmjs.org/@microsoft/copilot-sdk-linux-x64/-/copilot-sdk-linux-x64-2.0.2.tgz',
    integrity: 'sha512-L2ht3zEIdvUz9IPXc3RKQzXnmol/CxoXHlg9YM/09olVm4RzrUtWCNOFlDRhtp92bIkMLFdhHs+sFhZTrLrMJQ==',
  },
  'linux-arm64': {
    tarball: 'https://registry.npmjs.org/@microsoft/copilot-sdk-linux-arm64/-/copilot-sdk-linux-arm64-2.0.2.tgz',
    integrity: 'sha512-u5nfsYeq08lS5l3fzudMj8DRjRk+sfZKiIeehhI9cB0DUyaitD+/hRlNC1YkV85qRRG4DSXlBH9wQH+A8Wvkkw==',
  },
  'darwin-x64': {
    tarball: 'https://registry.npmjs.org/@microsoft/copilot-sdk-darwin-x64/-/copilot-sdk-darwin-x64-2.0.2.tgz',
    integrity: 'sha512-XA1JYVMfBOXMHt4JSmWwsuQcKIwK8NOylgR4PV91qp325vhYFfk3fmh5iJNRZzj1+a/rZE6au0nBx0XD8bL/RQ==',
  },
  'darwin-arm64': {
    tarball: 'https://registry.npmjs.org/@microsoft/copilot-sdk-darwin-arm64/-/copilot-sdk-darwin-arm64-2.0.2.tgz',
    integrity: 'sha512-PHRn9xehffm278PgrzSmglYx9+S1yRg9tsDBZZ06P8EGOqFzs3pXTSdi4d64FQXSlls4ixEVKuI/xDDMVjQmFg==',
  },
};

/** "win32-x64" e assim por diante: o tipo de computador, como os pacotes são nomeados. */
export const machine = (platform: NodeJS.Platform = process.platform, arch: string = process.arch): string => `${platform}-${arch}`;

const runtimeFile = (platform: NodeJS.Platform): string => (platform === 'win32' ? 'copilot-runtime.exe' : 'copilot-runtime');

/** Gravado ao lado do motor depois que ele foi conferido e descompactado; um motor sem isso não é usado. */
const VERIFIED = '.conferido';

export interface MotorPlace {
  /** Onde ficam guardados os motores baixados: uma pasta por versão e tipo de computador. */
  cacheDir: string;
  platform?: NodeJS.Platform;
  arch?: string;
}

/** O motor que a pessoa apontou em Ajustes › Administração (COPILOT_MOTOR): o programa, ou a pasta dele. */
async function pointed(path: string, platform: NodeJS.Platform): Promise<string> {
  const found = await stat(path).catch(() => null);
  if (found?.isDirectory()) {
    const inside = join(path, runtimeFile(platform));
    if (existsSync(inside)) return inside;
  } else if (found?.isFile()) {
    return path;
  }
  throw new ConnectError('engine-blocked', `COPILOT_MOTOR does not point at an engine: ${path}`);
}

/** O motor que o npm instalou ao lado do app durante o desenvolvimento. Nunca está lá no app instalado. */
function besideTheApp(platform: NodeJS.Platform, arch: string): string | null {
  try {
    const require = createRequire(import.meta.url);
    const manifest = require.resolve(`@microsoft/copilot-sdk-${platform}-${arch}/package.json`);
    const path = join(dirname(manifest), 'prebuilds', `${platform}-${arch}`, runtimeFile(platform));
    return existsSync(path) ? path : null;
  } catch {
    return null;
  }
}

/** A pasta em que fica um download conferido desta versão. */
export const downloadedDir = ({ cacheDir, platform = process.platform, arch = process.arch }: MotorPlace): string =>
  join(cacheDir, MOTOR_VERSION, machine(platform, arch));

/** Um motor que já está aqui, ou null quando é preciso baixar. */
export async function motorHere(
  place: MotorPlace & { variable?: string; env?: NodeJS.ProcessEnv; lookBesideApp?: boolean },
): Promise<string | null> {
  const platform = place.platform ?? process.platform;
  const arch = place.arch ?? process.arch;
  if (place.variable) return pointed(place.variable, platform);
  const forTests = (place.env ?? process.env)['HARNESS_COPILOT_RUNTIME'];
  if (forTests) return forTests;
  const dev = place.lookBesideApp === false ? null : besideTheApp(platform, arch);
  if (dev) return dev;
  const folder = downloadedDir({ ...place, platform, arch });
  const pin = MOTOR_PINS[machine(platform, arch)];
  const verified = await readFile(join(folder, VERIFIED), 'utf8').catch(() => '');
  const program = join(folder, runtimeFile(platform));
  return pin && verified.trim() === pin.integrity && existsSync(program) ? program : null;
}

export interface DownloadOptions extends MotorPlace {
  fetch: Fetch;
  /** De 0 a 100, conforme o download avança. */
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
  /** Só para os testes: o que baixar e qual hash isso precisa dar. */
  pin?: Pin;
}

/** Baixa o motor, confere, descompacta e diz onde está o programa. */
export async function downloadMotor(options: DownloadOptions): Promise<string> {
  const platform = options.platform ?? process.platform;
  const arch = options.arch ?? process.arch;
  const pin = options.pin ?? MOTOR_PINS[machine(platform, arch)];
  if (!pin) throw new ConnectError('engine-download-failed', `no engine for ${machine(platform, arch)}`);

  const folder = downloadedDir({ cacheDir: options.cacheDir, platform, arch });
  const base = dirname(folder);
  await mkdir(base, { recursive: true });
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const archive = join(base, `.download-${stamp}.tgz`);
  const unpacking = join(base, `.unpacking-${stamp}`);

  try {
    let response: Response;
    try {
      response = await options.fetch(pin.tarball, { signal: options.signal ?? null });
    } catch (error) {
      if (options.signal?.aborted) throw error;
      throw new ConnectError('engine-download-failed', (error as Error)?.message);
    }
    if (!response.ok || !response.body) throw new ConnectError('engine-download-failed', `the registry answered ${response.status}`);

    // Para o disco, com o hash calculado no caminho e o progresso dito de tempos em tempos.
    const total = Number(response.headers.get('content-length')) || 0;
    const hash = createHash('sha512');
    let received = 0;
    let lastPercent = -1;
    const body = Readable.fromWeb(response.body as import('node:stream/web').ReadableStream<Uint8Array>);
    body.on('data', (chunk: Buffer) => {
      hash.update(chunk);
      received += chunk.length;
      const percent = total ? Math.min(99, Math.floor((received / total) * 100)) : 0;
      if (percent !== lastPercent) {
        lastPercent = percent;
        options.onProgress?.(percent);
      }
    });
    try {
      await pipeline(body, createWriteStream(archive), { signal: options.signal });
    } catch (error) {
      if (options.signal?.aborted) throw error;
      throw new ConnectError('engine-download-failed', (error as Error)?.message);
    }

    const integrity = `sha512-${hash.digest('base64')}`;
    if (integrity !== pin.integrity) throw new ConnectError('engine-download-failed', 'the file that came is not the expected one');

    const { files } = await extractTgz(archive, `package/prebuilds/${machine(platform, arch)}/`, unpacking);
    if (!files.includes(runtimeFile(platform))) throw new ConnectError('engine-download-failed', 'the package has no engine in it');
    await writeFile(join(unpacking, VERIFIED), `${pin.integrity}\n`);

    // No lugar, num passo só; uma tentativa anterior, quebrada, sai antes.
    await rm(folder, { recursive: true, force: true });
    await rename(unpacking, folder);
    options.onProgress?.(100);
    return join(folder, runtimeFile(platform));
  } finally {
    await rm(archive, { force: true }).catch(() => undefined);
    await rm(unpacking, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** O sha512 de um arquivo, do jeito que o npm escreve. */
export async function integrityOf(file: string): Promise<string> {
  const hash = createHash('sha512');
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return `sha512-${hash.digest('base64')}`;
}
