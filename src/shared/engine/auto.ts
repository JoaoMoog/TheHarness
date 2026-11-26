import type { HarnessApi, Snapshot } from '../api';
import type { InboxItem, Task } from '../domain';
import { ORGANIZE_CREDITS, aiPaused, canAfford, canUndo, prevalidationBlocker, runCeiling } from '../rules/auto';
import { organizeInputOf, organizeTextOf, readOrganizeAnswer, rulesDraft } from '../rules/organize';
import type { Organized } from '../rules/organize';
import { withAutomaticCredits } from '../rules/usage';
import * as auto from '../state/auto';
import * as brain from '../state/brain';
import * as connected from '../state/connected';
import * as change from '../state/transitions';
import type { ChangeContext } from '../state/transitions';
import { t } from '../textos';
import { CONNECTION_PROBLEMS, ORGANIZE_TIMEOUT_MS } from './connected';
import type { ConnectedActions } from './connected';
import { meaningFor } from './meaning';
import { ConnectError, isAbort } from './services';
import type { OrganizeAnswer, Services } from './services';

/**
 * Automático: what arrives becomes a task with no click. A request is read by
 * the AI (or by simple rules, when the AI is not there or the day's credits
 * are spent), becomes a task, and the task's code is read when it can be.
 * "Virar tarefa" does exactly the same with one click, whether Automático is
 * on or not.
 *
 * Two lines, one thing at a time in each: reading requests (seconds), and
 * reading the code of tasks Automático made (minutes), so a long reading
 * never holds up the next request. Every answer is checked against the
 * picture as it is when it arrives: what was discarded, filed or changed in
 * the meantime is left as the person left it.
 */

export interface AutoHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** The pre-validation: Automático starts it and waits for it to end. */
  connected: Pick<ConnectedActions, 'beginPrevalidation' | 'cancelPrevalidation'>;
}

export type AutoActions = Pick<HarnessApi, 'makeTask' | 'undoTask' | 'editTask'> & {
  /** A request arrived: picked from the screen, pasted or written. Automático takes it, when it is on. */
  received(inboxId: string): void;
  /** A request changed: one that only had a print and now has words can be taken. `before` is how it was. */
  edited(inboxId: string, before: InboxItem | undefined): void;
  /** Cards that just arrived from Azure, as tasks: with Automático on, their code is read too. */
  cardsArrived(taskIds: string[]): void;
  /** Connections or settings changed: what was waiting may go on now. */
  kick(): void;
  /** At start: picks up what was in line when the app closed. */
  resume(): void;
  dispose(): void;
};

/** Why a reading was stopped when the person chose "Criar sem a IA" while it went on. */
const TOOK_OVER = 'took-over';

export function autoActions(host: AutoHost): AutoActions {
  const { read, write, services } = host;
  const now = (): Date => new Date(host.context().now);
  let disposed = false;
  /** The request Automático is reading now, and how to stop that reading. */
  let organizing: { inboxId: string; controller: AbortController; done: Promise<Task | null> } | null = null;
  /** Requests being read because the person clicked "Virar tarefa": a click does not wait in line. */
  const clicked = new Map<string, { controller: AbortController; done: Promise<Task | null> }>();
  /** The task whose code Automático is reading now. */
  let reading: string | null = null;

  /**
   * What the message said that is worth remembering goes to the second
   * brain's judge, saying who said it, when the person allows it.
   */
  function learnFromMessage(organized: Organized | null, from: { by?: string; taskId: string; systemId?: string }): void {
    const ideas = organized && organized.kind !== 'not-a-request' ? organized.remember : undefined;
    const settings = read().settings;
    if (!ideas?.length || !settings.learnAlone || !settings.learnFromMessages) return;
    write(brain.learnAll(read(), brain.ideasFromMessage(ideas, from), host.context()));
  }

  const requestOf = (inboxId: string): InboxItem | undefined => read().inbox.find((item) => item.id === inboxId);
  const taskOf = (taskId: string): Task | undefined => read().tasks.find((task) => task.id === taskId);
  /** The AI can be asked now: there is a service, Copilot is connected and nothing is wrong with it. */
  const aiReady = (snapshot: Snapshot): boolean => Boolean(services.ai) && snapshot.features.organize;

  /* ---------------------------------------------------- reading requests */

  /**
   * Asks the AI about a request. `organized` is `null` when the AI was not
   * asked, could not answer, or was stopped; `paused` when what stopped it is
   * the connection, which the person has to fix.
   */
  async function askAi(
    item: InboxItem,
    automatic: boolean,
    signal: AbortSignal,
  ): Promise<{ organized: Organized | null; credits: number; paused?: boolean }> {
    const snapshot = read();
    // Automático spends only what fits in the day; a click is the person asking.
    if (!services.ai || !aiReady(snapshot) || (automatic && !canAfford(snapshot, ORGANIZE_CREDITS, now()))) return { organized: null, credits: 0 };
    let answered: OrganizeAnswer;
    try {
      const meaning = await meaningFor(snapshot, services, organizeTextOf(item));
      answered = await services.ai.organize(organizeInputOf(snapshot, item, now(), meaning), AbortSignal.any([signal, AbortSignal.timeout(ORGANIZE_TIMEOUT_MS)]));
    } catch (error) {
      if (signal.aborted || isAbort(error)) return { organized: null, credits: 0 };
      if (error instanceof ConnectError && CONNECTION_PROBLEMS.has(error.kind)) {
        // The connection shows what is wrong; until it is fixed, the features that need it stay off.
        const current = connected.connectionOf(read(), 'copilot');
        write(
          connected.patchConnection(read(), 'copilot', {
            status: 'attention',
            account: current?.account,
            detail: current?.detail ?? '',
            problem: { kind: error.kind, detail: error.detail },
          }),
        );
        return { organized: null, credits: 0, paused: true };
      }
      // No network, or it took too long: the simple rules write the task.
      return { organized: null, credits: 0 };
    }
    const latest = read();
    const still = latest.inbox.find((candidate) => candidate.id === item.id) ?? item;
    return { organized: readOrganizeAnswer(answered.answer, latest, still, now()), credits: answered.credits };
  }

  /** Adds what reading a request cost: to the month, and to the day when Automático did it. */
  function spend(credits: number, automatic: boolean): void {
    if (credits <= 0) return;
    const snapshot = read();
    const month = { ...snapshot.aiUsage, used: snapshot.aiUsage.used + Math.ceil(credits) };
    write({ ...snapshot, aiUsage: automatic ? withAutomaticCredits(month, credits, now()) : month });
  }

  /**
   * Turns one request into a task (or files it, or leaves it, when Automático
   * found it is not new work). Never throws: a request it cannot handle stays
   * in the inbox, saying why.
   */
  async function handle(inboxId: string, controller: AbortController, { withoutAi = false }: { withoutAi?: boolean } = {}): Promise<Task | null> {
    const item = requestOf(inboxId);
    if (!item) return null;
    const byAutomatic = item.auto?.trigger !== 'click';
    write(auto.markOrganizing(read(), inboxId, host.context().now));

    // A draft kept from before (a task that was undone, with what the person corrected) is used as it is: the AI is not asked again.
    const { organized, credits, paused } =
      withoutAi || item.suggestion ? { organized: null, credits: 0 } : await askAi(item, byAutomatic, controller.signal);
    spend(credits, byAutomatic);
    if (disposed) return null;
    // "Criar sem a IA" while the AI was still reading it: from here on it is the person's click.
    const tookOver = controller.signal.aborted && controller.signal.reason === TOOK_OVER;
    const automatic = byAutomatic && !tookOver;
    const latest = read();
    const still = latest.inbox.find((candidate) => candidate.id === inboxId);
    // Discarded, or filed by hand, while it was being read.
    if (!still) return null;
    if (automatic && paused) {
      // The connection needs the person: the request waits for the AI to come back, instead of the simple rules.
      write(auto.backInLine(latest, inboxId, host.context().now));
      return null;
    }

    if (automatic && organized?.kind === 'not-a-request') {
      write(auto.markLeft(latest, inboxId, 'not-a-request', organized.why, host.context().now));
      return null;
    }
    if (automatic && organized?.kind === 'follow-up' && latest.tasks.some((task) => task.id === organized.taskId)) {
      // It belongs to a task under way: it is filed under it, as the person would have.
      const filed = change.attachRequestToTask(auto.setRequestStep(latest, inboxId, undefined), inboxId, organized.taskId, host.context());
      write(filed.snapshot);
      learnFromMessage(organized, { by: still.from, taskId: organized.taskId, systemId: taskOf(organized.taskId)?.systemId });
      return null;
    }

    const draft = organized?.kind === 'new' ? organized.draft : (still.suggestion ?? rulesDraft(still, latest, now()));
    const made = auto.createTaskFromRequest(
      auto.setRequestStep(latest, inboxId, undefined),
      inboxId,
      draft,
      {
        automatic,
        draftBy: organized?.kind === 'new' ? 'ai' : still.suggestion ? 'person' : 'rules',
        requestedBy: organized?.kind === 'new' ? organized.requestedBy : undefined,
      },
      host.context(),
    );
    write(made.snapshot);
    learnFromMessage(organized, { by: made.result.requestedBy ?? still.from, taskId: made.result.id, systemId: made.result.systemId });
    // Without the AI, its code is read only when the person asks.
    if (!withoutAi && !tookOver) readCodeOf(made.result.id, automatic);
    return taskOf(made.result.id) ?? made.result;
  }

  /** The next request in Automático's line, oldest first. */
  function organizeNext(): void {
    const snapshot = read();
    if (disposed || organizing || !snapshot.settings.automatic || aiPaused(snapshot)) return;
    const next = snapshot.inbox
      .filter((item) => item.auto?.step === 'queued' && item.auto.trigger === 'auto')
      .sort((a, b) => a.receivedAt.localeCompare(b.receivedAt))[0];
    if (!next) return;
    const controller = new AbortController();
    const done = handle(next.id, controller).catch(() => null);
    organizing = { inboxId: next.id, controller, done };
    void done.finally(() => {
      if (organizing?.inboxId === next.id) organizing = null;
      organizeNext();
    });
  }

  /* ------------------------------------------------- reading the code */

  /** No code can be read at all: the AI is not connected, or the repositories on this computer are not. */
  const unreadable = (snapshot: Snapshot): 'ai-off' | 'no-code' | undefined =>
    !services.ai || !snapshot.features.organize ? 'ai-off' : !snapshot.features.prevalidate ? 'no-code' : undefined;

  /**
   * After a task is made: its code is read when nothing stops it. A click
   * starts it at once; Automático puts it in its own line, within the day's
   * credits. What stops it is said on the task.
   */
  function readCodeOf(taskId: string, automatic: boolean): void {
    const snapshot = read();
    const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
    if (!task) return;
    // While the connection is being fixed, Automático's reading waits in line for it.
    const waitsForAi = automatic && aiPaused(snapshot);
    const blocker = waitsForAi ? prevalidationBlocker(snapshot, task.systemId) : unreadable(snapshot) ?? prevalidationBlocker(snapshot, task.systemId);
    if (blocker) {
      write(auto.noteWaiting(snapshot, taskId, blocker));
      return;
    }
    if (!automatic) {
      write(auto.noteWaiting(snapshot, taskId, undefined));
      host.connected.beginPrevalidation(taskId);
      return;
    }
    // Turned off while the request was being read: the code waits for the person's click.
    if (!snapshot.settings.automatic) {
      write(auto.noteWaiting(snapshot, taskId, undefined));
      return;
    }
    if (!canAfford(snapshot, runCeiling(snapshot), now())) {
      write(auto.noteWaiting(snapshot, taskId, 'daily-limit'));
      return;
    }
    const context = host.context();
    write(connected.queuePrevalidation(auto.noteWaiting(snapshot, taskId, undefined), taskId, { runId: context.newId('pv'), startedAt: context.now }));
    prevalidateNext();
  }

  /** The next task waiting in Automático's line to have its code read, oldest first. */
  function prevalidateNext(): void {
    const snapshot = read();
    if (disposed || reading || !snapshot.settings.automatic || aiPaused(snapshot)) return;
    const next = snapshot.tasks
      .filter((task) => task.prevalidation?.status === 'queued')
      .sort((a, b) => (a.prevalidation?.startedAt ?? '').localeCompare(b.prevalidation?.startedAt ?? ''))[0];
    if (!next) return;
    // Checked again: the AI or the code may be gone, or the day spent, since it got in line.
    const waiting = unreadable(snapshot) ?? (canAfford(snapshot, runCeiling(snapshot), now()) ? undefined : 'daily-limit');
    if (waiting) {
      write(auto.noteWaiting(connected.endQueuedPrevalidation(snapshot, next.id), next.id, waiting));
      prevalidateNext();
      return;
    }
    reading = next.id;
    let done: Promise<void>;
    try {
      done = host.connected.beginPrevalidation(next.id, { automatic: true }).done;
    } catch {
      done = Promise.resolve();
    }
    void done.finally(() => {
      if (reading === next.id) reading = null;
      prevalidateNext();
    });
  }

  /* ------------------------------------------------------------ actions */

  function kick(): void {
    // Turned off: what only waited in line is let go; what started goes on to the end.
    if (!read().settings.automatic) {
      write(auto.dropQueue(read()));
      return;
    }
    organizeNext();
    prevalidateNext();
  }

  return {
    received(inboxId) {
      const snapshot = read();
      const item = snapshot.inbox.find((candidate) => candidate.id === inboxId);
      // Only with Automático on; a print with no words waits for the person to say what it is.
      if (!item || !snapshot.settings.automatic || item.text === t.pick.noText) return;
      write(auto.queueRequest(snapshot, inboxId, 'auto', host.context().now));
      organizeNext();
    },

    edited(inboxId, before) {
      const item = requestOf(inboxId);
      // Only words given to a print that had none: a correction to a request already read is just a correction.
      if (!item || item.auto || before?.text !== t.pick.noText || item.text === t.pick.noText || !read().settings.automatic) return;
      write(auto.queueRequest(read(), inboxId, 'auto', host.context().now));
      organizeNext();
    },

    async makeTask(inboxId, options = {}) {
      const running = organizing?.inboxId === inboxId ? organizing : clicked.get(inboxId);
      if (running) {
        // Already being read: "Criar sem a IA" stops the reading and the rules write it; otherwise its task is the answer.
        if (!options.withoutAi) return running.done;
        running.controller.abort(TOOK_OVER);
        const made = await running.done;
        if (made) return made;
        const task = read().tasks.find((candidate) => candidate.origin?.request.id === inboxId);
        if (task) return task;
      }
      if (!requestOf(inboxId)) return null;
      write(auto.queueRequest(read(), inboxId, 'click', host.context().now));
      // A click does not wait in Automático's line.
      const controller = new AbortController();
      const done = handle(inboxId, controller, { withoutAi: options.withoutAi }).finally(() => clicked.delete(inboxId));
      clicked.set(inboxId, { controller, done });
      return done;
    },

    async undoTask(taskId) {
      const snapshot = read();
      const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
      if (!task || !canUndo(snapshot, task)) return;
      if (task.prevalidation?.status === 'running' || task.prevalidation?.status === 'queued') await host.connected.cancelPrevalidation(taskId);
      write(auto.returnTaskToInbox(read(), taskId).snapshot);
    },

    async editTask(taskId, patch) {
      const before = taskOf(taskId);
      if (!before) throw new Error(`Unknown task "${taskId}".`);
      write(auto.editTask(read(), taskId, patch, host.context()));
      // A task the AI drafted, put under another system: requests like it are of that system.
      const after = taskOf(taskId);
      const idea = after && read().settings.learnAlone ? brain.ideaFromEdit(read(), before, after) : null;
      if (idea) write(brain.learnAll(read(), [idea], host.context()));
      // The system that was missing: its code can be read now (the person asked, by choosing it).
      if (patch.systemId && !before.systemId && !before.prevalidation) readCodeOf(taskId, false);
    },

    cardsArrived(taskIds) {
      if (!read().settings.automatic) return;
      for (const taskId of taskIds) readCodeOf(taskId, true);
    },

    kick,

    resume() {
      write(auto.resumeAfterRestart(read(), host.context().now));
      kick();
    },

    dispose() {
      disposed = true;
      organizing?.controller.abort();
      for (const { controller } of clicked.values()) controller.abort();
    },
  };
}
