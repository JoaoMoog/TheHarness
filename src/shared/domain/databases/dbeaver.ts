import type { DatabaseConnection, DatabaseDraft, DatabaseEnvironment, DatabaseFlavor, DbeaverConnection, DbeaverSsh } from './model';
import { DEFAULT_SSH_PORT, MAX_ROWS_DEFAULT, TIMEOUT_DEFAULT, defaultPort } from './model';

/**
 * As conexões que a pessoa já tem no DBeaver, para não digitar tudo de novo.
 * O DBeaver guarda cada projeto numa pasta (workspace6/<Projeto>/.dbeaver/):
 *
 *   data-sources.json         as conexões (servidor, porta, banco, driver, tipo)
 *   credentials-config.json   usuário e senha, cifrados pelo DBeaver
 *
 * Quem lê os arquivos e decifra as credenciais é o adaptador do computador;
 * aqui só se entende o que veio, sem rede e sem disco.
 */

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '');

/** O tipo de banco pelo driver e pelo provedor do DBeaver; o Aurora pelo endereço da AWS. */
export function flavorOf(provider: string, driver: string, host: string): DatabaseFlavor | undefined {
  const said = `${provider} ${driver}`.toLowerCase();
  const aws = /\.rds\.amazonaws\.com$/i.test(host) && /cluster-/i.test(host);
  if (said.includes('mariadb')) return 'mariadb';
  if (said.includes('aurora') && said.includes('postgres')) return 'aurora-postgres';
  if (said.includes('aurora')) return 'aurora-mysql';
  if (said.includes('redshift')) return undefined;
  if (said.includes('postgres')) return aws ? 'aurora-postgres' : 'postgres';
  if (said.includes('mysql')) return aws ? 'aurora-mysql' : 'mysql';
  return undefined;
}

/** O endereço JDBC (quando a conexão foi feita por URL): servidor, porta e banco. */
export function readJdbcUrl(url: string): { host: string; port?: number; database: string } | null {
  const match = /^jdbc:(?:mysql|mariadb|postgresql|aws-wrapper:mysql|aws-wrapper:postgresql):\/\/([^/:?;,]+)(?::(\d+))?(?:\/([^?;]*))?/i.exec(url.trim());
  if (!match) return null;
  return { host: match[1]!, ...(match[2] ? { port: Number(match[2]) } : {}), database: decodeURIComponent(match[3] ?? '') };
}

/** O "connection type" do DBeaver (dev, test, prod e os que a pessoa criou) como um ambiente do Maestro. */
export function environmentOf(type: string, name: string): DatabaseEnvironment | undefined {
  const said = `${type} ${name}`.toLowerCase();
  if (/\b(prod|production|produ[cç][aã]o|prd)\b/.test(said)) return 'prod';
  if (/\b(test|hml|homolog|homologa[cç][aã]o|qa|stage|staging|uat)\b/.test(said)) return 'hml';
  if (/\b(dev|desenv|desenvolvimento|local)\b/.test(said)) return 'dev';
  return undefined;
}

/** Uma conexão do DBeaver com os segredos que ele guardou; só o processo do computador vê os valores. */
export type DbeaverFound = DbeaverConnection & { password?: string; sshSecret?: string };

/**
 * O túnel SSH de uma conexão do DBeaver: `handlers.ssh_tunnel` em
 * data-sources.json, e o usuário e a senha (ou a frase da chave) em
 * credentials-config.json, na chave "network/ssh_tunnel".
 */
function sshOf(handler: unknown, credentials: Json): { ssh: DbeaverSsh; secret?: string } | undefined {
  if (!isRecord(handler) || handler['enabled'] !== true) return undefined;
  const props = isRecord(handler['properties']) ? handler['properties'] : {};
  const kept = isRecord(credentials['network/ssh_tunnel']) ? (credentials['network/ssh_tunnel'] as Json) : {};
  const secret = typeof kept['password'] === 'string' && kept['password'] ? kept['password'] : typeof props['password'] === 'string' && props['password'] ? props['password'] : undefined;
  const authType = text(props['authType']).toUpperCase();
  const host = text(props['host']);
  const user = text(kept['user']) || text(props['user']) || text(handler['user']);
  const keyPath = text(props['keyPath']);
  const port = Number(text(props['port'])) || DEFAULT_SSH_PORT;
  // Um servidor de salto a mais (DBeaver 23+): o Maestro abre só um túnel.
  const jump = Object.entries(props).some(([key, value]) => /jump/i.test(key) && value !== false && value !== 'false' && value !== '' && !(Array.isArray(value) && value.length === 0));
  const unsupported = authType === 'AGENT' ? 'agent' : jump ? 'jump' : !host || !user ? 'incomplete' : undefined;
  return {
    ssh: { host, port, user, auth: authType === 'PUBLIC_KEY' ? 'key' : 'password', ...(keyPath ? { keyPath } : {}), hasSecret: Boolean(secret), ...(unsupported ? { unsupported } : {}) },
    ...(secret ? { secret } : {}),
  };
}

/**
 * Lê um data-sources.json do DBeaver. `credentials` é o credentials-config.json
 * já decifrado (o adaptador decifra), quando deu para ler: { id: { "#connection": { user, password } } }.
 */
export function readDbeaverSources(raw: unknown, project: string, credentials: unknown = {}): DbeaverFound[] {
  if (!isRecord(raw) || !isRecord(raw['connections'])) return [];
  const secrets = isRecord(credentials) ? credentials : {};
  const out: DbeaverFound[] = [];
  for (const [id, value] of Object.entries(raw['connections'])) {
    if (!isRecord(value)) continue;
    const config = isRecord(value['configuration']) ? value['configuration'] : {};
    const provider = text(value['provider']);
    const driver = text(value['driver']);
    const fromUrl = text(config['url']) ? readJdbcUrl(text(config['url'])) : null;
    const host = text(config['host']) || fromUrl?.host || '';
    if (!host) continue;
    const flavor = flavorOf(provider, driver, host);
    const port = Number(text(config['port'])) || fromUrl?.port || (flavor ? defaultPort(flavor) : 0);
    const kept = isRecord(secrets[id]) && isRecord((secrets[id] as Json)['#connection']) ? ((secrets[id] as Json)['#connection'] as Json) : {};
    const user = text(kept['user']) || text(config['user']);
    const password = typeof kept['password'] === 'string' ? kept['password'] : typeof config['password'] === 'string' ? config['password'] : undefined;
    const handlers = isRecord(config['handlers']) ? config['handlers'] : {};
    const enabled = (key: string): boolean => isRecord(handlers[key]) && (handlers[key] as Json)['enabled'] === true;
    const name = text(value['name']) || host;
    const environment = environmentOf(text(config['type']), name);
    const tunnel = sshOf(handlers['ssh_tunnel'], isRecord(secrets[id]) ? (secrets[id] as Json) : {});
    out.push({
      dbeaverId: id,
      name,
      ...(flavor ? { flavor } : {}),
      driver: driver || provider || 'desconhecido',
      host,
      port,
      database: text(config['database']) || fromUrl?.database || '',
      user,
      hasPassword: Boolean(password),
      project,
      ...(environment ? { environment } : {}),
      ssl: enabled('ssl') || /[?&;](useSSL|ssl|sslmode)=(true|require|verify)/i.test(text(config['url'])),
      ...(tunnel ? { ssh: tunnel.ssh } : {}),
      ...(password ? { password } : {}),
      ...(tunnel?.secret ? { sshSecret: tunnel.secret } : {}),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

/** Se uma conexão do DBeaver já foi trazida (o mesmo servidor, porta, banco e usuário). */
export function alreadyHere(found: DbeaverConnection, databases: readonly DatabaseConnection[]): DatabaseConnection | undefined {
  return databases.find(
    (each) => each.host.toLowerCase() === found.host.toLowerCase() && each.port === found.port && each.database === found.database && each.user === found.user,
  );
}

/** O rascunho de uma conexão do DBeaver, pronto para guardar. Os agentes começam sem acesso: a pessoa liga um por um. */
export function draftFromDbeaver(found: DbeaverConnection): DatabaseDraft | null {
  if (!found.flavor || found.ssh?.unsupported) return null;
  const ssh = found.ssh;
  return {
    name: found.name,
    flavor: found.flavor,
    host: found.host,
    port: found.port || defaultPort(found.flavor),
    database: found.database,
    user: found.user,
    auth: 'password',
    ssl: found.ssl ? 'require' : 'off',
    environment: found.environment ?? 'dev',
    agents: false,
    maxRows: MAX_ROWS_DEFAULT,
    timeoutSeconds: TIMEOUT_DEFAULT,
    from: 'dbeaver',
    ...(ssh ? { ssh: { host: ssh.host, port: ssh.port, user: ssh.user, auth: ssh.auth, ...(ssh.keyPath ? { keyPath: ssh.keyPath } : {}) } } : {}),
  };
}

/** Se dá para trazer uma conexão do DBeaver: um tipo que o Maestro lê, e um túnel (quando há) que ele sabe abrir. */
export const canBring = (found: DbeaverConnection): boolean => Boolean(found.flavor) && !found.ssh?.unsupported;
