import type { DatabaseConnection, DatabaseDraft, DatabaseQueryLog } from './model';
import { DATABASE_ENVIRONMENTS, DATABASE_FLAVORS, DEFAULT_SSH_PORT, MAX_ROWS_DEFAULT, MAX_ROWS_LIMIT, QUERY_LOG_KEEP, TIMEOUT_DEFAULT, TIMEOUT_LIMIT, defaultPort, isAurora } from './model';

/**
 * As regras de guardar um banco: o que precisa estar preenchido, os limites e
 * o "sim" de produção. Quem guarda é `application/databases`.
 */

export type DraftProblem = 'name' | 'host' | 'port' | 'user' | 'rows' | 'timeout' | 'flavor' | 'iam-not-aurora' | 'iam-ssl' | 'production-ok' | 'ssh-host' | 'ssh-port' | 'ssh-user' | 'ssh-key';

/** Um servidor: nome ou IP, sem esquema e sem caminho (o que alguém cola do DBeaver às vezes vem com jdbc://). */
const HOST = /^[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$|^\[?[0-9a-fA-F:]+\]?$/;

/** O que falta ou não serve num rascunho; vazio quando dá para guardar. */
export function draftProblems(draft: DatabaseDraft, existing?: DatabaseConnection): DraftProblem[] {
  const problems: DraftProblem[] = [];
  if (!draft.name.trim()) problems.push('name');
  if (!DATABASE_FLAVORS.includes(draft.flavor)) problems.push('flavor');
  if (!HOST.test(draft.host.trim())) problems.push('host');
  if (!Number.isInteger(draft.port) || draft.port < 1 || draft.port > 65535) problems.push('port');
  if (!draft.user.trim()) problems.push('user');
  if (!Number.isInteger(draft.maxRows) || draft.maxRows < 1 || draft.maxRows > MAX_ROWS_LIMIT) problems.push('rows');
  if (!Number.isInteger(draft.timeoutSeconds) || draft.timeoutSeconds < 1 || draft.timeoutSeconds > TIMEOUT_LIMIT) problems.push('timeout');
  if (draft.auth === 'aws-iam' && !isAurora(draft.flavor) && !/\.rds\.amazonaws\.com$/i.test(draft.host.trim())) problems.push('iam-not-aurora');
  // A AWS só aceita o login pelo IAM numa conexão cifrada.
  if (draft.auth === 'aws-iam' && draft.ssl === 'off') problems.push('iam-ssl');
  // Produção com agentes: a pessoa precisa dizer, desta vez ou antes, que entende para onde vão os dados.
  if (draft.environment === 'prod' && draft.agents && !draft.productionOk && !existing?.productionOkAt) problems.push('production-ok');
  if (draft.ssh) {
    if (!HOST.test(draft.ssh.host.trim())) problems.push('ssh-host');
    if (!Number.isInteger(draft.ssh.port) || draft.ssh.port < 1 || draft.ssh.port > 65535) problems.push('ssh-port');
    if (!draft.ssh.user.trim()) problems.push('ssh-user');
    if (draft.ssh.auth === 'key' && !draft.ssh.keyPath?.trim()) problems.push('ssh-key');
  }
  return problems;
}

/** Um id curto e único, a partir do nome. */
export function databaseId(name: string, taken: ReadonlySet<string>): string {
  const root =
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
      .replace(/-+$/, '') || 'banco';
  if (!taken.has(root)) return root;
  for (let index = 2; ; index++) if (!taken.has(`${root}-${index}`)) return `${root}-${index}`;
}

/**
 * Guarda um rascunho: um banco novo, ou as mudanças num que já existe. Mudar o
 * servidor, a porta, o banco ou o usuário apaga o último "Testar": ele dizia
 * de outra conexão.
 */
export function applyDraft(databases: readonly DatabaseConnection[], draft: DatabaseDraft, now: string): { databases: DatabaseConnection[]; id: string } {
  const existing = draft.id ? databases.find((each) => each.id === draft.id) : undefined;
  const id = existing?.id ?? databaseId(draft.name, new Set(databases.map((each) => each.id)));
  const host = draft.host.trim();
  const ssh = sshOf(draft, existing);
  const sameTunnel = (existing?.ssh?.host ?? '') === (ssh?.host ?? '') && (existing?.ssh?.port ?? 0) === (ssh?.port ?? 0) && (existing?.ssh?.user ?? '') === (ssh?.user ?? '');
  const sameTarget = existing && existing.host === host && existing.port === draft.port && existing.database === draft.database.trim() && existing.user === draft.user.trim() && existing.auth === draft.auth && sameTunnel;
  const productionOkAt = draft.environment === 'prod' ? (draft.productionOk ? (existing?.productionOkAt ?? now) : existing?.productionOkAt) : undefined;
  const next: DatabaseConnection = {
    id,
    name: draft.name.trim().slice(0, 80),
    flavor: draft.flavor,
    host,
    port: draft.port || defaultPort(draft.flavor),
    database: draft.database.trim(),
    user: draft.user.trim(),
    auth: draft.auth,
    ssl: draft.ssl,
    environment: DATABASE_ENVIRONMENTS.includes(draft.environment) ? draft.environment : 'dev',
    agents: draft.agents,
    ...(productionOkAt ? { productionOkAt } : {}),
    passwordKept: existing?.passwordKept ?? false,
    maxRows: draft.maxRows || MAX_ROWS_DEFAULT,
    timeoutSeconds: draft.timeoutSeconds || TIMEOUT_DEFAULT,
    ...(draft.from ?? existing?.from ? { from: draft.from ?? existing?.from } : {}),
    ...(ssh ? { ssh } : {}),
    ...(sameTarget && existing?.checked ? { checked: existing.checked } : {}),
  };
  return { databases: existing ? databases.map((each) => (each.id === id ? next : each)) : [...databases, next], id };
}

/**
 * O túnel como fica guardado. O que o app cuida vem do que já existia: se há
 * segredo no cofre e a impressão digital do servidor SSH, que só continua
 * valendo enquanto o servidor e a porta do túnel são os mesmos.
 */
function sshOf(draft: DatabaseDraft, existing?: DatabaseConnection): DatabaseConnection['ssh'] {
  if (!draft.ssh) return undefined;
  const host = draft.ssh.host.trim();
  const port = draft.ssh.port || DEFAULT_SSH_PORT;
  const keyPath = draft.ssh.auth === 'key' ? draft.ssh.keyPath?.trim() : undefined;
  const sameServer = existing?.ssh && existing.ssh.host === host && existing.ssh.port === port;
  return {
    host,
    port,
    user: draft.ssh.user.trim(),
    auth: draft.ssh.auth,
    ...(keyPath ? { keyPath } : {}),
    secretKept: existing?.ssh?.secretKept ?? false,
    ...(sameServer && existing.ssh?.hostKey ? { hostKey: existing.ssh.hostKey } : {}),
  };
}

/** Guarda uma consulta no registro, a mais nova primeiro. */
export function logQuery(log: readonly DatabaseQueryLog[] | undefined, entry: DatabaseQueryLog): DatabaseQueryLog[] {
  return [entry, ...(log ?? [])].slice(0, QUERY_LOG_KEEP);
}
