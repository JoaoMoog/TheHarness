import { realpath as realpathOnDisk } from 'node:fs/promises';
import { posix, win32 } from 'node:path';

/**
 * What the AI may do while it pre-validates a task: read files inside the
 * task's repositories, and nothing else. Every request comes here before it
 * happens. Anything that is not a plain read is refused; so is a read of a
 * path that leads out of the repositories, whether it says so ("../..") or
 * hides it behind a link (a symlink, or a junction on Windows): a path is
 * judged by where it really leads.
 */

export type ReadDecision = { kind: 'approve-once' } | { kind: 'reject'; feedback: string };

export interface ReadGuardOptions {
  /** Where a path really leads; tests give their own. */
  realpath?: (path: string) => Promise<string>;
  platform?: NodeJS.Platform;
}

const reject = (feedback: string): ReadDecision => ({ kind: 'reject', feedback });

type Loose = Record<string, unknown>;
const isRecord = (value: unknown): value is Loose => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Makes the guard for these repository folders. The first one is where relative paths start. */
export async function readGuard(roots: readonly string[], options: ReadGuardOptions = {}): Promise<(request: unknown) => Promise<ReadDecision>> {
  const realpath = options.realpath ?? realpathOnDisk;
  const windows = (options.platform ?? process.platform) === 'win32';
  const path = windows ? win32 : posix;
  // Letters do not tell paths apart on Windows.
  const key = (value: string): string => (windows ? value.toLowerCase() : value);
  const real = async (value: string): Promise<string> => {
    const resolved = path.resolve(value);
    try {
      return await realpath(resolved);
    } catch {
      // Not there (yet), or a pattern: judged by where the nearest folder that is there really leads.
      const parent = path.dirname(resolved);
      return parent === resolved ? resolved : path.join(await real(parent), path.basename(resolved));
    }
  };
  const places = await Promise.all(roots.map((root) => real(path.resolve(root))));
  const inside = (candidate: string): boolean =>
    places.some((place) => {
      const way = path.relative(key(place), key(candidate));
      return way === '' || (!way.startsWith('..') && !path.isAbsolute(way));
    });

  return async (request) => {
    if (!isRecord(request) || request['kind'] !== 'read') return reject('Nesta tarefa só é permitido ler arquivos.');
    // A read the company's own rules want a person to approve, or one asking to leave the sandbox, is not the app's to allow.
    if (request['managedApprovalRequired'] === true || request['requestSandboxBypass'] === true) return reject('Leitura que precisa de aprovação de uma pessoa.');
    const asked = typeof request['path'] === 'string' ? request['path'] : '';
    if (!asked || places.length === 0) return reject('Nenhum arquivo foi indicado.');
    const candidates = [asked, ...(typeof request['resolvedPath'] === 'string' && request['resolvedPath'] ? [request['resolvedPath']] : [])];
    for (const candidate of candidates) {
      const where = await real(path.resolve(places[0]!, candidate));
      if (!inside(where)) return reject('Fora das pastas dos repositórios desta tarefa.');
    }
    return { kind: 'approve-once' };
  };
}
