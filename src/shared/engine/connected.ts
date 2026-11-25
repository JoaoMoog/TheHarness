import type { ConnectInput, HarnessApi, ImportedConfiguration, Snapshot } from '../api';
import type { ConnectableId, ConnectionStep, PrevalidationProblem, Task } from '../domain';
import { pickNotes } from '../rules/brain';
import { organizeInputOf, readOrganizeAnswer, rulesDraft } from '../rules/organize';
import { withAutomaticCredits } from '../rules/usage';
import { checkVariable, exportVariables, importVariables, variableValue } from '../rules/variables';
import * as connected from '../state/connected';
import type { ChangeContext } from '../state/transitions';
import { t } from '../textos';
import { ConnectError, NotAvailableError, PrevalidationError, isAbort } from './services';
import type { AzureDiscovery, AzureSignIn, OrganizeAnswer, Services } from './services';

/**
 * How "Conectar", the pre-validation and the second brain work, written once
 * for the sample and for the real app. Whoever hosts it gives it the picture
 * of the app (to read and to replace) and the services; the desktop app hands
 * it the real ones, the prototype and the tests hand it stand-ins.
 *
 * Long work (a sign-in that waits for the person, an AI reading code for
 * minutes) shows its progress in the picture, can be stopped, and never
 * writes over something newer: a pre-validation only lands on the task if it
 * is still the task's latest.
 */

export interface ConnectedHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** How often what the AI is reading is written to the picture. */
  progressEveryMs?: number;
  /** How long a pre-validation may take before it is stopped. */
  prevalidationTimeoutMs?: number;
}

export type ConnectedActions = Pick<
  HarnessApi,
  | 'connect'
  | 'disconnect'
  | 'organizeInboxItem'
  | 'testConnection'
  | 'findRepositories'
  | 'removeSystem'
  | 'setVariable'
  | 'exportVariables'
  | 'importVariables'
  | 'prevalidateTask'
  | 'cancelPrevalidation'
  | 'judgeFinding'
  | 'saveNote'
  | 'removeNote'
  | 'seenCard'
> & {
  /**
   * Starts reading a task's code. What it hands back settles when the reading
   * ends, however it ends; Automático waits on it to start the next one.
   */
  beginPrevalidation(taskId: string, options?: { automatic?: boolean }): { done: Promise<void> };
  /** Stops everything under way: the app is closing. Pre-validations are kept as "interrupted". */
  dispose(): void;
};

const PROGRESS_EVERY_MS = 700;
/** Reading one request is quick; past this the AI is not waited for. */
export const ORGANIZE_TIMEOUT_MS = 90_000;
/** Problems that are the Copilot connection's, not this one request's: the person has something to fix. */
const CONNECTION_PROBLEMS: ReadonlySet<ConnectError['kind']> = new Set([
  'copilot-policy',
  'copilot-no-seat',
  'token-invalid',
  'github-login-failed',
  'engine-blocked',
]);
const PREVALIDATION_TIMEOUT_MS = 6 * 60_000;
const DEFAULT_CREDITS = 50;

/** What the AI is told about a task, as one text, to notice when it changed while being read. */
const askedOf = (task: Task): string => JSON.stringify([task.title, task.summary, task.acceptance]);

export function connectedActions(host: ConnectedHost): ConnectedActions {
  const { services } = host;
  const read = host.read;
  const write = host.write;
  const progressEveryMs = host.progressEveryMs ?? PROGRESS_EVERY_MS;
  const timeoutMs = host.prevalidationTimeoutMs ?? PREVALIDATION_TIMEOUT_MS;

  /** A "Conectar" under way, per connection. */
  const connecting = new Map<ConnectableId, AbortController>();
  /** Pre-validations under way, per task. */
  const runs = new Map<string, { runId: string; controller: AbortController }>();
  /** What Azure showed, kept while the person chooses projects. */
  let found: { signedIn: AzureSignIn; discovery: AzureDiscovery } | null = null;
  let disposed = false;

  const need = <T>(service: T | undefined, what: string): T => {
    if (!service) throw new NotAvailableError(what);
    return service;
  };

  const problemOf = (error: unknown): { kind: ConnectError['kind']; detail?: string } =>
    error instanceof ConnectError ? { kind: error.kind, detail: error.detail } : { kind: 'unexpected', detail: String((error as Error)?.message ?? error) };

  /** Starts a "Conectar", stopping one that was already under way for the same connection. */
  function begin(id: ConnectableId): AbortSignal {
    connecting.get(id)?.abort();
    const controller = new AbortController();
    connecting.set(id, controller);
    return controller.signal;
  }

  const stepper =
    (id: ConnectableId, signal: AbortSignal) =>
    (step: ConnectionStep): void => {
      if (signal.aborted) return;
      const current = connected.connectionOf(read(), id);
      write(connected.patchConnection(read(), id, { status: 'connecting', step, account: current?.account, detail: current?.detail ?? '' }));
    };

  /* -------------------------------------------------------------- Azure */

  async function connectAzure(input?: ConnectInput): Promise<void> {
    const azure = need(services.azure, 'connect');

    // The answer to "which projects do you work on?"
    if (input?.projects) {
      if (!found) return;
      const { signedIn, discovery } = found;
      found = null;
      write(connected.chooseProjects(read(), discovery, input.projects));
      write(
        connected.patchConnection(read(), 'azure', {
          status: 'connected',
          account: signedIn.account,
          method: signedIn.method,
          detail: signedIn.org.replace(/^https?:\/\//, ''),
          checkedAt: host.context().now,
        }),
      );
      await findRepositories();
      return;
    }

    if (input?.org !== undefined) {
      const checked = checkVariable('AZURE_DEVOPS_ORG', input.org);
      if ('problem' in checked) {
        write(connected.patchConnection(read(), 'azure', { status: 'attention', detail: '', problem: { kind: 'org-missing' } }));
        return;
      }
      write(connected.setVariables(read(), { AZURE_DEVOPS_ORG: checked.value }, 'you'));
    }
    const org = variableValue(read().variables, 'AZURE_DEVOPS_ORG');
    if (!org) {
      write(connected.patchConnection(read(), 'azure', { status: 'attention', detail: '', problem: { kind: 'org-missing' } }));
      return;
    }

    const signal = begin('azure');
    found = null;
    const before = connected.connectionOf(read(), 'azure');
    write(connected.patchConnection(read(), 'azure', { status: 'connecting', step: { kind: 'starting' }, account: before?.account, detail: before?.detail ?? '' }));
    try {
      const signedIn = await azure.signIn({
        org,
        tenantId: variableValue(read().variables, 'AZURE_TENANT_ID'),
        step: stepper('azure', signal),
        signal,
      });
      if (signal.aborted) return;
      write(
        connected.setVariables(
          read(),
          { AZURE_DEVOPS_ORG: signedIn.org, ...(signedIn.tenantId ? { AZURE_TENANT_ID: signedIn.tenantId } : {}) },
          'connect',
        ),
      );
      const discovery = await azure.discover(signedIn.org);
      if (signal.aborted) return;
      found = { signedIn, discovery };
      const inUse = new Set(read().systems.flatMap((system) => [system.cards.azureProject, system.code.azureProject]));
      const projects = discovery.projects
        .filter((project) => project.boards.length > 0 || project.repositories.length > 0)
        .map((project) => ({ name: project.name, chosen: inUse.has(project.name) }));
      write(
        connected.patchConnection(read(), 'azure', {
          status: 'connecting',
          step: { kind: 'choose-projects', projects },
          account: signedIn.account,
          method: signedIn.method,
          detail: signedIn.org.replace(/^https?:\/\//, ''),
        }),
      );
    } catch (error) {
      if (signal.aborted || isAbort(error)) return;
      write(connected.patchConnection(read(), 'azure', { status: 'attention', detail: before?.detail ?? '', problem: problemOf(error) }));
    } finally {
      if (connecting.get('azure')?.signal === signal) connecting.delete('azure');
    }
  }

  /* ------------------------------------------------------------- Copilot */

  async function connectCopilot(input?: ConnectInput): Promise<void> {
    const ai = need(services.ai, 'connect');
    const signal = begin('copilot');
    write(connected.patchConnection(read(), 'copilot', { status: 'connecting', step: { kind: 'starting' }, detail: '' }));
    try {
      const signedIn = await ai.signIn({ step: stepper('copilot', signal), signal, deviceCode: input?.deviceCode });
      if (signal.aborted) return;
      write(
        connected.patchConnection(read(), 'copilot', {
          status: 'connected',
          account: signedIn.account,
          method: signedIn.method,
          detail: signedIn.plan ? t.connections.plan(signedIn.plan) : '',
          checkedAt: host.context().now,
        }),
      );
    } catch (error) {
      if (signal.aborted || isAbort(error)) return;
      write(connected.patchConnection(read(), 'copilot', { status: 'attention', detail: '', problem: problemOf(error) }));
    } finally {
      if (connecting.get('copilot')?.signal === signal) connecting.delete('copilot');
    }
  }

  /* -------------------------------------------------------- repositories */

  async function findRepositories(): Promise<void> {
    const repos = need(services.repos, 'findRepositories');
    const folder = variableValue(read().variables, 'PASTA_REPOSITORIOS');
    const { searched, found: clones } = await repos.find({ folder });
    const { snapshot, result: linked } = connected.linkClones(read(), clones);
    write(snapshot);
    // The folder where the clones were found becomes the one to look in next time, unless the person chose one.
    if (!folder && linked > 0) {
      const root = searched.find((candidate) => clones.some((clone) => clone.path.toLowerCase().startsWith(candidate.toLowerCase())));
      if (root) write(connected.setVariables(read(), { PASTA_REPOSITORIOS: root }, 'connect'));
    }
    write(
      connected.patchConnection(read(), 'folders', {
        status: linked > 0 ? 'connected' : 'disconnected',
        detail: (folder ?? variableValue(read().variables, 'PASTA_REPOSITORIOS')) || searched.join(' · '),
        checkedAt: host.context().now,
      }),
    );
  }

  /** A problem with the AI that is the connection's: Conexões shows it, with what to do. */
  function aiProblem(error: unknown): void {
    if (!(error instanceof ConnectError) || !CONNECTION_PROBLEMS.has(error.kind)) return;
    const current = connected.connectionOf(read(), 'copilot');
    write(connected.patchConnection(read(), 'copilot', { status: 'attention', account: current?.account, detail: current?.detail ?? '', problem: problemOf(error) }));
  }

  /* ------------------------------------------------------------ organizer */

  /**
   * The AI reads a request and writes a draft of the task. Asked for with a
   * click, there is always a draft: when the AI cannot answer, or thinks it is
   * not a request, the draft comes from simple rules.
   */
  async function organizeInboxItem(inboxId: string): Promise<void> {
    const ai = need(services.ai, 'organizeInboxItem');
    const snapshot = read();
    const item = snapshot.inbox.find((candidate) => candidate.id === inboxId);
    if (!item) throw new Error(`Unknown request "${inboxId}".`);
    if (item.suggestion) return;
    const now = new Date(host.context().now);

    let answered: OrganizeAnswer | null = null;
    try {
      answered = await ai.organize(organizeInputOf(snapshot, item, now), AbortSignal.timeout(ORGANIZE_TIMEOUT_MS));
    } catch (error) {
      aiProblem(error);
    }
    const latest = read();
    const spent = answered ? { ...latest.aiUsage, used: latest.aiUsage.used + Math.ceil(answered.credits) } : latest.aiUsage;
    const still = latest.inbox.find((candidate) => candidate.id === inboxId);
    if (!still) return write({ ...latest, aiUsage: spent });
    const organized = answered ? readOrganizeAnswer(answered.answer, latest, still, now) : null;
    const draft = organized?.kind === 'new' ? organized.draft : rulesDraft(still, latest, now);
    write({
      ...latest,
      aiUsage: spent,
      inbox: latest.inbox.map((candidate) => (candidate.id === inboxId ? { ...candidate, suggestion: draft } : candidate)),
    });
  }

  /* ------------------------------------------------------- pre-validation */

  function beginPrevalidation(taskId: string, { automatic = false }: { automatic?: boolean } = {}): { done: Promise<void> } {
    const ai = need(services.ai, 'prevalidateTask');
    const snapshot = read();
    const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
    if (!task) throw new Error(`Unknown task "${taskId}".`);
    const system = snapshot.systems.find((candidate) => candidate.id === task.systemId);
    const repositories = system
      ? snapshot.repositories.filter((repository) => system.repositoryIds.includes(repository.id) && repository.localPath)
      : [];

    runs.get(taskId)?.controller.abort();
    const context = host.context();
    const runId = context.newId('pv');
    write(
      connected.startPrevalidation(read(), taskId, {
        runId,
        startedAt: context.now,
        ...(automatic ? { automatic } : {}),
        codeRead: repositories.map((repository) => ({
          repository: repository.name,
          branch: repository.localBranch ?? repository.baseBranch,
          fetchedAt: repository.fetchedAt,
        })),
      }),
    );
    const refuse = (problem: PrevalidationProblem): void => {
      write(connected.endPrevalidation(read(), taskId, runId, 'failed', host.context(), problem));
    };
    if (!system?.aiAllowed) {
      refuse('not-allowed');
      return { done: Promise.resolve() };
    }
    if (repositories.length === 0) {
      refuse('no-code');
      return { done: Promise.resolve() };
    }

    const followUps = snapshot.pending.filter((item) => item.taskId === taskId).map((item) => item.text);
    const notes = pickNotes(snapshot.brain, {
      systemId: system.id,
      repositoryIds: repositories.map((repository) => repository.id),
      text: [task.title, task.summary, ...task.acceptance, ...followUps].join('\n'),
    });
    const credits = Number(variableValue(snapshot.variables, 'COPILOT_LIMITE_CREDITOS')) || DEFAULT_CREDITS;
    const asked = askedOf(task);

    const controller = new AbortController();
    runs.set(taskId, { runId, controller });
    let lastProgress = 0;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    // The work goes on after this returns; the task shows where it is.
    const done = ai
      .prevalidate(
        {
          task: { title: task.title, summary: task.summary, acceptance: task.acceptance, requestedBy: task.requestedBy, followUps },
          systemName: system.name,
          repositories: repositories.map((repository) => ({ name: repository.name, path: repository.localPath, branch: repository.localBranch })),
          notes: notes.map((note) => ({ id: note.id, text: note.text })),
          model: variableValue(snapshot.variables, 'COPILOT_MODELO') ?? 'auto',
          maxCredits: credits,
        },
        (progress) => {
          const at = Date.now();
          if (at - lastProgress < progressEveryMs) return;
          lastProgress = at;
          write(connected.prevalidationProgress(read(), taskId, runId, progress));
        },
        controller.signal,
      )
      .then((answer) => {
        if (controller.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
        const now = read().tasks.find((candidate) => candidate.id === taskId);
        write(connected.finishPrevalidation(read(), taskId, runId, answer, now ? askedOf(now) !== asked : false, host.context()));
      })
      .catch((error: unknown) => {
        // What the AI spent before it stopped is spent all the same, and Automático's counts for the day.
        if (error instanceof PrevalidationError && error.credits > 0) {
          const now = read();
          const spent = { ...now.aiUsage, used: now.aiUsage.used + Math.ceil(error.credits) };
          write({ ...now, aiUsage: automatic ? withAutomaticCredits(spent, error.credits, new Date(host.context().now)) : spent });
        }
        if (timedOut) return refuse('timeout');
        if (controller.signal.aborted || isAbort(error)) {
          write(connected.endPrevalidation(read(), taskId, runId, disposed ? 'interrupted' : 'cancelled', host.context()));
          return;
        }
        if (error instanceof PrevalidationError) return refuse(error.kind);
        if (error instanceof ConnectError && error.kind === 'copilot-policy') return refuse('policy');
        if (error instanceof ConnectError && error.kind === 'offline') return refuse('offline');
        refuse('unexpected');
      })
      .finally(() => {
        clearTimeout(timer);
        if (runs.get(taskId)?.runId === runId) runs.delete(taskId);
      });
    return { done };
  }

  async function prevalidateTask(taskId: string): Promise<void> {
    beginPrevalidation(taskId);
  }

  /* -------------------------------------------------------------- actions */

  return {
    async connect(id, input) {
      if (id === 'azure') await connectAzure(input);
      else await connectCopilot(input);
    },

    async disconnect(id) {
      const under = connecting.get(id);
      under?.abort();
      connecting.delete(id);
      if (id === 'azure') found = null;
      const service = id === 'azure' ? services.azure : services.ai;
      await service?.signOut().catch(() => undefined);
      write(connected.patchConnection(read(), id, { status: 'disconnected', detail: '' }));
    },

    async testConnection(id) {
      try {
        if (id === 'azure') {
          const org = variableValue(read().variables, 'AZURE_DEVOPS_ORG');
          if (!org) throw new ConnectError('org-missing');
          await need(services.azure, 'testConnection').check(org);
          const current = connected.connectionOf(read(), 'azure');
          write(connected.patchConnection(read(), 'azure', { ...current, status: 'connected', checkedAt: host.context().now }));
        } else {
          const answered = await need(services.ai, 'testConnection').test();
          const current = connected.connectionOf(read(), 'copilot');
          const next = connected.patchConnection(read(), 'copilot', { ...current, status: 'connected', checkedAt: host.context().now });
          write({ ...next, aiUsage: { ...next.aiUsage, used: next.aiUsage.used + Math.ceil(answered.credits) } });
        }
      } catch (error) {
        if (error instanceof NotAvailableError) throw error;
        const current = connected.connectionOf(read(), id);
        write(connected.patchConnection(read(), id, { status: 'attention', account: current?.account, detail: current?.detail ?? '', problem: problemOf(error) }));
      }
    },

    findRepositories,
    organizeInboxItem,
    beginPrevalidation,

    async removeSystem(id) {
      write(connected.removeSystem(read(), id));
    },

    async setVariable(name, value) {
      if (value === null) {
        write(connected.setVariables(read(), { [name]: null }, 'you'));
        return;
      }
      const checked = checkVariable(name, value);
      if ('problem' in checked) throw new Error(`"${name}" was not kept: ${checked.problem}.`);
      write(connected.setVariables(read(), { [name]: checked.value }, 'you'));
    },

    async exportVariables() {
      return exportVariables(read().variables);
    },

    async importVariables(text): Promise<ImportedConfiguration> {
      const { values, skipped } = importVariables(text);
      write(connected.setVariables(read(), values, 'you'));
      return { applied: Object.keys(values).length, skipped };
    },

    prevalidateTask,

    async cancelPrevalidation(taskId) {
      const running = runs.get(taskId);
      if (running) return running.controller.abort();
      // One only waiting in Automático's line never started: it is simply called off.
      const task = read().tasks.find((candidate) => candidate.id === taskId);
      if (task?.prevalidation?.status === 'queued') write(connected.endQueuedPrevalidation(read(), taskId));
    },

    async judgeFinding(taskId, findingId, verdict) {
      const { snapshot } = connected.judgeFinding(read(), taskId, findingId, verdict, host.context());
      write(snapshot);
    },

    async saveNote(input) {
      const { snapshot, result } = connected.saveNote(read(), input, host.context());
      write(snapshot);
      return result;
    },

    async removeNote(id) {
      write(connected.removeNote(read(), id));
    },

    async seenCard(taskId) {
      write(connected.seenCard(read(), taskId));
    },

    dispose() {
      disposed = true;
      for (const controller of connecting.values()) controller.abort();
      connecting.clear();
      // Said at once, so the last save before the app leaves has it: what was being read was cut short.
      write(connected.interruptAll(read(), host.context()));
      for (const { controller } of runs.values()) controller.abort();
    },
  };
}
