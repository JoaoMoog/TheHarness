import type { DatabaseService } from '@shared/application/ports';
import type { DatabaseConnection } from '@shared/domain/databases/model';
import { readFile } from 'node:fs/promises';
import { DatabaseError, databasePasswordName, databaseSshSecretName, engineOf } from '@shared/domain/databases/model';
import { checkReadOnlySql } from '@shared/domain/databases/sql-guard';
import { t } from '@shared/presentation/textos';
import type { AwsCredentials } from '../aws/cloudwatch';
import { rdsAuthToken, regionOfHost } from './aws-iam';
import { scanDbeaver } from './dbeaver';
import type { FoundWithPassword } from './dbeaver';
import { listColumns, listTables, runQuery, testConnection } from './drivers';
import type { DriverOptions, Password } from './drivers';

/**
 * Os bancos de dados de verdade, do jeito que o motor os pede. A senha de cada
 * banco é lida do cofre aqui mesmo (o motor nunca a vê); o login pelo IAM
 * pede um token novo à AWS a cada conexão.
 */

export interface DatabaseServiceOptions {
  /** Lê um segredo do cofre. */
  secret(name: string): string | undefined;
  /** Guarda (ou apaga, com null) um segredo no cofre. */
  keepSecret(name: string, value: string | null): Promise<void>;
  /** As credenciais da AWS do app (as do Polly e do CloudWatch), para o login pelo IAM. */
  awsCredentials?(): Promise<AwsCredentials>;
  /** A região da AWS quando o endereço não diz. */
  awsRegion?(): string | undefined;
  /** Onde procurar o DBeaver (os testes passam uma pasta de mentira). */
  dbeaverWorkspaces?: string[];
  note?: (what: string, detail?: Record<string, unknown>) => void;
  driver?: DriverOptions;
}

export function createDatabaseService(options: DatabaseServiceOptions): DatabaseService {
  const passwordFor = (database: DatabaseConnection): Password => async () => {
    if (database.auth === 'password') return options.secret(databasePasswordName(database.id));
    const region = regionOfHost(database.host) ?? options.awsRegion?.();
    if (!options.awsCredentials || !region) throw new DatabaseError('aws', region ? undefined : 'Sem região.');
    try {
      return await rdsAuthToken({ host: database.host, port: database.port, user: database.user, region, credentials: await options.awsCredentials() });
    } catch (error) {
      throw new DatabaseError('aws', (error as Error).message?.slice(0, 200));
    }
  };

  /** O login do túnel SSH: a senha (ou a frase da chave) do cofre e a chave privada, lida do arquivo só agora. */
  const driverFor = (database: DatabaseConnection): DriverOptions => ({
    ...options.driver,
    ...(database.ssh
      ? {
          tunnel: async () => {
            const ssh = database.ssh!;
            const secret = options.secret(databaseSshSecretName(database.id));
            if (ssh.auth !== 'key') return secret ? { secret } : {};
            const privateKey = ssh.keyPath ? await readFile(ssh.keyPath).catch(() => undefined) : undefined;
            return { ...(secret ? { secret } : {}), ...(privateKey ? { privateKey } : {}) };
          },
        }
      : {}),
  });

  /** A última leitura do DBeaver, com as senhas, só neste processo, para "Trazer" não ler tudo de novo. */
  let lastScan: FoundWithPassword[] = [];

  return {
    async test({ database }) {
      const started = Date.now();
      try {
        const result = await testConnection(database, passwordFor(database), driverFor(database));
        options.note?.('database tested', { engine: engineOf(database.flavor), ms: Date.now() - started, canWrite: result.canWrite, ssh: Boolean(database.ssh) });
        return result;
      } catch (error) {
        options.note?.('database test failed', { engine: engineOf(database.flavor), kind: (error as DatabaseError).kind });
        throw error;
      }
    },

    async query({ database, sql, signal }) {
      const checked = checkReadOnlySql(sql, engineOf(database.flavor));
      if (!checked.ok) throw new DatabaseError('refused', t.databases.refusedBy(t.databases.refused[checked.refusal], checked.word));
      return runQuery(database, checked.sql, passwordFor(database), driverFor(database), signal);
    },

    tables: ({ database, filter, signal }) => listTables(database, passwordFor(database), filter ?? '', driverFor(database), signal),
    columns: ({ database, table, signal }) => listColumns(database, passwordFor(database), table, driverFor(database), signal),

    async readDbeaver() {
      const scan = await scanDbeaver(options.dbeaverWorkspaces);
      lastScan = scan.found;
      options.note?.('dbeaver read', { found: scan.found.length });
      // Sem as senhas: elas não saem deste processo.
      return { looked: scan.looked, found: scan.found.map(({ password: _password, sshSecret: _sshSecret, ...rest }) => rest) };
    },

    async adoptDbeaverPassword({ dbeaverId, project, databaseId }) {
      let found = lastScan.find((each) => each.dbeaverId === dbeaverId && each.project === project);
      if (!found) {
        lastScan = (await scanDbeaver(options.dbeaverWorkspaces)).found;
        found = lastScan.find((each) => each.dbeaverId === dbeaverId && each.project === project);
      }
      if (!found) return false;
      // A senha do túnel (ou a frase da chave) vai junto, com o nome do banco novo.
      if (found.sshSecret) await options.keepSecret(databaseSshSecretName(databaseId), found.sshSecret);
      if (!found.password) return false;
      await options.keepSecret(databasePasswordName(databaseId), found.password);
      return true;
    },

    async forgetPassword(databaseId) {
      await options.keepSecret(databasePasswordName(databaseId), null);
      await options.keepSecret(databaseSshSecretName(databaseId), null);
    },
  };
}
