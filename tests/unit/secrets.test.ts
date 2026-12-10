import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ safeStorage: {} }));

const { openSecrets } = await import('../../src/main/adapters/secrets');

/** Uma cifra de mentira, reversível, que só este "computador" sabe abrir. */
const cipher = {
  available: () => true,
  encrypt: (text: string) => Buffer.from(`cifrado:${text}`, 'utf8'),
  decrypt: (data: Buffer) => {
    const text = data.toString('utf8');
    if (!text.startsWith('cifrado:')) throw new Error('not mine');
    return text.slice('cifrado:'.length);
  },
};

describe('os segredos guardados ao reabrir o app', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'segredos-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('o login do Azure DevOps continua guardado depois de fechar e abrir', async () => {
    const login = JSON.stringify({ refresh: 'M.C5_renovavel', tenant: 'contoso', account: 'joao@exemplo.com' });
    const first = await openSecrets({ dir, cipher });
    await first.keep('AZURE_DEVOPS_LOGIN', login);

    const reopened = await openSecrets({ dir, cipher });
    expect(reopened.get('AZURE_DEVOPS_LOGIN')).toBe(login);
  });

  it('o login do Microsoft 365 também volta', async () => {
    const first = await openSecrets({ dir, cipher });
    await first.keep('M365_REFRESH_TOKEN', 'renovavel-m365');
    expect((await openSecrets({ dir, cipher })).get('M365_REFRESH_TOKEN')).toBe('renovavel-m365');
  });

  it('guardar um token de Administração depois de reabrir não apaga o login', async () => {
    const first = await openSecrets({ dir, cipher });
    await first.keep('AZURE_DEVOPS_LOGIN', '{"refresh":"r"}');

    const reopened = await openSecrets({ dir, cipher });
    await reopened.set('AZURE_DEVOPS_PAT', 'pat-qualquer');

    const again = await openSecrets({ dir, cipher });
    expect(again.get('AZURE_DEVOPS_LOGIN')).toBe('{"refresh":"r"}');
    expect(again.get('AZURE_DEVOPS_PAT')).toBe('pat-qualquer');
  });

  it('um login renovável longo cabe', async () => {
    const long = JSON.stringify({ refresh: 'x'.repeat(12_000), account: 'joao@exemplo.com' });
    const first = await openSecrets({ dir, cipher });
    await first.keep('AZURE_DEVOPS_LOGIN', long);
    expect((await openSecrets({ dir, cipher })).get('AZURE_DEVOPS_LOGIN')).toBe(long);
  });

  it('um nome que não é segredo nem login do app continua fora', async () => {
    const first = await openSecrets({ dir, cipher });
    await first.keep('AZURE_DEVOPS_LOGIN', '{"refresh":"r"}');
    const file = join(dir, 'segredos.json');
    const parsed = JSON.parse(await readFile(file, 'utf8')) as { secrets: Record<string, string> };
    parsed.secrets['QUALQUER_COISA'] = cipher.encrypt('x').toString('base64');
    await (await import('node:fs/promises')).writeFile(file, JSON.stringify(parsed));

    const reopened = await openSecrets({ dir, cipher });
    expect(reopened.names().sort()).toEqual(['AZURE_DEVOPS_LOGIN']);
  });
});
