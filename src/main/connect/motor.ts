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
 * The engine behind the AI: the same program GitHub's Copilot CLI runs on,
 * published by Microsoft on the npm registry, one package per kind of
 * computer. It is too big to ship inside the installer (about 370 MB), so it
 * is fetched the first time the person clicks "Conectar", and only used once
 * its checksum is exactly the one pinned here, copied from package-lock.json
 * (a test makes sure the two agree).
 */

export const MOTOR_VERSION = '2.0.2';

interface Pin {
  tarball: string;
  integrity: string;
}

/** From package-lock.json. tests/unit/motor.test.ts fails if they ever differ. */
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

/** "win32-x64" and so on: the kind of computer, as the packages are named. */
export const machine = (platform: NodeJS.Platform = process.platform, arch: string = process.arch): string => `${platform}-${arch}`;

const runtimeFile = (platform: NodeJS.Platform): string => (platform === 'win32' ? 'copilot-runtime.exe' : 'copilot-runtime');

/** Written next to the engine once it was checked and unpacked; an engine without it is not used. */
const VERIFIED = '.conferido';

export interface MotorPlace {
  /** Where downloaded engines are kept: one folder per version and kind of computer. */
  cacheDir: string;
  platform?: NodeJS.Platform;
  arch?: string;
}

/** The engine the person pointed at in Ajustes › Administração (COPILOT_MOTOR): the program, or its folder. */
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

/** The engine npm installed next to the app while it is being developed. Never there in the installed app. */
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

/** The folder a verified download of this version lives in. */
export const downloadedDir = ({ cacheDir, platform = process.platform, arch = process.arch }: MotorPlace): string =>
  join(cacheDir, MOTOR_VERSION, machine(platform, arch));

/** An engine that is already here, or null when it must be downloaded. */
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
  /** 0 to 100, as the download goes. */
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
  /** Only for tests: what to fetch and what it must hash to. */
  pin?: Pin;
}

/** Downloads the engine, checks it, unpacks it, and says where the program is. */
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

    // To the disk, hashed on the way, with the progress said now and then.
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

    // In its place in a single step; an older, broken attempt goes first.
    await rm(folder, { recursive: true, force: true });
    await rename(unpacking, folder);
    options.onProgress?.(100);
    return join(folder, runtimeFile(platform));
  } finally {
    await rm(archive, { force: true }).catch(() => undefined);
    await rm(unpacking, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** The sha512 of a file, as npm writes it. */
export async function integrityOf(file: string): Promise<string> {
  const hash = createHash('sha512');
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return `sha512-${hash.digest('base64')}`;
}
