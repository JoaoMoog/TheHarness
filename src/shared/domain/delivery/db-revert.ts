import type { DbRevert, Release, Variable } from '../model';
import type { RiskFile } from './risk';
import { databaseFiles } from './release-contents';
import { variableValue } from '../connections/variables';
import { t } from '../../presentation/textos';

/**
 * Script de banco com volta: cada script de banco que sobe precisa do script
 * que o desfaz, para o rollback voltar o banco junto com o código. A volta
 * pode vir no próprio repositório (o par "down" de uma migração, o "U" do
 * Flyway, uma pasta de rollback), da própria ferramenta (as migrações do
 * Entity Framework têm o Down()), ou ser escrita na Subida (pela pessoa, ou
 * sugerida pela IA e conferida por ela).
 *
 * Puro: quem lê o Git e chama a IA é `application/delivery/db-revert`.
 */

export type BancoVolta = 'exigir' | 'avisar';

export const bancoVolta = (variables: readonly Variable[]): BancoVolta => (variableValue(variables, 'BANCO_VOLTA')?.trim().toLowerCase() === 'avisar' ? 'avisar' : 'exigir');

/** O tamanho máximo de um script de volta guardado. */
export const REVERT_MAX = 20_000;

/** Como um script de banco volta. */
export type RevertCoverage =
  /** O repositório traz o script que desfaz (`undo`). */
  | { kind: 'pair'; undo: string }
  /** A ferramenta de migração desfaz sozinha (o Down() do Entity Framework). */
  | { kind: 'framework' }
  /** Escrito na Subida, pela pessoa ou pela IA. */
  | { kind: 'given'; revert: DbRevert }
  /** Falta. */
  | { kind: 'missing' };

export interface DbScript {
  repository: string;
  path: string;
  added: number;
  removed: number;
  coverage: RevertCoverage;
}

/** A chave de um script numa Subida: o repositório e o caminho. */
export const revertKey = (repository: string, path: string): string => `${repository}\n${path}`;

const UNDO_WORD = /(^|[/_.\-])(down|undo|rollback|revert|reverte|desfaz|desfazer|volta)([/_.\-]|$)/i;
const FLYWAY_UNDO = /(^|\/)U\d+(\.\d+)*__[^/]+\.sql$/i;
const FLYWAY_DO = /(^|\/)V(\d+(?:\.\d+)*)__([^/]+)\.sql$/i;

/** Um script que desfaz outro: não precisa de volta. */
export const isUndoScript = (path: string): boolean => UNDO_WORD.test(path) || FLYWAY_UNDO.test(path);

/** Uma migração do Entity Framework (o Down() desfaz); os arquivos gerados junto não contam como script. */
const isEfMigration = (path: string): boolean => /(^|\/)migrations\/[^/]+\.cs$/i.test(path) && !/\.designer\.cs$/i.test(path) && !/modelsnapshot\.cs$/i.test(path);
const isEfGenerated = (path: string): boolean => /(^|\/)migrations\/[^/]+(\.designer\.cs|modelsnapshot\.cs)$/i.test(path);

/** Um script de banco de verdade: os arquivos de banco tirando os que só desfazem e os gerados pelo EF. */
export const isDatabaseScript = (path: string): boolean => !isUndoScript(path) && !isEfGenerated(path);

const stem = (path: string): string => path.replace(/\.[^./]+$/, '').toLowerCase();
const swapWords = (text: string): string => text.replace(/(^|[/_.\-])(up|do|apply)([/_.\-]|$)/gi, (_, a: string, _word: string, b: string) => `${a}down${b}`);

/** O script que desfaz `path`, entre os que sobem juntos. */
export function undoOf(path: string, all: readonly string[]): string | undefined {
  const undos = all.filter(isUndoScript);
  if (undos.length === 0) return undefined;
  const flyway = FLYWAY_DO.exec(path);
  if (flyway) {
    const found = undos.find((candidate) => new RegExp(`(^|/)U${flyway[2]!.replace(/\./g, '\\.')}__`, 'i').test(candidate));
    if (found) return found;
  }
  const mine = stem(path);
  const swapped = swapWords(mine);
  const name = mine.split('/').pop()!;
  return (
    undos.find((candidate) => stem(candidate) === swapped) ??
    undos.find((candidate) => {
      const other = stem(candidate);
      // "001_cria_tabela.sql" e "001_cria_tabela.down.sql", ou "rollback/001_cria_tabela.sql".
      return other === `${mine}.down` || other === `${mine}_down` || other === `${mine}-down` || other.endsWith(`/rollback/${name}`) || other.endsWith(`/down/${name}`) || other.endsWith(`/undo/${name}`);
    })
  );
}

/** Os scripts de banco de um repositório da Subida, cada um com a volta dele. */
export function dbScripts(repository: string, files: readonly RiskFile[], reverts: Release['dbReverts']): DbScript[] {
  const database = databaseFiles(files);
  const paths = database.map((file) => file.path);
  return database
    .filter((file) => isDatabaseScript(file.path) && file.added > 0)
    .map((file): DbScript => {
      const given = reverts?.[revertKey(repository, file.path)];
      const undo = undoOf(file.path, paths);
      const coverage: RevertCoverage = given ? { kind: 'given', revert: given } : undo ? { kind: 'pair', undo } : isEfMigration(file.path) ? { kind: 'framework' } : { kind: 'missing' };
      return { repository, path: file.path, added: file.added, removed: file.removed, coverage };
    });
}

/** Os scripts sem volta: o que segura o pull request quando BANCO_VOLTA é "exigir". */
export const missingReverts = (scripts: readonly DbScript[]): DbScript[] => scripts.filter((script) => script.coverage.kind === 'missing');

/**
 * O que o rollback roda no banco: os scripts que desfazem, na ordem contrária à
 * de subir (o último a subir é o primeiro a voltar). As migrações do EF voltam
 * pela ferramenta; ficam na lista para a pessoa lembrar.
 */
export function rollbackScripts(scripts: readonly DbScript[]): Array<{ repository: string; path: string; undo?: string; script?: string }> {
  return [...scripts].reverse().flatMap((each) => {
    if (each.coverage.kind === 'pair') return [{ repository: each.repository, path: each.path, undo: each.coverage.undo }];
    if (each.coverage.kind === 'given') return [{ repository: each.repository, path: each.path, script: each.coverage.revert.script }];
    if (each.coverage.kind === 'framework') return [{ repository: each.repository, path: each.path }];
    return [];
  });
}

/** Os scripts de volta do banco, em texto, para o pull request de reversão e para copiar. */
export function dbRollbackText(scripts: ReadonlyArray<{ repository: string; path: string; undo?: string; script?: string }>): string {
  const b = t.dbRevert.rollback;
  return [
    b.prSection,
    ...scripts.flatMap((each, index) => {
      const head = `${index + 1}. [${each.repository}] ${each.undo ? b.undo(each.path, each.undo) : each.script ? b.script(each.path) : b.framework(each.path)}`;
      return each.script ? [head, '```sql', each.script, '```'] : [head];
    }),
  ].join('\n');
}
