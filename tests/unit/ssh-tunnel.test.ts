import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { createDatabaseService } from '../../src/main/adapters/databases/databases';
import type { DatabaseConnection } from '@shared/domain/databases/model';
import { databasePasswordName, databaseSshSecretName } from '@shared/domain/databases/model';
// @ts-expect-error: módulo de teste em JavaScript, sem tipos.
import { startFakeDatabase } from '../fixtures/fake-database.mjs';
// @ts-expect-error: módulo de teste em JavaScript, sem tipos.
import { startFakeSsh } from '../fixtures/fake-ssh.mjs';

/**
 * O túnel SSH de verdade (ssh2) até um PostgreSQL de verdade (PGlite), os dois
 * neste computador: o mesmo caminho que um banco atrás de um bastion. O banco
 * continua só de leitura pelo túnel, e o servidor SSH é conferido pela chave.
 */

interface Closable {
  close(): Promise<void>;
}
interface FakeDatabase extends Closable {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  count(table: string): Promise<number>;
}
interface FakeSsh extends Closable {
  host: string;
  port: number;
  user: string;
  password: string;
  clientKey: string;
  hostKey: string;
  forwarded: string[];
}

const open: Closable[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((each) => each.close()));
});
const folder = mkdtempSync(join(tmpdir(), 'maestro-ssh-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

async function started<T extends Closable>(fake: Promise<T>): Promise<T> {
  const value = await fake;
  open.push(value);
  return value;
}

function behind(db: FakeDatabase, ssh: FakeSsh, tunnel: Partial<NonNullable<DatabaseConnection['ssh']>> = {}): DatabaseConnection {
  return {
    id: 'pg-tunel',
    name: 'Boletos atrás do bastion',
    flavor: 'postgres',
    host: db.host,
    port: db.port,
    database: db.database,
    user: db.user,
    auth: 'password',
    ssl: 'off',
    environment: 'hml',
    agents: true,
    passwordKept: true,
    maxRows: 50,
    timeoutSeconds: 10,
    ssh: { host: ssh.host, port: ssh.port, user: ssh.user, auth: 'password', secretKept: true, ...tunnel },
  };
}

const kindOf = async (work: Promise<unknown>): Promise<string> => {
  try {
    await work;
    return 'ok';
  } catch (error) {
    return String((error as { kind?: string }).kind ?? (error as Error).message);
  }
};

describe('o túnel SSH até o banco', () => {
  it('entra pelo bastion com senha, guarda a impressão digital no teste e lê pelo túnel, sem escrever', async () => {
    const db = (await started(startFakeDatabase())) as FakeDatabase;
    const ssh = (await started(startFakeSsh())) as FakeSsh;
    const secrets: Record<string, string> = { [databasePasswordName('pg-tunel')]: db.password, [databaseSshSecretName('pg-tunel')]: ssh.password };
    const service = createDatabaseService({ secret: (name) => secrets[name], keepSecret: async () => undefined });

    const first = await service.test({ database: behind(db, ssh) });
    expect(first).toMatchObject({ tables: 2, canWrite: false, sshHostKey: ssh.hostKey });
    expect(ssh.forwarded).toContain(`${db.host}:${db.port}`);

    const database = behind(db, ssh, { hostKey: ssh.hostKey });
    const result = await service.query({ database, sql: "SELECT count(*) AS n FROM boletos WHERE status = 'erro'" });
    expect(result.rows).toEqual([['2']]);
    expect(await kindOf(service.query({ database, sql: 'DELETE FROM boletos' }))).toBe('refused');
    const sneaky = await service.query({ database, sql: "SELECT nextval('clientes_id_seq')" }).catch((error: unknown) => error);
    expect(String((sneaky as Error).message)).toMatch(/read-only|somente leitura|refused/i);
    expect(await db.count('boletos')).toBe(4);
    expect((await service.tables({ database })).map((table) => table.name).sort()).toEqual(['boletos', 'clientes']);
  });

  it('recusa um servidor SSH com outra chave antes de mandar a senha', async () => {
    const db = (await started(startFakeDatabase())) as FakeDatabase;
    const ssh = (await started(startFakeSsh())) as FakeSsh;
    const secrets: Record<string, string> = { [databasePasswordName('pg-tunel')]: db.password, [databaseSshSecretName('pg-tunel')]: ssh.password };
    const service = createDatabaseService({ secret: (name) => secrets[name], keepSecret: async () => undefined });
    const database = behind(db, ssh, { hostKey: 'SHA256:OutraChaveQueNaoEDesteServidorAAAAAAAAAAAAA' });
    expect(await kindOf(service.test({ database }))).toBe('ssh-host-key');
    expect(ssh.forwarded).toEqual([]);
  });

  it('diz "ssh" quando a senha do SSH está errada ou falta, sem mostrar a senha', async () => {
    const db = (await started(startFakeDatabase())) as FakeDatabase;
    const ssh = (await started(startFakeSsh())) as FakeSsh;
    const wrong = createDatabaseService({ secret: (name) => (name.startsWith('BANCO_SSH__') ? 'errada' : db.password), keepSecret: async () => undefined });
    const error = (await wrong.test({ database: behind(db, ssh) }).catch((thrown: unknown) => thrown)) as { kind: string; message: string };
    expect(error.kind).toBe('ssh');
    expect(error.message).not.toContain('errada');
    const none = createDatabaseService({ secret: (name) => (name.startsWith('BANCO_SSH__') ? undefined : db.password), keepSecret: async () => undefined });
    expect(await kindOf(none.test({ database: behind(db, ssh) }))).toBe('ssh');
  });

  it('entra com a chave privada lida do arquivo, com frase', async () => {
    const db = (await started(startFakeDatabase())) as FakeDatabase;
    const ssh = (await started(startFakeSsh({ passphrase: 'frase da chave' }))) as FakeSsh;
    const keyPath = join(folder, 'id_ed25519');
    writeFileSync(keyPath, ssh.clientKey);
    const secrets: Record<string, string> = { [databasePasswordName('pg-tunel')]: db.password, [databaseSshSecretName('pg-tunel')]: 'frase da chave' };
    const service = createDatabaseService({ secret: (name) => secrets[name], keepSecret: async () => undefined });
    const database = behind(db, ssh, { auth: 'key', keyPath });
    expect(await service.test({ database })).toMatchObject({ tables: 2, sshHostKey: ssh.hostKey });
    // Sem o arquivo da chave, um erro claro.
    expect(await kindOf(service.test({ database: behind(db, ssh, { auth: 'key', keyPath: join(folder, 'nao-existe') }) }))).toBe('ssh');
  });
});
