import type { DatabaseEngine } from './model';

/**
 * Confere, antes de ir ao banco, se um SQL só lê. É a segunda trava: a primeira
 * é o próprio banco, porque cada consulta roda numa transação só de leitura
 * (`START TRANSACTION READ ONLY` no MySQL, `BEGIN READ ONLY` no PostgreSQL), que
 * recusa qualquer escrita mesmo que algo passe por aqui. Esta conferência serve
 * para recusar cedo, com um motivo que o agente entende, e para barrar o que
 * uma transação de leitura ainda deixaria fazer (esperar de propósito, ler
 * arquivos do servidor, travar linhas).
 */

export type SqlRefusal =
  | 'empty'
  | 'too-long'
  | 'many-statements'
  | 'not-a-read'
  | 'writes'
  | 'into'
  | 'locks'
  | 'function'
  | 'explain-analyze'
  | 'hidden-code'
  | 'unclosed';

export type SqlCheck = { ok: true; sql: string } | { ok: false; refusal: SqlRefusal; word?: string };

export const SQL_MAX_LENGTH = 20_000;

/** O que pode começar uma consulta. */
const READ_STARTS = new Set(['select', 'with', 'show', 'describe', 'desc', 'explain', 'table', 'values']);
/** Palavras que, em qualquer lugar fora de textos e nomes entre aspas, querem dizer escrita. */
const WRITE_WORDS = /\b(insert|update|delete|merge|upsert|truncate|drop|alter|create|grant|revoke|rename|replace\s+into)\b/i;
/** Funções que leem o servidor, esperam de propósito, travam ou mudam algo mesmo numa transação de leitura. */
const BLOCKED_FUNCTIONS = [
  'sleep',
  'benchmark',
  'get_lock',
  'release_lock',
  'release_all_locks',
  'load_file',
  'sys_exec',
  'sys_eval',
  'pg_sleep',
  'pg_sleep_for',
  'pg_sleep_until',
  'pg_read_file',
  'pg_read_binary_file',
  'pg_ls_dir',
  'pg_stat_file',
  'pg_terminate_backend',
  'pg_cancel_backend',
  'pg_reload_conf',
  'pg_rotate_logfile',
  'pg_advisory_lock',
  'pg_advisory_xact_lock',
  'pg_try_advisory_lock',
  'lo_import',
  'lo_export',
  'lo_unlink',
  'dblink',
  'dblink_exec',
  'set_config',
  'nextval',
  'setval',
  'query_to_xml',
  'query_to_json',
  'table_to_xml',
  'cursor_to_xml',
  'pg_notify',
];
const FUNCTION_CALL = new RegExp(`\\b(${BLOCKED_FUNCTIONS.join('|')})\\s*\\(`, 'i');
const LOCKING = /\bfor\s+(update|share|no\s+key\s+update|key\s+share)\b|\block\s+in\s+share\s+mode\b/i;

/**
 * O SQL com os textos ('…'), os nomes entre aspas ("…", `…`), os textos com
 * dólar do PostgreSQL ($$…$$) e os comentários trocados por espaços, para as
 * palavras serem procuradas só no que é código. Devolve null quando algo ficou
 * aberto (um texto sem fim), e marca um comentário executável do MySQL (/*! … *\/).
 */
export function maskSql(sql: string, engine: DatabaseEngine): { masked: string; hidden: boolean } | null {
  let out = '';
  let hidden = false;
  let index = 0;
  const length = sql.length;
  while (index < length) {
    const char = sql[index]!;
    const next = sql[index + 1];
    // Comentário de linha: -- (com espaço depois, no MySQL) e # (só no MySQL).
    // No MySQL, "--" só é comentário com um espaço (ou o fim) depois: "1--1" é conta, e é código.
    const dashes = char === '-' && next === '-' && (engine === 'postgres' || index + 2 >= length || /\s/.test(sql[index + 2]!));
    if (dashes || (char === '#' && engine === 'mysql')) {
      const end = sql.indexOf('\n', index);
      index = end === -1 ? length : end;
      out += ' ';
      continue;
    }
    if (char === '/' && next === '*') {
      if (engine === 'mysql' && (sql[index + 2] === '!' || sql[index + 2] === '+')) hidden = true;
      const end = sql.indexOf('*/', index + 2);
      if (end === -1) return null;
      index = end + 2;
      out += ' ';
      continue;
    }
    if (char === "'" || char === '"' || char === '`') {
      let at = index + 1;
      let closed = false;
      while (at < length) {
        const current = sql[at]!;
        // No MySQL, a contrabarra escapa dentro de textos.
        if (current === '\\' && engine === 'mysql' && char !== '`') {
          at += 2;
          continue;
        }
        if (current === char) {
          if (sql[at + 1] === char) {
            at += 2;
            continue;
          }
          closed = true;
          break;
        }
        at += 1;
      }
      if (!closed) return null;
      out += char === "'" ? "''" : '"x"';
      index = at + 1;
      continue;
    }
    if (char === '$' && engine === 'postgres') {
      const tag = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(index));
      if (tag) {
        const end = sql.indexOf(tag[0], index + tag[0].length);
        if (end === -1) return null;
        out += "''";
        index = end + tag[0].length;
        continue;
      }
    }
    out += char;
    index += 1;
  }
  return { masked: out, hidden };
}

/** Confere se o SQL só lê. Devolve o SQL pronto para ir ao banco (sem o ponto e vírgula do fim). */
export function checkReadOnlySql(sql: string, engine: DatabaseEngine): SqlCheck {
  const trimmed = sql.trim();
  if (!trimmed) return { ok: false, refusal: 'empty' };
  if (trimmed.length > SQL_MAX_LENGTH) return { ok: false, refusal: 'too-long' };
  const mask = maskSql(trimmed, engine);
  if (!mask) return { ok: false, refusal: 'unclosed' };
  if (mask.hidden) return { ok: false, refusal: 'hidden-code' };
  const code = mask.masked.replace(/[\s;]+$/, '');
  if (!code.trim()) return { ok: false, refusal: 'empty' };
  if (code.includes(';')) return { ok: false, refusal: 'many-statements' };
  const first = /^[\s(]*([A-Za-z]+)/.exec(code)?.[1]?.toLowerCase();
  if (!first || !READ_STARTS.has(first)) return { ok: false, refusal: 'not-a-read', ...(first ? { word: first } : {}) };
  if (first === 'explain' && /\banaly[sz]e\b/i.test(code)) return { ok: false, refusal: 'explain-analyze' };
  const write = WRITE_WORDS.exec(code);
  if (write) return { ok: false, refusal: 'writes', word: write[1]!.toLowerCase().replace(/\s+/g, ' ') };
  if (/\binto\b/i.test(code)) return { ok: false, refusal: 'into' };
  if (LOCKING.test(code)) return { ok: false, refusal: 'locks' };
  const call = FUNCTION_CALL.exec(code);
  if (call) return { ok: false, refusal: 'function', word: call[1]!.toLowerCase() };
  // O que vai ao banco é o original (sem o ; do fim), para os textos irem como a pessoa escreveu.
  return { ok: true, sql: trimmed.replace(/[\s;]+$/, '') };
}

/** Se a consulta é das que dá para cortar por linhas no servidor (SELECT, WITH, TABLE, VALUES). */
export function isRowQuery(sql: string, engine: DatabaseEngine): boolean {
  const mask = maskSql(sql, engine);
  const first = mask ? /^[\s(]*([A-Za-z]+)/.exec(mask.masked)?.[1]?.toLowerCase() : undefined;
  return first === 'select' || first === 'with' || first === 'table' || first === 'values';
}
