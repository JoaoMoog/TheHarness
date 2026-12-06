import { mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { readGuard } from '../../src/main/adapters/ai/read-guard';

/**
 * A IA pode ler dentro dos repositórios da tarefa e nada mais. Pastas e links
 * de verdade no disco: o que vale é aonde um caminho leva de fato.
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
  // Um link dentro do repositório que leva para fora dele.
  await symlink(join(base, 'segredos.txt'), join(portal, 'atalho.txt'));
  await symlink(base, join(portal, 'pasta-de-fora'));
  // Pastas de verdade, então valem as regras deste computador: no Windows, caminhos e nomes curtos de pasta.
  guard = await readGuard([portal, web]);
});

describe('o que a IA pode ler enquanto pré-valida', () => {
  it('lê dentro dos repositórios, por caminho relativo ou completo, também no segundo', async () => {
    expect(await guard(read('src/Pedidos.cs'))).toEqual(approve);
    expect(await guard(read(join(portal, 'src', 'Pedidos.cs')))).toEqual(approve);
    expect(await guard(read(web))).toEqual(approve);
    // Um arquivo que ainda não existe é julgado pelo caminho.
    expect(await guard(read('src/Novo.cs'))).toEqual(approve);
  });

  it('nunca lê fora deles: subindo de pasta, por um caminho completo em outro lugar ou por um link que leva para fora', async () => {
    // Também algo que não existe atrás de um link que leva para fora: um padrão, por exemplo.
    for (const path of ['../segredos.txt', '../../segredos.txt', join(base, 'segredos.txt'), 'atalho.txt', 'pasta-de-fora/segredos.txt', 'pasta-de-fora/*.txt', 'pasta-de-fora/nada/novo.txt', '/etc/passwd']) {
      expect(await guard(read(path)), path).toMatchObject({ kind: 'reject' });
    }
    // O caminho que o motor diz ter resolvido também conta.
    expect(await guard(read('src/Pedidos.cs', { resolvedPath: join(base, 'segredos.txt') }))).toMatchObject({ kind: 'reject' });
  });

  it('recusa tudo o que não é uma leitura simples', async () => {
    for (const kind of ['shell', 'write', 'url', 'mcp', 'memory', 'custom-tool']) {
      expect(await guard({ kind, path: 'src/Pedidos.cs' }), kind).toMatchObject({ kind: 'reject' });
    }
    expect(await guard(read('src/Pedidos.cs', { managedApprovalRequired: true }))).toMatchObject({ kind: 'reject' });
    expect(await guard(read('src/Pedidos.cs', { requestSandboxBypass: true }))).toMatchObject({ kind: 'reject' });
    expect(await guard(read(''))).toMatchObject({ kind: 'reject' });
    expect(await guard(null)).toMatchObject({ kind: 'reject' });
  });

  it('no Windows, maiúsculas e minúsculas não distinguem caminhos, e uma pasta com nome mais longo é outra pasta', async () => {
    const windows = await readGuard(['C:\\Repos\\Portal'], { platform: 'win32', realpath: async (path) => path });
    expect(await windows(read('c:\\repos\\portal\\src\\a.cs'))).toEqual(approve);
    expect(await windows(read('src\\a.cs'))).toEqual(approve);
    expect(await windows(read('C:\\Repos\\PortalX\\a.cs'))).toMatchObject({ kind: 'reject' });
    expect(await windows(read('..\\Outro\\a.cs'))).toMatchObject({ kind: 'reject' });
    expect(await windows(read('D:\\Repos\\Portal\\a.cs'))).toMatchObject({ kind: 'reject' });
  });
});
