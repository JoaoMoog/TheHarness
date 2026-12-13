import { createCipheriv, randomBytes } from 'node:crypto';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { AiService, DatabaseService, Services } from '@shared/application/ports';
import type { DatabaseConnection, DatabaseDraft } from '@shared/domain/databases/model';
import { DatabaseError, agentsCanRead, databasePasswordName, isDatabasePasswordName } from '@shared/domain/databases/model';
import { checkReadOnlySql, isRowQuery, maskSql } from '@shared/domain/databases/sql-guard';
import { alreadyHere, draftFromDbeaver, environmentOf, flavorOf, readDbeaverSources, readJdbcUrl } from '@shared/domain/databases/dbeaver';
import { applyDraft, databaseId, draftProblems, logQuery } from '@shared/domain/databases/rules';
import { questionOf, readDataAnalysisAnswer } from '@shared/domain/databases/analysis';
import { databaseActions, databaseMessage, withDatabasePassword } from '@shared/application/databases/databases';
import { migrate, toPersisted, toSnapshot } from '@shared/application/persisted';
import { interruptAll } from '@shared/domain/connections/connected-state';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { pretendAnalysis, pretendDatabaseService } from '@shared/adapters/sample/databases';
import { createDatabaseService } from '../../src/main/adapters/databases/databases';
import { databaseTools } from '../../src/main/adapters/databases/agent-tools';
import { decryptDbeaverCredentials, dbeaverWorkspaces, scanDbeaver } from '../../src/main/adapters/databases/dbeaver';
import { rdsAuthToken, regionOfHost } from '../../src/main/adapters/databases/aws-iam';
import { cellOf, problemOf } from '../../src/main/adapters/databases/drivers';

const NOW = new Date('2026-12-12T11:00:00.000Z');

const database = (extra: Partial<DatabaseConnection> = {}): DatabaseConnection => ({
  id: 'pagamentos-hml',
  name: 'Pagamentos — homologação',
  flavor: 'aurora-mysql',
  host: 'pag.cluster-abc.sa-east-1.rds.amazonaws.com',
  port: 3306,
  database: 'pagamentos',
  user: 'leitura',
  auth: 'password',
  ssl: 'require',
  environment: 'hml',
  agents: true,
  passwordKept: true,
  maxRows: 200,
  timeoutSeconds: 20,
  ...extra,
});

const draft = (extra: Partial<DatabaseDraft> = {}): DatabaseDraft => {
  const { id: _id, passwordKept: _kept, checked: _checked, productionOkAt: _ok, ...rest } = database();
  return { ...rest, ...extra };
};

describe('a conferência de SQL só de leitura', () => {
  const ok = (sql: string, engine: 'mysql' | 'postgres' = 'mysql') => checkReadOnlySql(sql, engine);

  it('aceita leituras e tira o ponto e vírgula do fim', () => {
    expect(ok('SELECT * FROM boletos WHERE status = "pago";')).toEqual({ ok: true, sql: 'SELECT * FROM boletos WHERE status = "pago"' });
    expect(ok('with x as (select 1) select * from x').ok).toBe(true);
    expect(ok('SHOW TABLES').ok).toBe(true);
    expect(ok('describe boletos').ok).toBe(true);
    expect(ok('EXPLAIN SELECT 1').ok).toBe(true);
    expect(ok('(select 1) union (select 2)').ok).toBe(true);
  });

  it('não se engana com palavras de escrita dentro de textos, nomes e comentários', () => {
    expect(ok("SELECT 'delete from x; drop table y' AS nota").ok).toBe(true);
    expect(ok('SELECT `update` FROM t').ok).toBe(true);
    expect(ok('SELECT "insert" FROM t', 'postgres').ok).toBe(true);
    expect(ok('SELECT 1 -- delete tudo').ok).toBe(true);
    expect(ok('SELECT 1 /* drop table x */').ok).toBe(true);
    expect(ok('SELECT $$ drop table x; $$', 'postgres').ok).toBe(true);
    expect(ok("SELECT updated_at, created_by FROM t").ok).toBe(true);
  });

  it('recusa escritas, várias instruções, INTO, travas e funções perigosas', () => {
    expect(ok('')).toMatchObject({ ok: false, refusal: 'empty' });
    expect(ok('  ;  ')).toMatchObject({ ok: false, refusal: 'empty' });
    expect(ok('DELETE FROM boletos')).toMatchObject({ ok: false, refusal: 'not-a-read', word: 'delete' });
    expect(ok('SELECT 1; DROP TABLE boletos')).toMatchObject({ ok: false, refusal: 'many-statements' });
    expect(ok('WITH x AS (DELETE FROM t RETURNING *) SELECT * FROM x', 'postgres')).toMatchObject({ ok: false, refusal: 'writes', word: 'delete' });
    expect(ok('SELECT * INTO OUTFILE "/tmp/x" FROM t')).toMatchObject({ ok: false, refusal: 'into' });
    expect(ok('SELECT * INTO copia FROM t', 'postgres')).toMatchObject({ ok: false, refusal: 'into' });
    expect(ok('SELECT * FROM t FOR UPDATE')).toMatchObject({ ok: false });
    expect(ok('SELECT * FROM t FOR SHARE', 'postgres')).toMatchObject({ ok: false, refusal: 'locks' });
    expect(ok('SELECT * FROM t LOCK IN SHARE MODE')).toMatchObject({ ok: false, refusal: 'locks' });
    expect(ok('SELECT SLEEP(100)')).toMatchObject({ ok: false, refusal: 'function', word: 'sleep' });
    expect(ok('select pg_sleep (5)', 'postgres')).toMatchObject({ ok: false, refusal: 'function', word: 'pg_sleep' });
    expect(ok("SELECT load_file('/etc/passwd')")).toMatchObject({ ok: false, refusal: 'function' });
    expect(ok("select nextval('seq')", 'postgres')).toMatchObject({ ok: false, refusal: 'function' });
    expect(ok('EXPLAIN ANALYZE SELECT 1', 'postgres')).toMatchObject({ ok: false, refusal: 'explain-analyze' });
    expect(ok('SELECT 1 /*! ; DROP TABLE t */')).toMatchObject({ ok: false, refusal: 'hidden-code' });
    expect(ok("SELECT 'sem fim")).toMatchObject({ ok: false, refusal: 'unclosed' });
    expect(ok(`SELECT '${'x'.repeat(20_001)}'`)).toMatchObject({ ok: false, refusal: 'too-long' });
  });

  it('no MySQL, "--" só é comentário com um espaço depois', () => {
    // "1--1" é 1 menos -1: não é comentário, e o "; drop" que vem depois conta.
    expect(ok('SELECT 1--1; DROP TABLE t')).toMatchObject({ ok: false, refusal: 'many-statements' });
    expect(ok('SELECT 1 --\nFROM dual').ok).toBe(true);
    // No MySQL a barra invertida escapa a aspa (o driver tira NO_BACKSLASH_ESCAPES): é um texto só.
    expect(ok("SELECT 'a\\' ; DROP TABLE t; -- '").ok).toBe(true);
    // No PostgreSQL não escapa: a aspa fecha o texto e o "; DROP" conta.
    expect(ok("SELECT 'a\\' ; DROP TABLE t; -- '", 'postgres')).toMatchObject({ ok: false, refusal: 'many-statements' });
  });

  it('marca o que dá para cortar por linhas', () => {
    expect(isRowQuery('select 1', 'mysql')).toBe(true);
    expect(isRowQuery(' (with x as (select 1) select * from x)', 'postgres')).toBe(true);
    expect(isRowQuery('SHOW TABLES', 'mysql')).toBe(false);
    expect(maskSql("select 'x' -- y", 'mysql')?.masked).not.toContain('x');
  });
});

describe('as regras dos bancos', () => {
  it('reconhece o nome da senha de um banco no cofre', () => {
    expect(databasePasswordName('pag-hml')).toBe('BANCO_SENHA__pag-hml');
    expect(isDatabasePasswordName('BANCO_SENHA__pag-hml')).toBe(true);
    expect(isDatabasePasswordName('BANCO_SENHA__../x')).toBe(false);
    expect(isDatabasePasswordName('AZURE_PAT')).toBe(false);
  });

  it('só libera para os agentes com senha guardada e, em produção, com o ok da pessoa', () => {
    expect(agentsCanRead(database())).toBe(true);
    expect(agentsCanRead(database({ agents: false }))).toBe(false);
    expect(agentsCanRead(database({ passwordKept: false }))).toBe(false);
    expect(agentsCanRead(database({ passwordKept: false, auth: 'aws-iam' }))).toBe(true);
    expect(agentsCanRead(database({ environment: 'prod' }))).toBe(false);
    expect(agentsCanRead(database({ environment: 'prod', productionOkAt: NOW.toISOString() }))).toBe(true);
  });

  it('confere o rascunho', () => {
    expect(draftProblems(draft())).toEqual([]);
    expect(draftProblems(draft({ name: ' ', host: 'tem espaço', port: 0, user: '', maxRows: 9999, timeoutSeconds: 0 }))).toEqual(['name', 'host', 'port', 'user', 'rows', 'timeout']);
    expect(draftProblems(draft({ auth: 'aws-iam', flavor: 'mysql', host: 'banco.interno', ssl: 'off' }))).toEqual(['iam-not-aurora', 'iam-ssl']);
    expect(draftProblems(draft({ environment: 'prod' }))).toEqual(['production-ok']);
    expect(draftProblems(draft({ environment: 'prod', productionOk: true }))).toEqual([]);
    expect(draftProblems(draft({ environment: 'prod', agents: false }))).toEqual([]);
    expect(draftProblems(draft({ environment: 'prod' }), database({ environment: 'prod', productionOkAt: 'antes' }))).toEqual([]);
  });

  it('cria ids curtos e únicos', () => {
    expect(databaseId('Pagamentos — Homologação', new Set())).toBe('pagamentos-homologacao');
    expect(databaseId('Pagamentos — Homologação', new Set(['pagamentos-homologacao']))).toBe('pagamentos-homologacao-2');
    expect(databaseId('!!!', new Set())).toBe('banco');
  });

  it('guarda, e esquece o último teste quando o endereço muda', () => {
    const checked = { at: NOW.toISOString(), ok: true };
    const added = applyDraft([], draft({ name: 'Novo' }), NOW.toISOString());
    expect(added.id).toBe('novo');
    expect(added.databases[0]).toMatchObject({ id: 'novo', passwordKept: false });
    const existing = [database({ checked })];
    expect(applyDraft(existing, { ...draft(), id: 'pagamentos-hml', name: 'Outro nome' }, 'x').databases[0]).toMatchObject({ name: 'Outro nome', checked, passwordKept: true });
    expect(applyDraft(existing, { ...draft(), id: 'pagamentos-hml', host: 'outro.host' }, 'x').databases[0]?.checked).toBeUndefined();
    const prod = applyDraft(existing, { ...draft(), id: 'pagamentos-hml', environment: 'prod', productionOk: true }, 'agora').databases[0];
    expect(prod?.productionOkAt).toBe('agora');
    expect(applyDraft([prod!], { ...draft(), id: 'pagamentos-hml', environment: 'hml' }, 'x').databases[0]?.productionOkAt).toBeUndefined();
  });

  it('o registro guarda as mais novas, até 300', () => {
    const entry = (n: number) => ({ id: `q${n}`, at: 'x', databaseId: 'a', databaseName: 'A', environment: 'dev' as const, by: 'you' as const, sql: 'select 1' });
    let log = logQuery(undefined, entry(0));
    for (let n = 1; n < 310; n++) log = logQuery(log, entry(n));
    expect(log).toHaveLength(300);
    expect(log[0]?.id).toBe('q309');
  });
});

describe('o DBeaver', () => {
  const KEY = Buffer.from('babb4a9f774ab853c96c2d653dfe544a', 'hex');
  const encrypt = (value: unknown): Buffer => {
    const iv = randomBytes(16);
    const cipher = createCipheriv('aes-128-cbc', KEY, iv);
    return Buffer.concat([iv, cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  };
  const sources = {
    connections: {
      'mysql8-1': {
        provider: 'mysql',
        driver: 'mysql8',
        name: 'Pagamentos PROD',
        configuration: { host: 'pag.cluster-ro-abc.sa-east-1.rds.amazonaws.com', port: '3306', database: 'pagamentos', type: 'prod', handlers: { ssl: { enabled: true } } },
      },
      'postgres-1': { provider: 'postgresql', driver: 'postgres-jdbc', name: 'Portal dev', configuration: { url: 'jdbc:postgresql://portal.local:5433/portal?sslmode=require', user: 'eu' } },
      'mariadb-1': { provider: 'mysql', driver: 'mariaDB', name: 'Legado', configuration: { host: 'legado', handlers: { ssh_tunnel: { enabled: true } } } },
      'oracle-1': { provider: 'oracle', driver: 'oracle_thin', name: 'Oracle', configuration: { host: 'ora' } },
      semHost: { provider: 'mysql', configuration: {} },
    },
  };
  const credentials = { 'mysql8-1': { '#connection': { user: 'leitura', password: 's3nh@' } } };

  it('entende o tipo, o JDBC e o ambiente', () => {
    expect(flavorOf('mysql', 'mysql8', 'x.cluster-abc.sa-east-1.rds.amazonaws.com')).toBe('aurora-mysql');
    expect(flavorOf('mysql', 'mariaDB', 'x')).toBe('mariadb');
    expect(flavorOf('postgresql', 'postgres-jdbc', 'x')).toBe('postgres');
    expect(flavorOf('oracle', 'oracle_thin', 'x')).toBeUndefined();
    expect(readJdbcUrl('jdbc:mysql://banco:3307/app?useSSL=true')).toEqual({ host: 'banco', port: 3307, database: 'app' });
    expect(environmentOf('prod', 'x')).toBe('prod');
    expect(environmentOf('', 'Pagamentos HML')).toBe('hml');
  });

  it('lê as conexões com a senha, e o rascunho começa com os agentes desligados', () => {
    const found = readDbeaverSources(sources, 'General', credentials);
    expect(found.map((each) => each.name)).toEqual(['Legado', 'Oracle', 'Pagamentos PROD', 'Portal dev']);
    const prod = found.find((each) => each.dbeaverId === 'mysql8-1')!;
    expect(prod).toMatchObject({ flavor: 'aurora-mysql', port: 3306, user: 'leitura', password: 's3nh@', hasPassword: true, environment: 'prod', ssl: true });
    expect(found.find((each) => each.dbeaverId === 'postgres-1')).toMatchObject({ flavor: 'postgres', host: 'portal.local', port: 5433, database: 'portal', ssl: true, hasPassword: false });
    // Um túnel sem servidor no DBeaver não dá para usar: fica de fora do "Trazer".
    expect(found.find((each) => each.dbeaverId === 'mariadb-1')?.ssh).toMatchObject({ unsupported: 'incomplete' });
    expect(draftFromDbeaver(found.find((each) => each.dbeaverId === 'mariadb-1')!)).toBeNull();
    expect(draftFromDbeaver(prod)).toMatchObject({ agents: false, from: 'dbeaver', environment: 'prod', ssl: 'require', auth: 'password' });
    expect(draftFromDbeaver(found.find((each) => each.dbeaverId === 'oracle-1')!)).toBeNull();
    expect(alreadyHere(prod, [database({ host: prod.host.toUpperCase(), port: 3306, database: 'pagamentos', user: 'leitura' })])).toBeDefined();
  });

  it('lê o túnel SSH do DBeaver (servidor, usuário, senha ou chave) e recusa o que o Maestro não sabe abrir', () => {
    const tunnels = {
      connections: {
        'mysql8-t': {
          provider: 'mysql',
          driver: 'mysql8',
          name: 'Cadastro HML',
          configuration: { host: '10.0.3.14', port: '3306', database: 'cadastro', handlers: { ssh_tunnel: { type: 'TUNNEL', enabled: true, 'save-password': true, properties: { host: 'bastion.empresa.com.br', port: 2222, authType: 'PASSWORD' } } } },
        },
        'postgres-k': {
          provider: 'postgresql',
          driver: 'postgres-jdbc',
          name: 'Relatórios',
          configuration: { host: '10.0.9.20', handlers: { ssh_tunnel: { enabled: true, properties: { host: 'bastion2', authType: 'PUBLIC_KEY', keyPath: 'C:\\Users\\eu\\.ssh\\id_ed25519', user: 'ops' } } } },
        },
        'mysql8-a': { provider: 'mysql', driver: 'mysql8', name: 'Agente', configuration: { host: 'x', handlers: { ssh_tunnel: { enabled: true, properties: { host: 'b', authType: 'AGENT', user: 'eu' } } } } },
        'mysql8-j': { provider: 'mysql', driver: 'mysql8', name: 'Salto', configuration: { host: 'y', handlers: { ssh_tunnel: { enabled: true, properties: { host: 'b', user: 'eu', authType: 'PASSWORD', jumpServerEnabled: true } } } } },
      },
    };
    const kept = { 'mysql8-t': { '#connection': { user: 'leitura', password: 'db' }, 'network/ssh_tunnel': { user: 'ec2-user', password: 'ssh-pass' } } };
    const found = readDbeaverSources(tunnels, 'General', kept);
    const byId = (id: string) => found.find((each) => each.dbeaverId === id)!;
    expect(byId('mysql8-t')).toMatchObject({ sshSecret: 'ssh-pass', ssh: { host: 'bastion.empresa.com.br', port: 2222, user: 'ec2-user', auth: 'password', hasSecret: true } });
    expect(byId('mysql8-t').ssh?.unsupported).toBeUndefined();
    expect(draftFromDbeaver(byId('mysql8-t'))).toMatchObject({ ssh: { host: 'bastion.empresa.com.br', port: 2222, user: 'ec2-user', auth: 'password' } });
    expect(byId('postgres-k').ssh).toMatchObject({ host: 'bastion2', port: 22, user: 'ops', auth: 'key', keyPath: 'C:\\Users\\eu\\.ssh\\id_ed25519', hasSecret: false });
    expect(byId('mysql8-a').ssh?.unsupported).toBe('agent');
    expect(byId('mysql8-j').ssh?.unsupported).toBe('jump');
    expect(draftFromDbeaver(byId('mysql8-j'))).toBeNull();
  });

  it('decifra o credentials-config.json do DBeaver', () => {
    expect(decryptDbeaverCredentials(encrypt(credentials))).toEqual(credentials);
    expect(decryptDbeaverCredentials(Buffer.alloc(4))).toEqual({});
  });

  it('acha as pastas do DBeaver em cada sistema', () => {
    expect(dbeaverWorkspaces({ APPDATA: 'C:\\Users\\eu\\AppData\\Roaming' }, 'C:\\Users\\eu', 'win32')[0]).toContain('DBeaverData');
    expect(dbeaverWorkspaces({}, '/Users/eu', 'darwin')).toEqual(['/Users/eu/Library/DBeaverData/workspace6']);
    expect(dbeaverWorkspaces({}, '/home/eu', 'linux')).toEqual(['/home/eu/.local/share/DBeaverData/workspace6']);
  });

  let folder = '';
  afterEach(async () => {
    if (folder) await rm(folder, { recursive: true, force: true });
    folder = '';
  });

  it('a senha vai do DBeaver direto ao cofre, sem passar pela tela', async () => {
    folder = await mkdtemp(join(tmpdir(), 'dbeaver-'));
    const config = join(folder, 'General', '.dbeaver');
    await mkdir(config, { recursive: true });
    await writeFile(join(config, 'data-sources.json'), JSON.stringify(sources));
    await writeFile(join(config, 'credentials-config.json'), encrypt(credentials));
    const scan = await scanDbeaver([folder]);
    expect(scan.found.find((each) => each.dbeaverId === 'mysql8-1')?.password).toBe('s3nh@');

    const kept = new Map<string, string | null>();
    const service = createDatabaseService({ secret: () => undefined, keepSecret: async (name, value) => void kept.set(name, value), dbeaverWorkspaces: [folder] });
    const read = await service.readDbeaver();
    expect(JSON.stringify(read)).not.toContain('s3nh@');
    expect(await service.adoptDbeaverPassword({ dbeaverId: 'mysql8-1', project: 'General', databaseId: 'pagamentos-prod' })).toBe(true);
    expect(kept.get('BANCO_SENHA__pagamentos-prod')).toBe('s3nh@');
    expect(await service.adoptDbeaverPassword({ dbeaverId: 'postgres-1', project: 'General', databaseId: 'portal' })).toBe(false);
    await service.forgetPassword('pagamentos-prod');
    expect(kept.get('BANCO_SENHA__pagamentos-prod')).toBeNull();
  });
});

describe('o serviço de banco', () => {
  it('recusa o que não é leitura antes de abrir a conexão', async () => {
    const secret = vi.fn(() => 'x');
    const service = createDatabaseService({ secret, keepSecret: async () => undefined });
    await expect(service.query({ database: database(), sql: 'DROP TABLE boletos' })).rejects.toMatchObject({ kind: 'refused' });
    expect(secret).not.toHaveBeenCalled();
  });

  it('assina o token do IAM para o RDS', async () => {
    expect(regionOfHost('pag.cluster-abc.sa-east-1.rds.amazonaws.com')).toBe('sa-east-1');
    expect(regionOfHost('banco.interno')).toBeUndefined();
    const token = await rdsAuthToken({ host: 'pag.cluster-abc.sa-east-1.rds.amazonaws.com', port: 3306, user: 'leitura', region: 'sa-east-1', credentials: { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'segredo' }, now: NOW });
    expect(token.startsWith('pag.cluster-abc.sa-east-1.rds.amazonaws.com:3306/?')).toBe(true);
    expect(token).toContain('Action=connect');
    expect(token).toContain('DBUser=leitura');
    expect(token).toContain('X-Amz-Expires=900');
    expect(token).toContain('X-Amz-Signature=');
    expect(token).toContain('sa-east-1%2Frds-db%2Faws4_request');
  });

  it('traduz os erros dos drivers sem mostrar a senha', () => {
    expect(problemOf(Object.assign(new Error('Access denied for user'), { code: 'ER_ACCESS_DENIED_ERROR' })).kind).toBe('auth');
    expect(problemOf(Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })).kind).toBe('offline');
    expect(problemOf(new Error('a senha s3nh@ não serve'), 's3nh@').detail ?? '').not.toContain('s3nh@');
    expect(cellOf(new Date('2026-01-01T00:00:00Z'))).toBe('2026-01-01T00:00:00.000Z');
    expect(cellOf(10n)).toBe('10');
    expect(cellOf(null)).toBeNull();
  });
});

describe('as ferramentas de banco dos agentes', () => {
  const fakeService = (): DatabaseService => ({
    test: vi.fn(),
    query: vi.fn(async () => ({ columns: ['total'], rows: [[3]], truncated: false, ms: 12 })),
    tables: vi.fn(async () => [{ schema: 'pagamentos', name: 'boletos' }]),
    columns: vi.fn(async () => []),
    readDbeaver: vi.fn(),
    adoptDbeaverPassword: vi.fn(),
    forgetPassword: vi.fn(),
  }) as unknown as DatabaseService;

  it('só mostra os bancos liberados e guarda cada consulta no registro', async () => {
    const record = vi.fn();
    const service = fakeService();
    const tools = databaseTools({ service, record, taskId: 't1', databases: () => [database(), database({ id: 'prod', environment: 'prod' }), database({ id: 'off', agents: false })] });
    expect(tools.map((tool) => tool.name)).toEqual(['banco_listar', 'banco_tabelas', 'banco_colunas', 'banco_consultar']);
    const listed = JSON.parse((await tools[0]!.run({})).text) as Array<{ banco: string }>;
    expect(listed.map((each) => each.banco)).toEqual(['pagamentos-hml']);

    const ran = await tools[3]!.run({ banco: 'pagamentos-hml', sql: 'select count(*) from boletos', motivo: 'quantos boletos' });
    expect(ran.isError).toBe(false);
    expect(JSON.parse(ran.text)).toMatchObject({ colunas: ['total'], linhas: [[3]] });
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ by: 'agent', taskId: 't1', rows: 1, why: 'quantos boletos', databaseId: 'pagamentos-hml' }));

    const blocked = await tools[3]!.run({ banco: 'prod', sql: 'select 1', motivo: 'x' });
    expect(blocked.isError).toBe(true);
    expect(service.query).toHaveBeenCalledTimes(1);

    vi.mocked(service.query).mockRejectedValueOnce(new DatabaseError('refused', 'Só leitura.'));
    const refused = await tools[3]!.run({ banco: 'pagamentos-hml', sql: 'delete from boletos', motivo: 'x' });
    expect(refused).toEqual({ text: 'Só leitura.', isError: true });
    expect(record).toHaveBeenLastCalledWith(expect.objectContaining({ problem: 'Só leitura.' }));
  });

  it('sem banco liberado, nenhuma ferramenta; com "only", só os escolhidos', () => {
    expect(databaseTools({ service: fakeService(), record: vi.fn(), databases: () => [database({ agents: false })] })).toEqual([]);
    expect(databaseTools({ service: fakeService(), record: vi.fn(), databases: () => [database()], only: ['outro'] })).toEqual([]);
  });
});

describe('a análise com o banco', () => {
  it('lê a resposta da IA', () => {
    expect(readDataAnalysisAnswer('nada')).toBeNull();
    expect(readDataAnalysisAnswer({ answer: '' })).toBeNull();
    const answer = readDataAnalysisAnswer(JSON.stringify({ answer: 'São 3 boletos.', findings: ['a', '', 'b'], queries: [{ database: 'hml', sql: 'select 1', showed: '1' }, { sql: '' }], confidence: 'alta?' }));
    expect(answer).toMatchObject({ answer: 'São 3 boletos.', findings: ['a', 'b'], queries: [{ database: 'hml', sql: 'select 1', showed: '1' }], confidence: 'medium', caveats: [], next: [] });
    expect(questionOf({ title: 'Boleto duplicado', summary: '', acceptance: ['não duplicar'] })).toBe('Boleto duplicado\n- não duplicar');
  });
});

function host(extra: Partial<Services> = {}) {
  let snapshot: Snapshot = { ...buildSampleSnapshot(NOW), databases: [database(), database({ id: 'prod', name: 'Produção', environment: 'prod' })], databaseLog: [] };
  let id = 0;
  const services: Services = { databases: pretendDatabaseService(0), ...extra };
  return {
    read: () => snapshot,
    write: (next: Snapshot) => {
      snapshot = next;
    },
    context: () => ({ now: NOW.toISOString(), newId: (prefix: string) => `${prefix}-${++id}` }),
    services,
    progressEveryMs: 0,
  };
}

describe('os bancos no motor', () => {
  it('guarda, testa, consulta e remove', async () => {
    const h = host();
    const actions = databaseActions(h);
    await expect(actions.saveDatabase(draft({ name: '' }))).rejects.toThrow();
    const saved = await actions.saveDatabase(draft({ name: 'Portal dev', environment: 'dev' }));
    expect(h.read().databases?.find((each) => each.id === saved)).toMatchObject({ name: 'Portal dev', passwordKept: false });

    await actions.testDatabase('pagamentos-hml');
    expect(h.read().databases?.find((each) => each.id === 'pagamentos-hml')?.checked).toMatchObject({ ok: true, at: NOW.toISOString() });

    const result = await actions.runDatabaseQuery('pagamentos-hml', 'select * from boletos');
    expect(result.rows.length).toBeGreaterThan(0);
    expect(h.read().databaseLog?.[0]).toMatchObject({ by: 'you', databaseId: 'pagamentos-hml', rows: result.rows.length });

    await expect(actions.runDatabaseQuery('pagamentos-hml', 'drop table boletos')).rejects.toThrow();
    expect(h.read().databaseLog?.[0]?.problem).toBeTruthy();

    await actions.removeDatabase(saved);
    expect(h.read().databases?.some((each) => each.id === saved)).toBe(false);
  });

  it('uma consulta de agente vai também para "O que o Maestro fez"', () => {
    const h = host();
    const actions = databaseActions(h);
    const before = h.read().doneForYou?.length ?? 0;
    actions.recordDatabaseQuery({ databaseId: 'pagamentos-hml', databaseName: 'Pagamentos', environment: 'hml', by: 'agent', sql: 'select 1', rows: 4, taskId: 't' });
    expect(h.read().databaseLog?.[0]).toMatchObject({ id: 'cq-1', by: 'agent' });
    expect((h.read().doneForYou?.length ?? 0) - before).toBe(1);
    actions.recordDatabaseQuery({ databaseId: 'pagamentos-hml', databaseName: 'Pagamentos', environment: 'hml', by: 'you', sql: 'select 1' });
    expect((h.read().doneForYou?.length ?? 0) - before).toBe(1);
  });

  it('a senha guardada no cofre marca o banco, sem o valor', () => {
    const snapshot = { ...buildSampleSnapshot(NOW), databases: [database({ passwordKept: false })] };
    expect(withDatabasePassword(snapshot, 'BANCO_SENHA__pagamentos-hml', true).databases?.[0]?.passwordKept).toBe(true);
    expect(withDatabasePassword(snapshot, 'AZURE_PAT', true)).toBe(snapshot);
    expect(databaseMessage(new DatabaseError('refused', 'Recusada.'))).toBe('Recusada.');
  });

  it('analisa só nos bancos liberados e guarda a resposta na tarefa', async () => {
    const analyzeData = vi.fn(async (_input: { databases: Array<{ id: string }> }) => ({ ...pretendAnalysis('Pagamentos'), credits: 2, model: 'auto' }));
    const ai = { analyzeData } as unknown as AiService;
    const h = host({ ai });
    const actions = databaseActions(h);
    const taskId = h.read().tasks[0]!.id;
    const run = actions.beginAnalysis(taskId, { question: 'Quantos boletos duplicados?', databaseIds: ['pagamentos-hml', 'prod'] });
    expect(h.read().tasks[0]?.dataAnalysis?.status).toBe('running');
    await run.done;
    expect(analyzeData.mock.calls[0]?.[0].databases.map((each) => each.id)).toEqual(['pagamentos-hml']);
    expect(h.read().tasks[0]?.dataAnalysis).toMatchObject({ status: 'done', credits: 2, databaseIds: ['pagamentos-hml'] });

    const none = actions.beginAnalysis(taskId, { question: 'x', databaseIds: ['prod'] });
    await none.done;
    expect(h.read().tasks[0]?.dataAnalysis).toMatchObject({ status: 'failed', problem: 'no-database' });
  });

  it('parar a análise a deixa cancelada', async () => {
    const analyzeData = vi.fn(
      (_input: unknown, _progress: unknown, signal: AbortSignal) =>
        new Promise((_, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))),
    );
    const ai = { analyzeData } as unknown as AiService;
    const h = host({ ai });
    const actions = databaseActions(h);
    const taskId = h.read().tasks[0]!.id;
    const run = actions.beginAnalysis(taskId, { question: 'x', databaseIds: ['pagamentos-hml'] });
    await actions.stopDataAnalysis(taskId);
    await run.done;
    expect(h.read().tasks[0]?.dataAnalysis?.status).toBe('cancelled');
  });
});

describe('os bancos guardados', () => {
  it('voltam iguais, com a análise sem as linhas do banco e com a senha pelo cofre', () => {
    const sample = buildSampleSnapshot(NOW);
    const snapshot: Snapshot = {
      ...sample,
      databases: [database(), database({ id: 'sem-senha', passwordKept: true })],
      databaseLog: [{ id: 'q1', at: 'x', databaseId: 'pagamentos-hml', databaseName: 'P', environment: 'hml', by: 'agent', sql: 'select 1', rows: 1 }],
      tasks: sample.tasks.map((task, index) =>
        index === 0
          ? {
              ...task,
              dataAnalysis: {
                runId: 'r',
                status: 'done' as const,
                startedAt: 'x',
                finishedAt: 'y',
                question: 'Quantos pedidos ficaram presos?',
                databaseIds: ['pagamentos-hml'],
                answer: 'São poucos pedidos presos, todos do PIX noturno.',
                findings: ['Pedido 991 de Maria Souza, CPF 123.456.789-00, preso desde 02/12'],
                queries: [{ database: 'Pagamentos', sql: 'select id from pedidos where status = 3', showed: '12 linhas: 991, 992, 993' }],
                caveats: ['Só homologação.'],
                confidence: 'high' as const,
                credits: 3,
              },
            }
          : task,
      ),
    };
    const persisted = JSON.parse(JSON.stringify(toPersisted(snapshot)));
    // O que o banco devolveu não vai para o disco; a conclusão e o SQL vão.
    const written = JSON.stringify(persisted);
    expect(written).not.toContain('Maria Souza');
    expect(written).not.toContain('991, 992');
    const kept = migrate(persisted).tasks[0]!.dataAnalysis;
    expect(kept).toMatchObject({ status: 'done', answer: 'São poucos pedidos presos, todos do PIX noturno.', caveats: ['Só homologação.'], trimmed: true, credits: 3 });
    expect(kept?.findings).toBeUndefined();
    expect(kept?.queries).toEqual([{ database: 'Pagamentos', sql: 'select id from pedidos where status = 3', showed: '' }]);
    // Uma análise que ficou "rodando" quando o app fechou volta como interrompida.
    const running = toPersisted({ ...snapshot, tasks: snapshot.tasks.map((task, index) => (index === 0 ? { ...task, dataAnalysis: { runId: 'r2', status: 'running' as const, startedAt: 'x', question: 'q', databaseIds: [] } } : task)) });
    const reopened = interruptAll(toSnapshot(migrate(JSON.parse(JSON.stringify(running))), [], new Set(), NOW, []), { now: 'z', newId: () => 'n' });
    expect(reopened.tasks[0]!.dataAnalysis).toMatchObject({ status: 'interrupted', question: 'q' });
    const back = toSnapshot(migrate(persisted), [], new Set(), NOW, ['BANCO_SENHA__pagamentos-hml']);
    expect(back.databases?.map((each) => [each.id, each.passwordKept])).toEqual([
      ['pagamentos-hml', true],
      ['sem-senha', false],
    ]);
    expect(back.databaseLog).toHaveLength(1);
  });
});
