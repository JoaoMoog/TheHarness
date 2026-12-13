import type { DatabaseService } from '../../application/ports';
import type { DataAnalysisAnswer } from '../../domain/databases/analysis';
import type { DatabaseColumn, DatabaseConnection, DatabaseQueryLog, DatabaseTable, DbeaverConnection, QueryResult } from '../../domain/databases/model';
import { DatabaseError, engineOf } from '../../domain/databases/model';
import { checkReadOnlySql } from '../../domain/databases/sql-guard';
import { t } from '../../presentation/textos';

/**
 * Os bancos de dados do exemplo: um de homologação liberado para os agentes,
 * um de produção que ainda pede o "sim", e um de dev trazido do DBeaver. O
 * banco de mentira responde às consultas com tabelas de pedidos e pagamentos,
 * e recusa o que não é só leitura, como o de verdade.
 */

const minutesBefore = (now: Date, minutes: number): string => new Date(now.getTime() - minutes * 60_000).toISOString();

export function sampleDatabases(now: Date): DatabaseConnection[] {
  return [
    {
      id: 'pagamentos-homologacao',
      name: 'Pagamentos — homologação',
      flavor: 'aurora-mysql',
      host: 'pagamentos-hml.cluster-c1a2b3.sa-east-1.rds.amazonaws.com',
      port: 3306,
      database: 'pagamentos',
      user: 'maestro_leitura',
      auth: 'password',
      ssl: 'require',
      environment: 'hml',
      agents: true,
      passwordKept: true,
      maxRows: 200,
      timeoutSeconds: 20,
      checked: { at: minutesBefore(now, 35), ok: true, version: '8.0.mysql_aurora.3.05.2', tables: 42, canWrite: false },
    },
    {
      id: 'pagamentos-producao',
      name: 'Pagamentos — produção (réplica)',
      flavor: 'aurora-mysql',
      host: 'pagamentos-prd.cluster-ro-c1a2b3.sa-east-1.rds.amazonaws.com',
      port: 3306,
      database: 'pagamentos',
      user: 'maestro_leitura',
      auth: 'aws-iam',
      ssl: 'require',
      environment: 'prod',
      agents: false,
      passwordKept: false,
      maxRows: 100,
      timeoutSeconds: 15,
      checked: { at: minutesBefore(now, 60 * 26), ok: true, version: '8.0.mysql_aurora.3.05.2', tables: 42, canWrite: false },
    },
    {
      id: 'portal-dev',
      name: 'Portal — dev',
      flavor: 'postgres',
      host: 'portal-dev.interno.empresa.com.br',
      port: 5432,
      database: 'portal',
      user: 'dev',
      auth: 'password',
      ssl: 'off',
      environment: 'dev',
      agents: false,
      passwordKept: true,
      maxRows: 200,
      timeoutSeconds: 20,
      from: 'dbeaver',
      checked: { at: minutesBefore(now, 60 * 50), ok: true, version: '16.4', tables: 118, canWrite: true },
    },
  ];
}

export function sampleDatabaseLog(now: Date): DatabaseQueryLog[] {
  return [
    {
      id: 'cq-3',
      at: minutesBefore(now, 18),
      databaseId: 'pagamentos-homologacao',
      databaseName: 'Pagamentos — homologação',
      environment: 'hml',
      by: 'agent',
      why: 'Quantos boletos ficaram presos em "processando" na última semana',
      sql: "SELECT status, COUNT(*) AS total FROM boletos WHERE criado_em >= NOW() - INTERVAL 7 DAY GROUP BY status",
      rows: 4,
      ms: 182,
    },
    {
      id: 'cq-2',
      at: minutesBefore(now, 19),
      databaseId: 'pagamentos-homologacao',
      databaseName: 'Pagamentos — homologação',
      environment: 'hml',
      by: 'agent',
      why: 'Ver as colunas de boletos antes de consultar',
      sql: "SELECT id, status, valor, criado_em FROM boletos WHERE status = 'processando' ORDER BY criado_em DESC LIMIT 20",
      rows: 20,
      ms: 96,
    },
    {
      id: 'cq-1',
      at: minutesBefore(now, 60 * 3),
      databaseId: 'portal-dev',
      databaseName: 'Portal — dev',
      environment: 'dev',
      by: 'you',
      sql: 'SELECT COUNT(*) FROM pedidos',
      rows: 1,
      ms: 41,
    },
  ];
}

export const SAMPLE_DBEAVER: DbeaverConnection[] = [
  { dbeaverId: 'mysql8-1', name: 'Pagamentos HML', flavor: 'aurora-mysql', driver: 'mysql8', host: 'pagamentos-hml.cluster-c1a2b3.sa-east-1.rds.amazonaws.com', port: 3306, database: 'pagamentos', user: 'maestro_leitura', hasPassword: true, project: 'General', environment: 'hml', ssl: true },
  { dbeaverId: 'mysql8-2', name: 'Cobrança HML', flavor: 'aurora-mysql', driver: 'mysql8', host: 'cobranca-hml.cluster-c1a2b3.sa-east-1.rds.amazonaws.com', port: 3306, database: 'cobranca', user: 'leitura', hasPassword: true, project: 'General', environment: 'hml', ssl: true },
  { dbeaverId: 'postgres-jdbc-1', name: 'Relatórios (dev)', flavor: 'postgres', driver: 'postgres-jdbc', host: 'relatorios-dev.interno.empresa.com.br', port: 5432, database: 'relatorios', user: 'dev', hasPassword: false, project: 'General', environment: 'dev', ssl: false },
  { dbeaverId: 'sqlserver-1', name: 'ERP legado', driver: 'microsoft', host: 'erp.interno.empresa.com.br', port: 1433, database: 'ERP', user: 'consulta', hasPassword: true, project: 'Legado', environment: 'prod', ssl: false },
  { dbeaverId: 'mysql8-3', name: 'Cadastro (túnel)', flavor: 'mysql', driver: 'mysql8', host: '10.0.3.14', port: 3306, database: 'cadastro', user: 'leitura', hasPassword: true, project: 'General', environment: 'prod', ssl: false, ssh: { host: 'bastion.empresa.com.br', port: 22, user: 'ec2-user', auth: 'key', keyPath: 'C:\\Users\\voce\\.ssh\\id_ed25519', hasSecret: false } },
  { dbeaverId: 'postgres-jdbc-2', name: 'Analytics (salto)', flavor: 'postgres', driver: 'postgres-jdbc', host: '10.0.9.20', port: 5432, database: 'analytics', user: 'leitura', hasPassword: true, project: 'General', environment: 'hml', ssl: false, ssh: { host: 'bastion2.empresa.com.br', port: 22, user: 'ops', auth: 'password', hasSecret: true, unsupported: 'jump' } },
];

const TABLES: DatabaseTable[] = [
  { schema: 'pagamentos', name: 'boletos', rows: 182_430, comment: 'Boletos emitidos' },
  { schema: 'pagamentos', name: 'pagamentos', rows: 951_220 },
  { schema: 'pagamentos', name: 'pedidos', rows: 412_008, comment: 'Pedidos do portal' },
  { schema: 'pagamentos', name: 'cupons', rows: 318 },
  { schema: 'pagamentos', name: 'clientes', rows: 88_115 },
  { schema: 'pagamentos', name: 'webhooks_banco', rows: 1_204_551, comment: 'Retornos do banco' },
];

const COLUMNS: Record<string, DatabaseColumn[]> = {
  boletos: [
    { name: 'id', type: 'bigint', nullable: false, key: 'PRI' },
    { name: 'pedido_id', type: 'bigint', nullable: false, key: 'MUL' },
    { name: 'status', type: "enum('emitido','processando','pago','cancelado')", nullable: false },
    { name: 'valor', type: 'decimal(12,2)', nullable: false },
    { name: 'criado_em', type: 'datetime', nullable: false },
    { name: 'pago_em', type: 'datetime', nullable: true },
  ],
  pedidos: [
    { name: 'id', type: 'bigint', nullable: false, key: 'PRI' },
    { name: 'cliente_id', type: 'bigint', nullable: false, key: 'MUL' },
    { name: 'total', type: 'decimal(12,2)', nullable: false },
    { name: 'cupom', type: 'varchar(40)', nullable: true },
    { name: 'criado_em', type: 'datetime', nullable: false },
  ],
};

/** O que o banco de mentira responde a um SELECT: uma contagem por status, ou algumas linhas de boletos. */
function pretendRows(sql: string): QueryResult {
  if (/count\s*\(/i.test(sql) && /group\s+by/i.test(sql)) {
    return { columns: ['status', 'total'], rows: [['pago', 1820], ['emitido', 312], ['processando', 47], ['cancelado', 21]], truncated: false, ms: 182 };
  }
  if (/count\s*\(/i.test(sql)) return { columns: ['COUNT(*)'], rows: [[412008]], truncated: false, ms: 41 };
  const rows: QueryResult['rows'] = Array.from({ length: 12 }, (_, index) => [
    90_412 - index * 7,
    51_200 + index,
    index % 4 === 0 ? 'processando' : 'pago',
    Number((120 + index * 13.5).toFixed(2)),
    `2026-12-${String(11 - (index % 5)).padStart(2, '0')} ${String(9 + index).padStart(2, '0')}:14:00`,
  ]);
  return { columns: ['id', 'pedido_id', 'status', 'valor', 'criado_em'], rows, truncated: false, ms: 96 };
}

export function pretendDatabaseService(delay: number): DatabaseService {
  const wait = (factor: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, delay * factor));
  return {
    async test({ database }) {
      await wait(1);
      if (database.auth === 'password' && !database.passwordKept) throw new DatabaseError('no-password');
      // O túnel de mentira: um servidor SSH com sempre a mesma chave.
      const sshHostKey = database.ssh ? 'SHA256:Qk1hZXN0cm9EZU1lbnRpcmFTU0hTZXJ2aWRvcjEy' : undefined;
      if (database.ssh?.hostKey && database.ssh.hostKey !== sshHostKey) throw new DatabaseError('ssh-host-key');
      return { ...(sshHostKey ? { sshHostKey } : {}), version: engineOf(database.flavor) === 'postgres' ? '16.4' : '8.0.mysql_aurora.3.05.2', tables: engineOf(database.flavor) === 'postgres' ? 118 : 42, canWrite: database.environment === 'dev' };
    },
    async query({ database, sql }) {
      await wait(0.5);
      const checked = checkReadOnlySql(sql, engineOf(database.flavor));
      if (!checked.ok) throw new DatabaseError('refused', t.databases.refusedBy(t.databases.refused[checked.refusal], checked.word));
      const result = pretendRows(checked.sql);
      return { ...result, rows: result.rows.slice(0, database.maxRows), truncated: result.rows.length > database.maxRows };
    },
    async tables({ filter }) {
      await wait(0.3);
      const term = (filter ?? '').toLowerCase();
      return TABLES.filter((table) => table.name.includes(term));
    },
    async columns({ table }) {
      await wait(0.3);
      return COLUMNS[table.split('.').pop() ?? ''] ?? [];
    },
    async readDbeaver() {
      await wait(0.8);
      return { looked: ['C:\\Users\\voce\\AppData\\Roaming\\DBeaverData\\workspace6'], found: SAMPLE_DBEAVER };
    },
    async adoptDbeaverPassword({ dbeaverId }) {
      return SAMPLE_DBEAVER.some((each) => each.dbeaverId === dbeaverId && each.hasPassword);
    },
    async forgetPassword() {},
  };
}

/** A resposta do analista de dados de mentira. */
export function pretendAnalysis(databaseName: string): DataAnalysisAnswer {
  return {
    answer: `Na última semana, 47 boletos ficaram presos em "processando" em ${databaseName}: 39 deles têm o retorno do banco recebido, mas o status não foi atualizado. O problema começou em 09/12, depois da subida 2.14.`,
    findings: [
      '47 boletos em "processando" há mais de 1 hora (de 2.200 emitidos na semana).',
      '39 desses têm um retorno "pago" em webhooks_banco, recebido em até 5 minutos.',
      'Nenhum caso antes de 09/12 às 18h; todos depois disso.',
      'Exemplos: boletos 90412, 90405, 90398.',
    ],
    queries: [
      {
        database: databaseName,
        sql: "SELECT status, COUNT(*) AS total FROM boletos WHERE criado_em >= NOW() - INTERVAL 7 DAY GROUP BY status",
        showed: '47 boletos em "processando" na semana.',
      },
      {
        database: databaseName,
        sql: "SELECT b.id, w.recebido_em FROM boletos b JOIN webhooks_banco w ON w.boleto_id = b.id AND w.situacao = 'pago' WHERE b.status = 'processando' AND b.criado_em >= NOW() - INTERVAL 7 DAY LIMIT 50",
        showed: '39 deles já têm o retorno "pago" do banco.',
      },
    ],
    caveats: ['Os números são de homologação; produção pode ter outro volume.'],
    next: ['Abrir um bug para o processamento do retorno do banco (o status não muda depois do webhook).', 'Avisar quem pediu que os 39 boletos foram pagos de fato.'],
    confidence: 'high',
  };
}
