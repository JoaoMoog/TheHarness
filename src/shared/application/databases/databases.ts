import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { DatabaseConnection, DatabaseQueryLog, PrevalidationProblem, Task } from '../../domain/model';
import type { DataAnalysis } from '../../domain/databases/analysis';
import { DatabaseError, agentsCanRead, isDatabasePasswordName, isDatabaseSshSecretName, DATABASE_SECRET_PREFIX, DATABASE_SSH_SECRET_PREFIX } from '../../domain/databases/model';
import { alreadyHere, canBring, draftFromDbeaver } from '../../domain/databases/dbeaver';
import { applyDraft, draftProblems, logQuery } from '../../domain/databases/rules';
import { aiTarget, modelFor } from '../../domain/ai/ai-provider';
import { guideText } from '../../domain/ai/agent-guides';
import { withTaskSpend } from '../../domain/tasks/cost';
import { changeTask } from '../../domain/connections/connected-state';
import { variableValue } from '../../domain/connections/variables';
import { recordDone } from '../../domain/control/done';
import { noteLabel, pickNotes, systemSummary } from '../../domain/brain/brain-search';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import { aiOf } from '../ai/ai';
import { ConnectError, NotAvailableError, PrevalidationError, isAbort } from '../ports';
import type { Services } from '../ports';

/**
 * Os bancos de dados, do lado do motor: guardar, testar, trazer do DBeaver,
 * "Experimentar uma consulta", o registro do que foi consultado e "Analisar
 * com o banco" numa tarefa. Quem fala com o banco é o serviço (`DatabaseService`),
 * sempre só lendo; a senha vai direto ao cofre e nunca passa por aqui.
 */

export interface DatabasesHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** Quanto tempo a análise pode levar antes de ser parada. */
  timeoutMs?: number;
  progressEveryMs?: number;
}

export type DatabaseActions = Pick<
  MaestroApi,
  | 'saveDatabase'
  | 'removeDatabase'
  | 'testDatabase'
  | 'findDbeaverConnections'
  | 'importDbeaverConnections'
  | 'runDatabaseQuery'
  | 'databaseTables'
  | 'databaseColumns'
  | 'analyzeWithDatabase'
  | 'stopDataAnalysis'
> & {
  /** Uma consulta que um agente fez (pelas ferramentas de banco): vai para o registro e para "O que o Maestro fez". */
  recordDatabaseQuery(entry: Omit<DatabaseQueryLog, 'id' | 'at'>): void;
  /** Começa "Analisar com o banco" e devolve quando termina (para os testes e os fluxos). */
  beginAnalysis(taskId: string, ask: { question: string; databaseIds: readonly string[] }): { done: Promise<void> };
  dispose(): void;
};

const ANALYSIS_TIMEOUT_MS = 10 * 60_000;
const PROGRESS_EVERY_MS = 700;
const DEFAULT_CREDITS = 50;

/** O que a tela mostra de um erro do banco: o tipo em palavras simples e, quando ajuda, o que o banco disse. */
export function databaseMessage(error: unknown): string {
  if (error instanceof DatabaseError) {
    if (error.kind === 'refused') return error.detail ?? t.databases.refused['not-a-read'];
    const base = t.databases.problem[error.kind];
    return error.detail && error.kind !== 'no-password' ? `${base} (${error.detail})` : base;
  }
  return error instanceof Error ? error.message : String(error);
}

/** Um erro que atravessa a ponte só com a mensagem: o tipo vai na frente, para a tela reconhecer. */
const asError = (error: unknown): Error => new Error(databaseMessage(error));

export function databaseActions(host: DatabasesHost): DatabaseActions {
  const { read, write, services } = host;
  const runs = new Map<string, { runId: string; controller: AbortController }>();
  let disposed = false;

  const find = (id: string): DatabaseConnection => {
    const found = read().databases?.find((each) => each.id === id);
    if (!found) throw new Error(`Unknown database "${id}".`);
    return found;
  };
  const need = () => {
    if (!services.databases) throw new NotAvailableError('databases');
    return services.databases;
  };
  const setDatabases = (databases: DatabaseConnection[]): void => write({ ...read(), databases });

  function record(entry: Omit<DatabaseQueryLog, 'id' | 'at'>): void {
    const context = host.context();
    const logged: DatabaseQueryLog = { id: context.newId('cq'), at: context.now, ...entry };
    let next: Snapshot = { ...read(), databaseLog: logQuery(read().databaseLog, logged) };
    // O que um agente consultou fica também em "O que o Maestro fez" (sem Desfazer: nada mudou no banco).
    if (entry.by === 'agent') {
      next = recordDone(
        next,
        {
          kind: 'db-query',
          text: entry.problem ? `${t.databases.log.title}: ${entry.databaseName} — ${entry.problem}` : t.databases.agent.doneOn(entry.databaseName, t.databases.environment[entry.environment], entry.rows ?? 0),
          ...(entry.taskId ? { taskId: entry.taskId } : {}),
        },
        context,
      );
    }
    write(next);
  }

  /* ---------------------------------------------------------- guardar */

  async function saveDatabase(draft: Parameters<MaestroApi['saveDatabase']>[0]): Promise<string> {
    const databases = read().databases ?? [];
    const existing = draft.id ? databases.find((each) => each.id === draft.id) : undefined;
    const problems = draftProblems(draft, existing);
    if (problems.length > 0) throw new Error(problems.map((problem) => t.databases.form.problems[problem]).join(' '));
    const saved = applyDraft(databases, draft, host.context().now);
    setDatabases(saved.databases);
    return saved.id;
  }

  async function removeDatabase(id: string): Promise<void> {
    const database = find(id);
    if (database.passwordKept) await services.databases?.forgetPassword(id).catch(() => undefined);
    setDatabases((read().databases ?? []).filter((each) => each.id !== id));
  }

  async function testDatabase(id: string): Promise<void> {
    const database = find(id);
    const at = host.context().now;
    const keep = (checked: DatabaseConnection['checked']): void =>
      setDatabases((read().databases ?? []).map((each) => (each.id === id ? { ...each, ...(checked ? { checked } : {}) } : each)));
    try {
      const result = await need().test({ database });
      keep({ at, ok: true, version: result.version, tables: result.tables, canWrite: result.canWrite });
      // O primeiro teste que deu certo guarda a impressão digital do servidor SSH: dali em diante, outro servidor é recusado.
      if (result.sshHostKey && database.ssh && !database.ssh.hostKey) {
        setDatabases((read().databases ?? []).map((each) => (each.id === id && each.ssh ? { ...each, ssh: { ...each.ssh, hostKey: result.sshHostKey } } : each)));
      }
    } catch (error) {
      if (error instanceof NotAvailableError) throw error;
      const problem = error instanceof DatabaseError && error.kind !== 'refused' ? { kind: error.kind, ...(error.detail ? { detail: error.detail.slice(0, 300) } : {}) } : { kind: 'unexpected' as const, detail: databaseMessage(error).slice(0, 300) };
      keep({ at, ok: false, problem });
    }
  }

  /* --------------------------------------------------------- DBeaver */

  async function findDbeaverConnections() {
    return need().readDbeaver();
  }

  async function importDbeaverConnections(picked: ReadonlyArray<{ dbeaverId: string; project: string }>): Promise<{ added: number; withPassword: number }> {
    const service = need();
    const scan = await service.readDbeaver();
    let added = 0;
    let withPassword = 0;
    for (const choice of picked) {
      const found = scan.found.find((each) => each.dbeaverId === choice.dbeaverId && each.project === choice.project);
      if (!found || !canBring(found) || alreadyHere(found, read().databases ?? [])) continue;
      const draft = draftFromDbeaver(found);
      if (!draft || draftProblems(draft).length > 0) continue;
      const saved = applyDraft(read().databases ?? [], draft, host.context().now);
      setDatabases(saved.databases);
      added += 1;
      // A senha vai do DBeaver direto ao cofre, no processo do computador; o cofre avisa o motor que ela está lá.
      if ((found.hasPassword || found.ssh?.hasSecret) && (await service.adoptDbeaverPassword({ dbeaverId: found.dbeaverId, project: found.project, databaseId: saved.id }).catch(() => false))) withPassword += 1;
    }
    return { added, withPassword };
  }

  /* --------------------------------------------- Experimentar uma consulta */

  async function runDatabaseQuery(id: string, sql: string) {
    const database = find(id);
    const base = { databaseId: id, databaseName: database.name, environment: database.environment, by: 'you' as const, sql: sql.slice(0, 4000) };
    try {
      const result = await need().query({ database, sql });
      record({ ...base, rows: result.rows.length, ms: result.ms });
      return result;
    } catch (error) {
      if (error instanceof NotAvailableError) throw error;
      record({ ...base, problem: databaseMessage(error).slice(0, 300) });
      throw asError(error);
    }
  }

  async function databaseTables(id: string, filter?: string) {
    try {
      return await need().tables({ database: find(id), ...(filter ? { filter } : {}) });
    } catch (error) {
      throw error instanceof NotAvailableError ? error : asError(error);
    }
  }

  async function databaseColumns(id: string, table: string) {
    try {
      return await need().columns({ database: find(id), table });
    } catch (error) {
      throw error instanceof NotAvailableError ? error : asError(error);
    }
  }

  /* ------------------------------------------------ Analisar com o banco */

  const changeAnalysis = (snapshot: Snapshot, taskId: string, runId: string, change: (run: DataAnalysis, task: Task) => Task): Snapshot =>
    changeTask(snapshot, taskId, (task) => (task.dataAnalysis?.runId === runId ? change(task.dataAnalysis, task) : task));

  function problemOf(error: unknown, timedOut: boolean): PrevalidationProblem {
    if (timedOut) return 'timeout';
    if (error instanceof PrevalidationError) return error.kind;
    if (error instanceof ConnectError && error.kind === 'copilot-policy') return 'policy';
    if (error instanceof ConnectError && error.kind === 'offline') return 'offline';
    return 'unexpected';
  }

  /** Começa a análise; a tarefa mostra em que pé ela está. `done` resolve quando termina, de qualquer jeito. */
  function beginAnalysis(taskId: string, ask: { question: string; databaseIds: readonly string[] }): { done: Promise<void> } {
    const snapshot = read();
    const provider = aiOf(services, snapshot);
    const ai = provider?.service;
    if (!ai?.analyzeData) throw new NotAvailableError('analyzeWithDatabase');
    const task = snapshot.tasks.find((each) => each.id === taskId);
    if (!task) throw new Error(`Unknown task "${taskId}".`);
    const context = host.context();
    const runId = context.newId('an');
    const question = ask.question.trim().slice(0, 4000) || task.title;
    const databases = (snapshot.databases ?? []).filter((each) => agentsCanRead(each) && ask.databaseIds.includes(each.id));
    runs.get(taskId)?.controller.abort();
    write(
      changeTask(read(), taskId, (current) => ({
        ...current,
        dataAnalysis: { runId, status: 'running', startedAt: context.now, progress: t.databases.analysis.reading, question, databaseIds: databases.map((each) => each.id) },
      })),
    );
    const fail = (problem: DataAnalysis['problem']): void =>
      write(
        changeAnalysis(read(), taskId, runId, (run, current) => ({
          ...current,
          history: [{ at: host.context().now, text: t.databases.analysis.history.failed }, ...current.history],
          dataAnalysis: { ...run, status: 'failed', progress: undefined, finishedAt: host.context().now, ...(problem ? { problem } : {}) },
        })),
      );
    if (databases.length === 0) {
      fail('no-database');
      return { done: Promise.resolve() };
    }

    // O código ajuda a entender as tabelas, quando a tarefa tem sistema e a IA pode ler o código dele.
    const system = snapshot.systems.find((each) => each.id === task.systemId);
    const repositories = system?.aiAllowed ? snapshot.repositories.filter((repository) => system.repositoryIds.includes(repository.id) && repository.localPath) : [];
    const followUps = snapshot.pending.filter((item) => item.taskId === task.id).map((item) => item.text);
    const summary = system ? systemSummary(snapshot.brain, system.id) : [];
    const inSummary = new Set(summary.map((note) => note.id));
    const matching = system
      ? pickNotes(snapshot.brain, { systemId: system.id, repositoryIds: repositories.map((repository) => repository.id), text: question, exclude: inSummary })
      : [];
    const instructions = guideText(snapshot.settings, 'analyst');

    const controller = new AbortController();
    runs.set(taskId, { runId, controller });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, host.timeoutMs ?? ANALYSIS_TIMEOUT_MS);
    let last = 0;
    const progress = (text: string): void => {
      const at = Date.now();
      if (at - last < (host.progressEveryMs ?? PROGRESS_EVERY_MS)) return;
      last = at;
      write(changeAnalysis(read(), taskId, runId, (run, current) => (run.status === 'running' ? { ...current, dataAnalysis: { ...run, progress: text } } : current)));
    };
    const cost = { taskId, kind: 'analysis' as const, provider: aiTarget(snapshot) };
    const spend = (credits: number): void => {
      if (credits <= 0) return;
      const now = read();
      write(withTaskSpend({ ...now, aiUsage: { ...now.aiUsage, used: now.aiUsage.used + Math.ceil(credits) } }, taskId, { ...cost, credits, at: host.context().now }));
    };
    const ranSince = (since: string): number => (read().databaseLog ?? []).filter((entry) => entry.taskId === taskId && entry.by === 'agent' && entry.at >= since).length;

    const done = (async () => {
      try {
        const answer = await ai.analyzeData!(
          {
            taskId,
            task: { title: task.title, summary: task.summary, acceptance: task.acceptance, requestedBy: task.requestedBy, followUps },
            ...(system ? { systemName: system.name } : {}),
            repositories: repositories.map((repository) => ({ name: repository.name, path: repository.localPath, branch: repository.localBranch })),
            notes: [...summary, ...matching].map((note) => ({ id: note.id, text: note.text, label: noteLabel(note), ...(inSummary.has(note.id) ? { summary: true } : {}) })),
            model: modelFor(snapshot, 'analyst'),
            maxCredits: Number(variableValue(snapshot.variables, 'COPILOT_LIMITE_CREDITOS')) || DEFAULT_CREDITS,
            ...(instructions ? { instructions } : {}),
            question,
            databases: databases.map((each) => ({ id: each.id, name: each.name, flavor: t.databases.flavor[each.flavor], environment: t.databases.environment[each.environment], database: each.database })),
          },
          progress,
          controller.signal,
        );
        if (controller.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
        const now = host.context().now;
        write(
          changeAnalysis(read(), taskId, runId, (run, current) => ({
            ...current,
            history: [{ at: now, text: t.databases.analysis.history.done(ranSince(run.startedAt)) }, ...current.history],
            dataAnalysis: {
              runId,
              status: 'done',
              startedAt: run.startedAt,
              finishedAt: now,
              question: run.question,
              databaseIds: run.databaseIds,
              answer: answer.answer,
              findings: answer.findings,
              queries: answer.queries,
              caveats: answer.caveats,
              next: answer.next,
              confidence: answer.confidence,
              ran: ranSince(run.startedAt),
              credits: answer.credits,
              model: answer.model,
            },
          })),
        );
        spend(answer.credits);
      } catch (error) {
        if (error instanceof PrevalidationError) spend(error.credits);
        if (!timedOut && (controller.signal.aborted || isAbort(error))) {
          write(
            changeAnalysis(read(), taskId, runId, (run, current) => ({
              ...current,
              dataAnalysis: { ...run, status: disposed ? 'interrupted' : 'cancelled', progress: undefined, finishedAt: host.context().now },
            })),
          );
          return;
        }
        fail(problemOf(error, timedOut));
      } finally {
        clearTimeout(timer);
        if (runs.get(taskId)?.runId === runId) runs.delete(taskId);
      }
    })();
    return { done };
  }

  async function analyzeWithDatabase(taskId: string, ask: { question: string; databaseIds: string[] }): Promise<void> {
    beginAnalysis(taskId, ask);
  }

  async function stopDataAnalysis(taskId: string): Promise<void> {
    runs.get(taskId)?.controller.abort();
  }

  return {
    saveDatabase,
    removeDatabase,
    testDatabase,
    findDbeaverConnections,
    importDbeaverConnections,
    runDatabaseQuery,
    databaseTables,
    databaseColumns,
    analyzeWithDatabase,
    stopDataAnalysis,
    recordDatabaseQuery: record,
    beginAnalysis,
    dispose() {
      disposed = true;
      for (const run of runs.values()) run.controller.abort();
    },
  };
}

/** Quando o cofre guarda ou esquece a senha de um banco, o banco fica sabendo (o valor nunca chega aqui). */
export function withDatabasePassword(snapshot: Snapshot, name: string, kept: boolean): Snapshot {
  if (!isDatabasePasswordName(name) || !snapshot.databases) return snapshot;
  if (isDatabaseSshSecretName(name)) {
    const id = name.slice(DATABASE_SSH_SECRET_PREFIX.length);
    return { ...snapshot, databases: snapshot.databases.map((each) => (each.id === id && each.ssh ? { ...each, ssh: { ...each.ssh, secretKept: kept } } : each)) };
  }
  const id = name.slice(DATABASE_SECRET_PREFIX.length);
  return { ...snapshot, databases: snapshot.databases.map((each) => (each.id === id ? { ...each, passwordKept: kept } : each)) };
}
