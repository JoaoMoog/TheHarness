import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { app, shell } from 'electron';
import { redactText } from '@shared/kernel/redact';
import type { Snapshot } from '@shared/contracts/api';
import { variableDef } from '@shared/domain/connections/variables';
import { t } from '@shared/presentation/textos';
import { diagnosticsDir, motorDir } from '../platform/paths';
import { findAz } from './azure-devops/az';
import { journal, maskMessage, maskUrl } from './journal';
import { MOTOR_VERSION, motorHere } from './ai/motor';

/**
 * "Gerar diagnóstico": o que cada conexão respondeu (Azure DevOps e o Azure
 * CLI, Teams e calendário, AWS, Datadog, bancos de dados, a IA e a
 * atualização do app), a última conferência de verdade e o que já rodou,
 * numa pasta que a pessoa pode enviar. Nenhum token nem senha vai nela, e todo
 * nome (pessoas, a organização, projetos, repositórios, pastas, servidores)
 * vira x e 9.
 */

const KEEP = 10;
const two = (value: number): string => String(value).padStart(2, '0');
const stamp = (now: Date): string =>
  `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}_${two(now.getHours())}-${two(now.getMinutes())}-${two(now.getSeconds())}`;

/** Um valor de Administração, do jeito que ele pode sair do computador. */
function maskedValue(name: string, value: string): string {
  const def = variableDef(name);
  if (!def || def.secret) return '';
  if (def.kind === 'org' || def.kind === 'url') return maskUrl(value);
  // Números, o nome do modelo, a região e a IA escolhida não dizem nada sobre ninguém.
  if (def.kind === 'number' || def.kind === 'choice' || def.kind === 'region' || name === 'COPILOT_MODELO' || name === 'BEDROCK_MODELO') return value;
  return redactText(value);
}

function proofReport(snapshot: Snapshot): unknown {
  const proof = snapshot.proof;
  if (!proof) return undefined;
  return {
    check: proof.check
      ? {
          startedAt: proof.check.startedAt,
          finishedAt: proof.check.finishedAt,
          items: proof.check.items.map((item) => ({
            id: item.id.startsWith('database:') ? 'database' : item.id,
            connection: item.connection,
            status: item.status,
            ms: item.ms,
            ...(item.reason ? { reason: maskMessage(item.reason) } : {}),
            ...(item.detail ? { said: maskMessage(item.detail) } : {}),
          })),
        }
      : undefined,
    use: Object.fromEntries(
      Object.entries(proof.use).map(([feature, use]) => [feature, { ...use, ...(use?.lastProblem ? { lastProblem: maskMessage(use.lastProblem) } : {}) }]),
    ),
    rehearsal: proof.rehearsal,
    rehearsed: (proof.rehearsed ?? []).map((entry) => ({ at: entry.at, lastAt: entry.lastAt, feature: entry.feature, times: entry.times })),
  };
}

export async function writeConnectionDiagnostics(snapshot: Snapshot, now = new Date()): Promise<string> {
  const engine = await motorHere({ cacheDir: motorDir() }).then(
    (path) => (path ? 'found' : 'not downloaded yet'),
    (error: unknown) => `problem: ${maskMessage(String((error as Error)?.message ?? error))}`,
  );
  const report = {
    app: app.getVersion(),
    system: `${process.platform} ${process.arch} ${process.getSystemVersion()}`,
    at: now.toISOString(),
    connections: snapshot.connections.map((connection) => ({
      id: connection.id,
      status: connection.status,
      method: connection.method,
      account: connection.account ? redactText(connection.account) : undefined,
      problem: connection.problem ? { kind: connection.problem.kind, said: connection.problem.detail ? maskMessage(connection.problem.detail) : undefined } : undefined,
      checkedAt: connection.checkedAt,
    })),
    variables: snapshot.variables.map((variable) => ({
      name: variable.name,
      source: variable.source,
      set: variable.set,
      ...(variable.value !== undefined && variable.source !== 'default' ? { value: maskedValue(variable.name, variable.value) } : {}),
    })),
    found: {
      azureProjects: snapshot.azureProjects.length,
      systems: snapshot.systems.length,
      systemsWithAi: snapshot.systems.filter((system) => system.aiAllowed).length,
      repositories: snapshot.repositories.length,
      cloned: snapshot.repositories.filter((repository) => repository.localPath).length,
    },
    teams: { homologGroup: snapshot.variables.some((variable) => variable.name === 'TEAMS_HOMOLOGACAO_GRUPO' && variable.set) },
    aws: {
      cost: snapshot.awsCost
        ? { at: snapshot.awsCost.at, days: snapshot.awsCost.days.length, ...(snapshot.awsCost.problem ? { problem: maskMessage(snapshot.awsCost.problem) } : {}) }
        : undefined,
      incidents: snapshot.incidents?.length ?? 0,
    },
    datadog: snapshot.datadog
      ? {
          readAt: snapshot.datadog.readAt,
          site: snapshot.datadog.site,
          services: snapshot.datadog.services.length,
          logs: snapshot.datadog.logs,
          ...(snapshot.datadog.problem ? { problem: maskMessage(snapshot.datadog.problem) } : {}),
        }
      : undefined,
    // Os bancos: o tipo, o ambiente e como foi a última entrada. O servidor, o usuário e o nome viram x e 9; a senha nunca está aqui.
    databases: (snapshot.databases ?? []).map((database) => ({
      flavor: database.flavor,
      environment: database.environment,
      auth: database.auth,
      ssl: database.ssl,
      host: redactText(database.host),
      port: database.port,
      passwordKept: database.passwordKept,
      agents: database.agents,
      ...(database.checked
        ? {
            checked: {
              at: database.checked.at,
              ok: database.checked.ok,
              version: database.checked.version,
              canWrite: database.checked.canWrite,
              ...(database.checked.problem ? { problem: { kind: database.checked.problem.kind, said: database.checked.problem.detail ? maskMessage(database.checked.problem.detail) : undefined } } : {}),
            },
          }
        : {}),
    })),
    appUpdate: snapshot.appUpdate
      ? { status: snapshot.appUpdate.status, version: snapshot.appUpdate.version, problem: snapshot.appUpdate.problem, detail: snapshot.appUpdate.detail ? maskMessage(snapshot.appUpdate.detail) : undefined }
      : undefined,
    // Pôr à prova: a última conferência, o que já rodou de verdade e o que o ensaio segurou (só o que e quando).
    proof: proofReport(snapshot),
    azureCli: findAz()?.kind ?? 'not found',
    copilotEngine: { version: MOTOR_VERSION, engine },
    journal: journal(),
  };

  const root = diagnosticsDir();
  const folder = join(root, `conexoes_${stamp(now)}`);
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, 'conexoes.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  await writeFile(join(folder, 'LEIA-ME.txt'), `${t.connections.diagnosticsReadme}\n`, 'utf8');

  // Só os mais recentes ficam guardados.
  const folders = (await readdir(root, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && entry.name.startsWith('conexoes_'))
    .map((entry) => entry.name)
    .sort();
  for (const old of folders.slice(0, Math.max(0, folders.length - KEEP))) await rm(join(root, old), { recursive: true, force: true });
  return folder;
}

/** Grava o diagnóstico e mostra a pasta; nos testes, a pasta não é aberta. */
export async function saveConnectionDiagnostics(snapshot: Snapshot): Promise<string> {
  const folder = await writeConnectionDiagnostics(snapshot);
  if (process.env['HARNESS_TEST'] !== '1') await shell.openPath(folder);
  return folder;
}
