/**
 * Os bancos de dados que a pessoa cadastra para os agentes consultarem
 * (Ajustes › Conexões › Bancos de dados). Só leitura, sempre: o app abre cada
 * consulta numa transação só de leitura, confere o SQL antes e corta por linhas
 * e por tempo. A senha nunca fica aqui: vai cifrada para o cofre do app de
 * computador, com o nome `databasePasswordName(id)`.
 */

/** O tipo do banco, como a pessoa o reconhece (e como o DBeaver o chama). */
export type DatabaseFlavor = 'mysql' | 'mariadb' | 'aurora-mysql' | 'postgres' | 'aurora-postgres';
export const DATABASE_FLAVORS: readonly DatabaseFlavor[] = ['mysql', 'aurora-mysql', 'mariadb', 'postgres', 'aurora-postgres'];

/** O protocolo por trás: é o que decide o driver, o SQL de leitura e os limites. */
export type DatabaseEngine = 'mysql' | 'postgres';
export const engineOf = (flavor: DatabaseFlavor): DatabaseEngine => (flavor === 'postgres' || flavor === 'aurora-postgres' ? 'postgres' : 'mysql');
export const defaultPort = (flavor: DatabaseFlavor): number => (engineOf(flavor) === 'postgres' ? 5432 : 3306);
export const isAurora = (flavor: DatabaseFlavor): boolean => flavor === 'aurora-mysql' || flavor === 'aurora-postgres';

/** Em que ambiente o banco está. Produção pede um "sim" a mais antes de os agentes poderem ler. */
export type DatabaseEnvironment = 'dev' | 'hml' | 'prod';
export const DATABASE_ENVIRONMENTS: readonly DatabaseEnvironment[] = ['dev', 'hml', 'prod'];

/** Como entrar: usuário e senha, ou o login da AWS do app (IAM do RDS/Aurora, um token de 15 minutos). */
export type DatabaseAuth = 'password' | 'aws-iam';

/** A conexão cifrada: desligada, cifrada sem conferir o certificado, ou cifrada e conferida. */
export type DatabaseSsl = 'off' | 'require' | 'verify';

/** O que o "Testar" viu da última vez. */
export interface DatabaseCheck {
  at: string;
  ok: boolean;
  /** A versão que o servidor disse (ex.: "8.0.mysql_aurora.3.05.2"). */
  version?: string;
  /** Quantas tabelas o usuário enxerga. */
  tables?: number;
  /**
   * O usuário pode escrever (INSERT, UPDATE, DELETE…) pelo que o próprio banco
   * diz. O Maestro nunca escreve, mas o ideal é um usuário só de leitura.
   */
  canWrite?: boolean;
  /** Por que não deu, nas palavras do banco (sem senha). */
  problem?: DatabaseProblem;
}

export type DatabaseProblemKind = 'auth' | 'offline' | 'timeout' | 'ssl' | 'no-password' | 'aws' | 'not-found' | 'ssh' | 'ssh-host-key' | 'unexpected';
export interface DatabaseProblem {
  kind: DatabaseProblemKind;
  detail?: string;
}

/** Um erro de banco já entendido: o tipo, e o que o banco disse (sem senha). */
export class DatabaseError extends Error {
  constructor(
    readonly kind: DatabaseProblemKind | 'refused',
    readonly detail?: string,
  ) {
    super(detail ? `${kind}: ${detail}` : kind);
    this.name = 'DatabaseError';
  }
}

/**
 * O túnel SSH até o banco (o "bastion" ou "jump box"), como no DBeaver. O
 * Maestro abre o túnel a cada consulta e fecha em seguida; nada fica aberto e
 * nenhuma porta deste computador é aberta (o banco fala pelo próprio túnel).
 * O banco continua só de leitura: o túnel só muda o caminho.
 */
export interface DatabaseSsh {
  host: string;
  port: number;
  user: string;
  /** Senha do servidor SSH, ou uma chave privada (o arquivo fica onde está; o Maestro só o lê na hora). */
  auth: 'password' | 'key';
  /** O caminho do arquivo da chave privada neste computador. */
  keyPath?: string;
  /** Se há no cofre a senha do SSH (ou a frase da chave). O valor nunca chega aqui. */
  secretKept: boolean;
  /**
   * A impressão digital do servidor SSH (SHA256:…), guardada no primeiro
   * "Testar" que deu certo. Depois, um servidor com outra chave é recusado:
   * pode ser outra máquina no meio do caminho.
   */
  hostKey?: string;
}

export interface DatabaseConnection {
  id: string;
  /** Como aparece na tela e para os agentes (ex.: "Pagamentos — homologação"). */
  name: string;
  flavor: DatabaseFlavor;
  host: string;
  port: number;
  /** O banco (schema, no MySQL) aberto por padrão. Vazio: o do usuário. */
  database: string;
  user: string;
  auth: DatabaseAuth;
  ssl: DatabaseSsl;
  environment: DatabaseEnvironment;
  /** Se os agentes podem consultar este banco. */
  agents: boolean;
  /**
   * Produção: quando a pessoa disse que entende que dados de produção vão para a
   * IA. Sem isso, um banco de produção nunca chega aos agentes.
   */
  productionOkAt?: string;
  /** Se há uma senha guardada no cofre (o valor nunca chega aqui). */
  passwordKept: boolean;
  /** Quantas linhas uma consulta devolve, no máximo. */
  maxRows: number;
  /** Quanto tempo uma consulta pode levar, em segundos. */
  timeoutSeconds: number;
  /** De onde veio: digitado aqui, ou trazido do DBeaver. */
  from?: 'dbeaver';
  /** O túnel SSH, quando o banco só é alcançado por um servidor intermediário. */
  ssh?: DatabaseSsh;
  checked?: DatabaseCheck;
}

/** O que a tela manda para guardar: tudo menos o que o app mesmo cuida. */
export type DatabaseDraft = Omit<DatabaseConnection, 'id' | 'checked' | 'passwordKept' | 'productionOkAt' | 'ssh'> & {
  /** O túnel como a tela o manda: sem o que o app mesmo cuida (o cofre e a impressão digital). */
  ssh?: Omit<DatabaseSsh, 'secretKept' | 'hostKey'>;
  id?: string;
  /** Produção: a pessoa marcou "entendo que os dados vão para a IA". */
  productionOk?: boolean;
};

/** Uma consulta feita, para o registro (o SQL e quantas linhas; nunca os dados que voltaram). */
export interface DatabaseQueryLog {
  id: string;
  at: string;
  databaseId: string;
  databaseName: string;
  environment: DatabaseEnvironment;
  /** Quem pediu: a própria pessoa (em "Experimentar") ou um agente. */
  by: 'you' | 'agent';
  /** O que o agente disse que queria saber com ela. */
  why?: string;
  taskId?: string;
  sql: string;
  rows?: number;
  ms?: number;
  /** Recusada antes de ir ao banco (o SQL não é só de leitura) ou que deu erro lá. */
  problem?: string;
}

/** Quantas consultas ficam no registro. */
export const QUERY_LOG_KEEP = 300;

/** O resultado de uma consulta, como a tela e os agentes o veem. */
export interface QueryResult {
  columns: string[];
  rows: Array<Array<string | number | boolean | null>>;
  /** Havia mais linhas do que o limite. */
  truncated: boolean;
  ms: number;
}

/** Uma tabela que o usuário do banco enxerga. */
export interface DatabaseTable {
  schema: string;
  name: string;
  /** A estimativa do próprio banco (pode estar desatualizada). */
  rows?: number;
  comment?: string;
}

export interface DatabaseColumn {
  name: string;
  type: string;
  nullable: boolean;
  /** PRI, UNI, MUL no MySQL; "PK" no PostgreSQL. */
  key?: string;
  comment?: string;
}

/** Uma conexão achada no DBeaver, antes de a pessoa escolher trazê-la. */
export interface DbeaverConnection {
  /** O id dela no DBeaver, para não trazer duas vezes. */
  dbeaverId: string;
  name: string;
  flavor?: DatabaseFlavor;
  /** O driver como o DBeaver diz, para quando não é um que o Maestro lê (SQL Server, Oracle…). */
  driver: string;
  host: string;
  port: number;
  database: string;
  user: string;
  /** O DBeaver tem a senha guardada (e o Maestro conseguiu ler). */
  hasPassword: boolean;
  /** A pasta (projeto) do DBeaver de onde veio. */
  project: string;
  /** O que o DBeaver chama de "connection type": dev, test, prod. */
  environment?: DatabaseEnvironment;
  ssl: boolean;
  /** O túnel SSH configurado no DBeaver, quando há um. */
  ssh?: DbeaverSsh;
}

/** O túnel SSH de uma conexão do DBeaver. */
export interface DbeaverSsh {
  host: string;
  port: number;
  user: string;
  auth: 'password' | 'key';
  keyPath?: string;
  /** O DBeaver tem a senha do SSH (ou a frase da chave) guardada e o Maestro conseguiu ler. */
  hasSecret: boolean;
  /**
   * Por que o Maestro não consegue usar este túnel: o login pelo agente SSH
   * (ssh-agent/Pageant) ou um servidor de salto a mais. Sem isso, o túnel serve.
   */
  unsupported?: 'agent' | 'jump' | 'incomplete';
}

/** O que voltou de procurar o DBeaver neste computador. */
export interface DbeaverScan {
  /** Onde procurou (as pastas de configuração do DBeaver). */
  looked: string[];
  found: DbeaverConnection[];
}

/** O nome do segredo com a senha de um banco. */
export const DATABASE_SECRET_PREFIX = 'BANCO_SENHA__';
export const databasePasswordName = (id: string): string => `${DATABASE_SECRET_PREFIX}${id}`;
/** O nome do segredo com a senha do túnel SSH (ou a frase da chave) de um banco. */
export const DATABASE_SSH_SECRET_PREFIX = 'BANCO_SSH__';
export const databaseSshSecretName = (id: string): string => `${DATABASE_SSH_SECRET_PREFIX}${id}`;
export const isDatabaseSshSecretName = (name: string): boolean => /^BANCO_SSH__[a-z0-9][a-z0-9-]{0,62}$/.test(name);
/** Um segredo de banco: a senha do banco ou a do túnel SSH. */
export const isDatabasePasswordName = (name: string): boolean => /^BANCO_SENHA__[a-z0-9][a-z0-9-]{0,62}$/.test(name) || isDatabaseSshSecretName(name);
export const DEFAULT_SSH_PORT = 22;

/** Se um agente pode consultar este banco agora. */
export function agentsCanRead(database: DatabaseConnection): boolean {
  if (!database.agents) return false;
  if (database.environment === 'prod' && !database.productionOkAt) return false;
  // Com túnel, só depois de um "Testar" que guardou a impressão digital do servidor SSH.
  if (database.ssh && !database.ssh.hostKey) return false;
  return database.auth === 'aws-iam' || database.passwordKept;
}

export const MAX_ROWS_DEFAULT = 200;
export const MAX_ROWS_LIMIT = 5000;
export const TIMEOUT_DEFAULT = 20;
export const TIMEOUT_LIMIT = 300;
