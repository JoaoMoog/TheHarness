import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { app } from 'electron';
import { ScreenReader } from './reader-client';
import type { ReaderLaunch } from './reader-client';

/** Onde está o leitor. `HARNESS_READER` (lista JSON) leva os testes a um leitor de mentira; lista vazia é nenhum. */
function findReader(): ReaderLaunch | null {
  const override = process.env['HARNESS_READER'];
  if (override) {
    const [command, ...args] = JSON.parse(override) as string[];
    return command ? { command, args } : null;
  }
  if (process.platform !== 'win32') return null;
  const packaged = join(process.resourcesPath, 'bin', 'harness-reader.exe');
  const built = join(app.getAppPath(), 'resources', 'bin', 'harness-reader.exe');
  const found = [packaged, built].find((candidate) => existsSync(candidate));
  return found ? { command: found, args: [] } : null;
}

export function createScreenReader(): ScreenReader {
  return new ScreenReader(findReader());
}
