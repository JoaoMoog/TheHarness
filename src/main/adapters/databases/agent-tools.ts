import type { DatabaseService } from '@shared/application/ports';
import type { DatabaseConnection, DatabaseQueryLog } from '@shared/domain/databases/model';
import { DatabaseError, agentsCanRead } from '@shared/domain/databases/model';
import { t } from '@shared/presentation/textos';
import type { ExternalTool } from '../ai/external-tools';

/**
 * As ferramentas de banco que os agentes usam: listar os bancos liberados,
 * procurar tabelas, ver colunas e rodar um SELECT. Cada uma só lê; cada
 * consulta passa pela conferência de SQL e pela transação só de leitura do
 * serviço, e fica no registro ("Consultas feitas" e "O que o Maestro fez").
 */

export interface DatabaseToolsOptions {
  service: DatabaseService;
  /** Os bancos como estão agora. */
  databases(): readonly DatabaseConnection[];
  /** Guarda uma consulta no registro. */
  record(entry: Omit<DatabaseQueryLog, 'id' | 'at'>): void;
  /** A tarefa em que o agente trabalha, para o registro. */
  taskId?: string;
  /** Só estes bancos (a pessoa escolheu na análise). Ausente: todos os liberados. */
  only?: readonly string[];
}

const schema = (properties: Record<string, unknown>, required: string[]): Record<string, unknown> => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});

const asText = (value: unknown): string => JSON.stringify(value);

export function databaseTools(options: DatabaseToolsOptions): ExternalTool[] {
  const allowed = (): DatabaseConnection[] =>
    options.databases().filter((each) => agentsCanRead(each) && (!options.only || options.only.includes(each.id)));
  if (allowed().length === 0) return [];

  const pick = (args: unknown): DatabaseConnection => {
    const id = typeof (args as { banco?: unknown })?.banco === 'string' ? (args as { banco: string }).banco.trim() : '';
    const list = allowed();
    const found = list.find((each) => each.id === id) ?? list.find((each) => each.name.toLowerCase() === id.toLowerCase()) ?? (list.length === 1 && !id ? list[0] : undefined);
    if (!found) throw new DatabaseError('not-found', `Banco "${id}" não está liberado. Use banco_listar.`);
    return found;
  };

  const failed = (error: unknown): { text: string; isError: boolean } => {
    const problem = error instanceof DatabaseError ? error : new DatabaseError('unexpected', String((error as Error)?.message ?? error));
    const said = problem.kind === 'refused' ? (problem.detail ?? 'Recusada.') : `${t.databases.problem[problem.kind]}${problem.detail ? ` (${problem.detail})` : ''}`;
    return { text: said, isError: true };
  };

  const banco = { type: 'string', description: 'O id do banco, como banco_listar mostra.' };

  return [
    {
      name: 'banco_listar',
      source: 'database',
      description: 'Lista os bancos de dados que você pode consultar (só leitura): id, nome, tipo, ambiente e o banco/schema padrão.',
      input_schema: schema({}, []),
      async run() {
        return {
          text: asText(
            allowed().map((each) => ({
              banco: each.id,
              nome: each.name,
              tipo: t.databases.flavor[each.flavor],
              ambiente: t.databases.environment[each.environment],
              schema: each.database || null,
              limite_linhas: each.maxRows,
            })),
          ),
          isError: false,
        };
      },
    },
    {
      name: 'banco_tabelas',
      source: 'database',
      description: 'Procura tabelas e visões de um banco pelo nome (até 300). Devolve schema, nome, linhas estimadas e o comentário.',
      input_schema: schema({ banco, procurar: { type: 'string', description: 'Parte do nome da tabela. Vazio: todas.' } }, ['banco']),
      async run(args, signal) {
        try {
          const database = pick(args);
          const filter = typeof (args as { procurar?: unknown }).procurar === 'string' ? (args as { procurar: string }).procurar : '';
          const tables = await options.service.tables({ database, filter, ...(signal ? { signal } : {}) });
          return { text: asText(tables), isError: false };
        } catch (error) {
          return failed(error);
        }
      },
    },
    {
      name: 'banco_colunas',
      source: 'database',
      description: 'As colunas de uma tabela: nome, tipo, se aceita vazio, chave e comentário. Use "schema.tabela" quando houver mais de um schema.',
      input_schema: schema({ banco, tabela: { type: 'string' } }, ['banco', 'tabela']),
      async run(args, signal) {
        try {
          const database = pick(args);
          const table = String((args as { tabela?: unknown }).tabela ?? '');
          const columns = await options.service.columns({ database, table, ...(signal ? { signal } : {}) });
          return { text: columns.length > 0 ? asText(columns) : `Nenhuma coluna achada para "${table}". Confira o nome com banco_tabelas.`, isError: columns.length === 0 };
        } catch (error) {
          return failed(error);
        }
      },
    },
    {
      name: 'banco_consultar',
      source: 'database',
      description:
        'Roda UMA consulta só de leitura (SELECT, WITH, SHOW, DESCRIBE, EXPLAIN) e devolve as colunas e as linhas, até o limite do banco. Escritas são recusadas. Prefira agregações e LIMIT.',
      input_schema: schema(
        {
          banco,
          sql: { type: 'string', description: 'A consulta, no dialeto do banco (MySQL ou PostgreSQL).' },
          motivo: { type: 'string', description: 'O que você quer descobrir com ela, numa frase (fica no registro para a pessoa).' },
        },
        ['banco', 'sql', 'motivo'],
      ),
      async run(args, signal) {
        let database: DatabaseConnection;
        try {
          database = pick(args);
        } catch (error) {
          return failed(error);
        }
        const sql = String((args as { sql?: unknown }).sql ?? '');
        const why = String((args as { motivo?: unknown }).motivo ?? '').slice(0, 300);
        const base = {
          databaseId: database.id,
          databaseName: database.name,
          environment: database.environment,
          by: 'agent' as const,
          sql: sql.slice(0, 4000),
          ...(why ? { why } : {}),
          ...(options.taskId ? { taskId: options.taskId } : {}),
        };
        try {
          const result = await options.service.query({ database, sql, ...(signal ? { signal } : {}) });
          options.record({ ...base, rows: result.rows.length, ms: result.ms });
          return {
            text: asText({ colunas: result.columns, linhas: result.rows, cortado: result.truncated ? `havia mais de ${database.maxRows} linhas` : false }),
            isError: false,
          };
        } catch (error) {
          const said = failed(error);
          options.record({ ...base, problem: said.text.slice(0, 300) });
          return said;
        }
      },
    },
  ];
}
