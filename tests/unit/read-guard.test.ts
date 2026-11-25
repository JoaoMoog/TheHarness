import { mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { readGuard } from '../../src/main/connect/read-guard';

/**
 * The AI may read inside the task's repositories and nothing else. Real
 * folders and links on disk: what a path really leads to is what counts.
 */

let base = '';
let portal = '';
let web = '';
let guard: (request: unknown) => Promise<unknown>;
const approve = { kind: 'approve-once' };
const read = (path: string, extra: Record<string, unknown> = {}) => ({ kind: 'read', path, intention: 'ler', ...extra });

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'guard-'));
  portal = join(base, 'projetos', 'portal-api');
  web = join(base, 'projetos', 'portal-web');
  await mkdir(join(portal, 'src'), { recursive: true });
  await mkdir(web, { recursive: true });
  await writeFile(join(portal, 'src', 'Pedidos.cs'), 'class Pedidos {}');
  await writeFile(join(base, 'segredos.txt'), 'senha');
  // A link inside the repository that leads out of it.
  await symlink(join(base, 'segredos.txt'), join(portal, 'atalho.txt'));
  await symlink(base, join(portal, 'pasta-de-fora'));
  // The folders are real, so the rules are this computer's: on Windows, its paths and its short folder names.
  guard = await readGuard([portal, web]);
});

describe('what the AI may read while it pre-validates', () => {
  it('reads inside the repositories, by relative or full path, the second one too', async () => {
    expect(await guard(read('src/Pedidos.cs'))).toEqual(approve);
    expect(await guard(read(join(portal, 'src', 'Pedidos.cs')))).toEqual(approve);
    expect(await guard(read(web))).toEqual(approve);
    // A file that is not there yet is judged by its path.
    expect(await guard(read('src/Novo.cs'))).toEqual(approve);
  });

  it('never reads outside them: going up, a full path elsewhere, or a link that leads out', async () => {
    // Also something that is not there behind a link that leads out: a pattern, say.
    for (const path of ['../segredos.txt', '../../segredos.txt', join(base, 'segredos.txt'), 'atalho.txt', 'pasta-de-fora/segredos.txt', 'pasta-de-fora/*.txt', 'pasta-de-fora/nada/novo.txt', '/etc/passwd']) {
      expect(await guard(read(path)), path).toMatchObject({ kind: 'reject' });
    }
    // The path the engine says it resolved counts too.
    expect(await guard(read('src/Pedidos.cs', { resolvedPath: join(base, 'segredos.txt') }))).toMatchObject({ kind: 'reject' });
  });

  it('refuses anything that is not a plain read', async () => {
    for (const kind of ['shell', 'write', 'url', 'mcp', 'memory', 'custom-tool']) {
      expect(await guard({ kind, path: 'src/Pedidos.cs' }), kind).toMatchObject({ kind: 'reject' });
    }
    expect(await guard(read('src/Pedidos.cs', { managedApprovalRequired: true }))).toMatchObject({ kind: 'reject' });
    expect(await guard(read('src/Pedidos.cs', { requestSandboxBypass: true }))).toMatchObject({ kind: 'reject' });
    expect(await guard(read(''))).toMatchObject({ kind: 'reject' });
    expect(await guard(null)).toMatchObject({ kind: 'reject' });
  });

  it('on Windows, letters do not tell paths apart, and a folder with a longer name is another folder', async () => {
    const windows = await readGuard(['C:\\Repos\\Portal'], { platform: 'win32', realpath: async (path) => path });
    expect(await windows(read('c:\\repos\\portal\\src\\a.cs'))).toEqual(approve);
    expect(await windows(read('src\\a.cs'))).toEqual(approve);
    expect(await windows(read('C:\\Repos\\PortalX\\a.cs'))).toMatchObject({ kind: 'reject' });
    expect(await windows(read('..\\Outro\\a.cs'))).toMatchObject({ kind: 'reject' });
    expect(await windows(read('D:\\Repos\\Portal\\a.cs'))).toMatchObject({ kind: 'reject' });
  });
});
