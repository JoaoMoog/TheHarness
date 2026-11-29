import { realpath as realpathOnDisk } from 'node:fs/promises';
import { posix, win32 } from 'node:path';

/**
 * O que a IA pode fazer enquanto pré-valida uma tarefa: ler arquivos dentro dos
 * repositórios da tarefa, e nada mais. Todo pedido passa por aqui antes de
 * acontecer. Tudo o que não é uma leitura simples é recusado; a leitura de um
 * caminho que leva para fora dos repositórios também, seja dizendo isso
 * ("../..") ou escondendo atrás de um link (um symlink, ou uma junction no
 * Windows): um caminho é julgado por onde ele de fato leva.
 */

export type ReadDecision = { kind: 'approve-once' } | { kind: 'reject'; feedback: string };

export interface ReadGuardOptions {
  /** Para onde um caminho de fato leva; os testes passam o deles. */
  realpath?: (path: string) => Promise<string>;
  platform?: NodeJS.Platform;
}

const reject = (feedback: string): ReadDecision => ({ kind: 'reject', feedback });

type Loose = Record<string, unknown>;
const isRecord = (value: unknown): value is Loose => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Cria o guarda para estas pastas de repositório. A primeira é onde começam os caminhos relativos. */
export async function readGuard(roots: readonly string[], options: ReadGuardOptions = {}): Promise<(request: unknown) => Promise<ReadDecision>> {
  const realpath = options.realpath ?? realpathOnDisk;
  const windows = (options.platform ?? process.platform) === 'win32';
  const path = windows ? win32 : posix;
  // No Windows, maiúsculas e minúsculas não diferenciam um caminho de outro.
  const key = (value: string): string => (windows ? value.toLowerCase() : value);
  const real = async (value: string): Promise<string> => {
    const resolved = path.resolve(value);
    try {
      return await realpath(resolved);
    } catch {
      // Não existe (ainda), ou é um padrão: julgado por onde leva de fato a pasta mais próxima que existe.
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
    // Uma leitura que as regras da empresa mandam uma pessoa aprovar, ou que pede para sair da sandbox, não cabe ao app liberar.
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
