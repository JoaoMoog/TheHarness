import mysql from 'mysql2';
import type { Connection as MysqlConnection, ConnectionOptions, FieldPacket } from 'mysql2';
import pg from 'pg';
import type { DatabaseColumn, DatabaseConnection, DatabaseTable, DatabaseProblemKind, QueryResult } from '@shared/domain/databases/model';
import { DatabaseError, engineOf } from '@shared/domain/databases/model';
import { isRowQuery } from '@shared/domain/databases/sql-guard';
import { asSocket, openTunnel } from './ssh-tunnel';
import type { Tunnel, TunnelLogin } from './ssh-tunnel';

/**
 * Os drivers de verdade (mysql2 e pg), sempre só lendo. Cada pedido abre uma
 * conexão, faz o que tem de fazer numa transação só de leitura e fecha: nada
 * fica aberto entre uma consulta e outra, e uma conexão que travou não segura
 * o banco de ninguém.
 *
 * As travas, em camadas:
 * - o SQL já foi conferido (`domain/databases/sql-guard`) antes de chegar aqui;
 * - MySQL: `SET SESSION TRANSACTION READ ONLY` + `START TRANSACTION READ ONLY`,
 *   e MAX_EXECUTION_TIME (MariaDB: max_statement_time) para o tempo;
 * - PostgreSQL: `default_transaction_read_only=on` já na entrada, `BEGIN READ ONLY`
 *   e `statement_timeout`; as linhas vêm por um cursor, só até o limite;
 * - no fim, sempre ROLLBACK.
 */

/** Como entrar: a senha guardada ou o token da AWS, feito na hora. */
export type Password = () => Promise<string | undefined>;

export interface DriverOptions {
  /** Quanto espera para conectar. */
  connectMs?: number;
  /** Com túnel SSH: a senha (ou a frase da chave) e a chave privada, lidas na hora. */
  tunnel?: () => Promise<TunnelLogin>;
}

const CONNECT_MS = 10_000;
/** Um texto maior que isto numa célula é cortado: a IA não precisa de um JSON inteiro de 2 MB. */
const CELL_LIMIT = 2_000;

type Cell = string | number | boolean | null;

/** Um valor do banco como dá para mostrar e mandar para a IA. */
export function cellOf(value: unknown): Cell {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? String(value) : value.toISOString();
  if (Buffer.isBuffer(value)) return value.length <= 8 && value.length > 0 && value.every((byte) => byte <= 1) ? value.readUIntBE(0, Math.min(6, value.length)) : `<binário, ${value.length} bytes>`;
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text.length > CELL_LIMIT ? `${text.slice(0, CELL_LIMIT)}… (+${text.length - CELL_LIMIT})` : text;
}

/** Entende um erro do driver: o tipo (para a tela dizer o que fazer) e a mensagem, sem a senha. */
export function problemOf(error: unknown, password?: string): DatabaseError {
  if (error instanceof DatabaseError) return error;
  const raw = error as { code?: string; errno?: number; message?: string };
  const code = String(raw?.code ?? '');
  let message = String(raw?.message ?? error).slice(0, 400);
  if (password) message = message.split(password).join('***');
  let kind: DatabaseProblemKind = 'unexpected';
  if (['ER_ACCESS_DENIED_ERROR', 'ER_DBACCESS_DENIED_ERROR', '28P01', '28000', 'ER_NOT_SUPPORTED_AUTH_MODE'].includes(code)) kind = 'auth';
  else if (['ENOTFOUND', 'EAI_AGAIN'].includes(code)) kind = 'not-found';
  else if (['ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH', 'EPIPE', 'PROTOCOL_CONNECTION_LOST'].includes(code)) kind = 'offline';
  else if (['ETIMEDOUT', 'PROTOCOL_SEQUENCE_TIMEOUT', '57014', 'ER_QUERY_TIMEOUT', 'ER_STATEMENT_TIMEOUT'].includes(code) || raw?.errno === 3024 || raw?.errno === 1969 || /timeout|timed out|tempo/i.test(message)) kind = 'timeout';
  else if (/ssl|tls|certificate|self[- ]signed/i.test(message)) kind = 'ssl';
  else if (code === 'ER_BAD_DB_ERROR' || code === '3D000') kind = 'not-found';
  else if (/password authentication failed|access denied/i.test(message)) kind = 'auth';
  else if (code === '25006' || code === 'ER_CANT_EXECUTE_IN_READ_ONLY_TRANSACTION' || raw?.errno === 1792) {
    // O banco recusou uma escrita: a transação só de leitura fez o trabalho dela.
    return new DatabaseError('refused', 'O banco recusou: a consulta tentou escrever, e o Maestro só lê.');
  }
  return new DatabaseError(kind, message);
}

const sslOf = (database: DatabaseConnection): false | { rejectUnauthorized: boolean } =>
  database.ssl === 'off' ? false : { rejectUnauthorized: database.ssl === 'verify' };

/* ------------------------------------------------------------------ MySQL */

function mysqlOptions(database: DatabaseConnection, password: string | undefined, options: DriverOptions, tunnel?: Tunnel): ConnectionOptions {
  const ssl = sslOf(database);
  return {
    // Pelo túnel: o driver fala pelo canal do SSH (e o certificado continua conferido pelo nome do banco).
    ...(tunnel ? { stream: tunnel.stream } : {}),
    host: database.host,
    port: database.port,
    user: database.user,
    ...(password !== undefined ? { password } : {}),
    ...(database.database ? { database: database.database } : {}),
    ...(ssl ? { ssl } : {}),
    connectTimeout: options.connectMs ?? CONNECT_MS,
    multipleStatements: false,
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
    rowsAsArray: true,
    // O token da AWS vai como texto (por isso só com SSL): é o que o RDS pede para o login pelo IAM.
    ...(database.auth === 'aws-iam' ? { authPlugins: { mysql_clear_password: () => () => Buffer.from(`${password ?? ''}\0`) } } : {}),
  };
}

function mysqlRun(connection: MysqlConnection, sql: string, values: unknown[] = []): Promise<{ rows: unknown[][]; fields: FieldPacket[] }> {
  return new Promise((resolve, reject) => {
    connection.query({ sql, values, rowsAsArray: true }, (error, rows, fields) => {
      if (error) reject(error);
      else resolve({ rows: Array.isArray(rows) ? (rows as unknown[][]) : [], fields: (fields as FieldPacket[] | undefined) ?? [] });
    });
  });
}

async function mysqlOpen(database: DatabaseConnection, password: string | undefined, options: DriverOptions, timeoutMs: number, tunnel?: Tunnel): Promise<MysqlConnection> {
  const connection = mysql.createConnection(mysqlOptions(database, password, options, tunnel));
  await new Promise<void>((resolve, reject) => connection.connect((error) => (error ? reject(error) : resolve())));
  connection.on('error', () => undefined);
  // Textos com contrabarra como o padrão do MySQL (a conferência do SQL conta com isso).
  await mysqlRun(connection, "SET SESSION sql_mode = REPLACE(@@SESSION.sql_mode, 'NO_BACKSLASH_ESCAPES', '')").catch(() => undefined);
  await mysqlRun(connection, 'SET SESSION TRANSACTION READ ONLY');
  // O teto de tempo do lado do servidor: o MySQL e o Aurora em milissegundos, o MariaDB em segundos. Um ou outro existe.
  await mysqlRun(connection, `SET SESSION MAX_EXECUTION_TIME = ${Math.round(timeoutMs)}`).catch(() =>
    mysqlRun(connection, `SET SESSION max_statement_time = ${Math.max(1, Math.round(timeoutMs / 1000))}`).catch(() => undefined),
  );
  await mysqlRun(connection, 'START TRANSACTION READ ONLY');
  return connection;
}

function mysqlClose(connection: MysqlConnection): void {
  try {
    connection.query('ROLLBACK', () => connection.destroy());
    setTimeout(() => connection.destroy(), 1_000).unref?.();
  } catch {
    connection.destroy();
  }
}

/** Lê as linhas uma a uma e para no limite: uma tabela de milhões de linhas nunca vem inteira. */
function mysqlStream(connection: MysqlConnection, sql: string, maxRows: number): Promise<{ columns: string[]; rows: unknown[][]; truncated: boolean }> {
  return new Promise((resolve, reject) => {
    const rows: unknown[][] = [];
    let columns: string[] = [];
    let truncated = false;
    let finished = false;
    const query = connection.query({ sql, rowsAsArray: true });
    query.on('error', (error: unknown) => {
      if (finished) return;
      finished = true;
      reject(error);
    });
    query.on('fields', (fields: FieldPacket[]) => {
      columns = fields.map((field) => field.name);
    });
    query.on('result', (row: unknown) => {
      if (finished) return;
      // SHOW e DESCRIBE às vezes respondem sem colunas antes: um OK packet.
      if (!Array.isArray(row)) return;
      if (rows.length >= maxRows) {
        truncated = true;
        finished = true;
        connection.pause();
        resolve({ columns, rows, truncated });
        return;
      }
      rows.push(row);
    });
    query.on('end', () => {
      if (finished) return;
      finished = true;
      resolve({ columns, rows, truncated });
    });
  });
}

/* ------------------------------------------------------------- PostgreSQL */

async function pgOpen(database: DatabaseConnection, password: string | undefined, options: DriverOptions, timeoutMs: number, tunnel?: Tunnel): Promise<pg.Client> {
  const client = new pg.Client({
    // Pelo túnel: o canal do SSH no lugar do soquete; o nome do banco continua sendo o do certificado.
    ...(tunnel ? { stream: () => asSocket(tunnel.stream) } : {}),
    host: database.host,
    port: database.port,
    user: database.user,
    ...(password !== undefined ? { password } : {}),
    database: database.database || undefined,
    ssl: sslOf(database),
    connectionTimeoutMillis: options.connectMs ?? CONNECT_MS,
    statement_timeout: Math.round(timeoutMs),
    query_timeout: Math.round(timeoutMs) + 5_000,
    idle_in_transaction_session_timeout: Math.round(timeoutMs) + 10_000,
    application_name: 'Maestro (somente leitura)',
    // Toda transação desta conexão já nasce só de leitura.
    options: '-c default_transaction_read_only=on',
  });
  client.on('error', () => undefined);
  await client.connect();
  await client.query('BEGIN TRANSACTION READ ONLY');
  await client.query(`SET LOCAL statement_timeout = ${Math.round(timeoutMs)}`);
  return client;
}

function pgClose(client: pg.Client): void {
  void client
    .query('ROLLBACK')
    .catch(() => undefined)
    .finally(() => void client.end().catch(() => undefined));
}

async function pgRows(client: pg.Client, sql: string, maxRows: number, engineSql: string): Promise<{ columns: string[]; rows: unknown[][]; truncated: boolean }> {
  if (isRowQuery(engineSql, 'postgres')) {
    // Um cursor: o banco entrega só as linhas pedidas (uma a mais, para saber se havia mais).
    await client.query(`DECLARE maestro_leitura NO SCROLL CURSOR FOR ${sql}`);
    const fetched = await client.query({ text: `FETCH FORWARD ${maxRows + 1} FROM maestro_leitura`, rowMode: 'array' });
    const rows = fetched.rows as unknown[][];
    return { columns: fetched.fields.map((field) => field.name), rows: rows.slice(0, maxRows), truncated: rows.length > maxRows };
  }
  const result = await client.query({ text: sql, rowMode: 'array' });
  const rows = (Array.isArray(result) ? result.at(-1) : result) as pg.QueryArrayResult;
  return { columns: rows.fields.map((field) => field.name), rows: rows.rows.slice(0, maxRows), truncated: rows.rows.length > maxRows };
}

/* ------------------------------------------------------------------ juntos */

/** Abre, faz o trabalho e fecha, com o teto de tempo e o sinal de parar. */
async function withConnection<T>(
  database: DatabaseConnection,
  password: Password,
  options: DriverOptions,
  signal: AbortSignal | undefined,
  work: (run: { mysql?: MysqlConnection; pg?: pg.Client; sshHostKey?: string }) => Promise<T>,
): Promise<T> {
  const secret = await password();
  if (database.auth === 'password' && secret === undefined) throw new DatabaseError('no-password');
  const timeoutMs = database.timeoutSeconds * 1000;
  let opened: { mysql?: MysqlConnection; pg?: pg.Client; sshHostKey?: string } = {};
  let tunnel: Tunnel | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const kill = (): void => {
    opened.mysql?.destroy();
    void opened.pg?.end().catch(() => undefined);
    tunnel?.close();
  };
  const stop = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      kill();
      reject(new DatabaseError('timeout', `Passou de ${database.timeoutSeconds} s.`));
    }, timeoutMs + (options.connectMs ?? CONNECT_MS));
    signal?.addEventListener(
      'abort',
      () => {
        kill();
        reject(new DatabaseError('timeout', 'Parado.'));
      },
      { once: true },
    );
  });
  stop.catch(() => undefined);
  try {
    const job = (async () => {
      if (database.ssh) {
        if (!options.tunnel) throw new DatabaseError('ssh', 'O túnel SSH não está disponível aqui.');
        tunnel = await openTunnel(database, await options.tunnel(), options.connectMs ?? CONNECT_MS, signal);
      }
      const sshHostKey = tunnel ? { sshHostKey: tunnel.hostKey } : {};
      opened = engineOf(database.flavor) === 'postgres' ? { pg: await pgOpen(database, secret, options, timeoutMs, tunnel), ...sshHostKey } : { mysql: await mysqlOpen(database, secret, options, timeoutMs, tunnel), ...sshHostKey };
      return work(opened);
    })();
    return await Promise.race([job, stop]);
  } catch (error) {
    throw problemOf(error, secret);
  } finally {
    clearTimeout(timer);
    if (opened.mysql) mysqlClose(opened.mysql);
    if (opened.pg) pgClose(opened.pg);
    // O túnel fecha depois do banco, para o ROLLBACK ainda passar por ele.
    if (tunnel) {
      const open = tunnel;
      setTimeout(() => open.close(), 1_500).unref?.();
    }
  }
}

const toResult = (got: { columns: string[]; rows: unknown[][]; truncated: boolean }, started: number): QueryResult => ({
  columns: got.columns,
  rows: got.rows.map((row) => row.map(cellOf)),
  truncated: got.truncated,
  ms: Date.now() - started,
});

/** Roda uma consulta que já foi conferida como só de leitura. */
export function runQuery(database: DatabaseConnection, sql: string, password: Password, options: DriverOptions = {}, signal?: AbortSignal): Promise<QueryResult> {
  const started = Date.now();
  return withConnection(database, password, options, signal, async (open) => {
    if (open.pg) return toResult(await pgRows(open.pg, sql, database.maxRows, sql), started);
    return toResult(await mysqlStream(open.mysql!, sql, database.maxRows), started);
  });
}

const MYSQL_SYSTEM = "('mysql','information_schema','performance_schema','sys')";
const PG_SYSTEM = "n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp%'";

/** Entra e diz a versão, quantas tabelas o usuário vê e se ele poderia escrever. */
export function testConnection(database: DatabaseConnection, password: Password, options: DriverOptions = {}): Promise<{ version: string; tables: number; canWrite: boolean; sshHostKey?: string }> {
  return withConnection(database, password, options, undefined, async (open) => ({ ...(open.sshHostKey ? { sshHostKey: open.sshHostKey } : {}), ...(await testWork(open)) }));
}

async function testWork(open: { mysql?: MysqlConnection; pg?: pg.Client }): Promise<{ version: string; tables: number; canWrite: boolean }> {
  if (open.pg) {
    const version = await open.pg.query<{ v: string }>('SHOW server_version');
    const tables = await open.pg.query<{ n: string }>(`SELECT count(*) AS n FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind IN ('r','p','v','m') AND ${PG_SYSTEM}`);
    const write = await open.pg.query<{ w: boolean }>(
      `SELECT (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) OR coalesce(bool_or(has_table_privilege(c.oid, 'INSERT,UPDATE,DELETE')), false) AS w
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind IN ('r','p') AND ${PG_SYSTEM}`,
    );
    return { version: String(version.rows[0]?.v ?? ''), tables: Number(tables.rows[0]?.n ?? 0), canWrite: Boolean(write.rows[0]?.w) };
  }
  const connection = open.mysql!;
  const version = await mysqlRun(connection, 'SELECT VERSION()');
  const tables = await mysqlRun(connection, `SELECT COUNT(*) FROM information_schema.tables WHERE table_schema NOT IN ${MYSQL_SYSTEM}`);
  const grants = await mysqlRun(connection, 'SHOW GRANTS').catch(() => ({ rows: [] as unknown[][] }));
  const said = grants.rows.map((row) => String(row[0] ?? '')).join('\n');
  return {
    version: String(version.rows[0]?.[0] ?? ''),
    tables: Number(tables.rows[0]?.[0] ?? 0),
    canWrite: /\b(ALL PRIVILEGES|INSERT|UPDATE|DELETE|DROP|ALTER|CREATE)\b/i.test(said),
  };
}

/** As tabelas (e visões) que o usuário vê, até 300; `filter` procura no nome. */
export function listTables(database: DatabaseConnection, password: Password, filter = '', options: DriverOptions = {}, signal?: AbortSignal): Promise<DatabaseTable[]> {
  const like = `%${filter.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
  return withConnection(database, password, options, signal, async (open) => {
    if (open.pg) {
      const got = await open.pg.query<{ s: string; t: string; r: string; c: string | null }>(
        `SELECT n.nspname AS s, c.relname AS t, c.reltuples::bigint AS r, obj_description(c.oid, 'pg_class') AS c
           FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE c.relkind IN ('r','p','v','m') AND ${PG_SYSTEM} AND c.relname ILIKE $1
          ORDER BY 1, 2 LIMIT 300`,
        [like],
      );
      return got.rows.map((row) => ({ schema: row.s, name: row.t, ...(Number(row.r) >= 0 ? { rows: Number(row.r) } : {}), ...(row.c ? { comment: row.c } : {}) }));
    }
    const got = await mysqlRun(
      open.mysql!,
      `SELECT table_schema, table_name, table_rows, table_comment FROM information_schema.tables
        WHERE table_schema NOT IN ${MYSQL_SYSTEM} AND table_name LIKE ?
        ORDER BY (table_schema = DATABASE()) DESC, table_schema, table_name LIMIT 300`,
      [like],
    );
    return got.rows.map((row) => ({
      schema: String(row[0]),
      name: String(row[1]),
      ...(row[2] !== null && row[2] !== undefined ? { rows: Number(row[2]) } : {}),
      ...(row[3] ? { comment: String(row[3]) } : {}),
    }));
  });
}

/** As colunas de uma tabela: "schema.tabela", ou só "tabela" (no banco aberto, ou no schema public). */
export function listColumns(database: DatabaseConnection, password: Password, table: string, options: DriverOptions = {}, signal?: AbortSignal): Promise<DatabaseColumn[]> {
  const parts = table.replace(/[`"]/g, '').split('.');
  const name = parts.pop() ?? '';
  const schema = parts.pop() ?? '';
  return withConnection(database, password, options, signal, async (open) => {
    if (open.pg) {
      const got = await open.pg.query<{ n: string; t: string; z: string; k: boolean; c: string | null }>(
        `SELECT a.attname AS n, format_type(a.atttypid, a.atttypmod) AS t, (NOT a.attnotnull)::text AS z,
                EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = c.oid AND i.indisprimary AND a.attnum = ANY(i.indkey)) AS k,
                col_description(c.oid, a.attnum) AS c
           FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE c.relname = $1 AND ($2 = '' AND n.nspname = ANY(current_schemas(false)) OR n.nspname = $2) AND a.attnum > 0 AND NOT a.attisdropped
          ORDER BY a.attnum LIMIT 400`,
        [name, schema],
      );
      return got.rows.map((row) => ({ name: row.n, type: row.t, nullable: row.z === 'true', ...(row.k ? { key: 'PK' } : {}), ...(row.c ? { comment: row.c } : {}) }));
    }
    const got = await mysqlRun(
      open.mysql!,
      `SELECT column_name, column_type, is_nullable, column_key, column_comment FROM information_schema.columns
        WHERE table_name = ? AND (table_schema = ? OR (? = '' AND table_schema = DATABASE()))
        ORDER BY ordinal_position LIMIT 400`,
      [name, schema, schema],
    );
    return got.rows.map((row) => ({
      name: String(row[0]),
      type: String(row[1]),
      nullable: String(row[2]) === 'YES',
      ...(row[3] ? { key: String(row[3]) } : {}),
      ...(row[4] ? { comment: String(row[4]) } : {}),
    }));
  });
}
