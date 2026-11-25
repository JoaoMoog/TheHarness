import type { HarnessApi, Snapshot } from '../api';
import type { AppProblem, ConnectionId } from '../domain';
import { featuresOf } from '../rules/features';
import { interruptAll, setSecretPresence } from '../state/connected';
import { focusTask, pauseFocus, recoverFocus, resumeFocus, seenFocus } from '../state/focus';
import * as change from '../state/transitions';
import type { ChangeContext, Changed } from '../state/transitions';
import { autoActions } from './auto';
import { boardActions } from './board';
import { cardActions } from './cards';
import { connectedActions } from './connected';
import { toPersisted, toSnapshot } from './persisted';
import type { PersistedState } from './persisted';
import { NotAvailableError } from './services';
import type { Services } from './services';

export { NotAvailableError } from './services';

/**
 * The real app's answer to the contract the screens speak: the person's own
 * requests, follow-ups and tasks, kept wherever the `Store` keeps them.
 *
 * It runs the same in the desktop app (the store is a file on the computer)
 * and in a browser (the store is memory), so every screen can be tested
 * against it without a desktop.
 *
 * What needs a connection that does not exist yet (cards in Azure, branches,
 * pipelines, the AI) is refused here. The screens do not offer those things
 * while they are unavailable; see `rules/features`.
 */

/** Where the engine keeps what must survive until tomorrow. */
export interface Store {
  /**
   * What was kept, already in today's shape, and anything that went wrong
   * reading it. `readOnly` when the file belongs to a newer version of the
   * app: then nothing is ever written back.
   */
  load(): Promise<{ state: PersistedState; problems: AppProblem[]; readOnly?: boolean }>;
  save(state: PersistedState): Promise<void>;
}

export interface EngineOptions {
  store: Store;
  now?: () => Date;
  /** A new id, never used before, starting with `prefix`. */
  newId?: (prefix: string) => string;
  /** Called when keeping the data fails, so the person can be told. */
  onSaveFailed?: (error: unknown) => void;
  /** Azure, the repositories and the AI. Without them, what needs them is refused. */
  services?: Services;
  /** The names of the secrets the desktop app keeps. The engine never sees their values. */
  secretsKept?: Iterable<string>;
  /** The smallest piece of time written on a card, in minutes. Tests make it shorter. */
  hoursStep?: number;
}

export interface Engine extends HarnessApi {
  /** Resolves when everything changed so far is safely kept. */
  flush(): Promise<void>;
  /** Shows, or stops showing, something wrong with the app itself. */
  setProblem(problem: AppProblem, present: boolean): void;
  /** Says whether a secret is kept, after the desktop app kept or forgot it. */
  setSecretPresence(name: string, kept: boolean): void;
  /** Stops everything under way: the app is closing. The task the person is on stops counting its time. */
  dispose(): void;
  /** The person is still at the task they are on: should the app close without saying, the time up to now counts. */
  seenFocus(): void;
}

/** The parts of the picture that are kept on disk: a change to any of them is written. */
const KEPT = [
  'tasks',
  'inbox',
  'pending',
  'systems',
  'repositories',
  'settings',
  'variables',
  'brain',
  'azureProjects',
  'connections',
  'aiUsage',
  'focus',
  'paused',
] as const satisfies ReadonlyArray<keyof Snapshot>;

let idSequence = 0;

/** Short, sortable by time, and safe in an address: lower-case letters and digits. */
function defaultNewId(prefix: string): string {
  idSequence = (idSequence + 1) % 1296;
  const random = Math.floor(Math.random() * 1296);
  return `${prefix}-${Date.now().toString(36)}${idSequence.toString(36).padStart(2, '0')}${random.toString(36).padStart(2, '0')}`;
}

const sameProblem = (a: AppProblem, b: AppProblem): boolean => JSON.stringify(a) === JSON.stringify(b);

export async function createEngine(options: EngineOptions): Promise<Engine> {
  const { store } = options;
  const now = options.now ?? (() => new Date());
  const newId = options.newId ?? defaultNewId;

  const loaded = await store.load();
  const services = options.services ?? {};
  // A connection is offered only where there is a service to make it.
  const available = new Set<ConnectionId>([
    ...(services.azure ? (['azure'] as const) : []),
    ...(services.ai ? (['copilot'] as const) : []),
    ...(services.calendar ? (['calendar'] as const) : []),
    ...(services.repos ? (['folders'] as const) : []),
  ]);
  let snapshot: Snapshot = toSnapshot(loaded.state, loaded.problems, available, now(), options.secretsKept);
  /** What a newer version of the app wrote at the top of the file: written back as it was. */
  const extra = loaded.state.extra;
  const listeners = new Set<() => void>();

  /* Keeping: one write at a time, and the last picture always wins. */
  let saving: Promise<void> = Promise.resolve();
  let queued = false;

  function keep(): void {
    if (queued || loaded.readOnly) return;
    queued = true;
    saving = saving.then(async () => {
      // Whatever changed up to this moment goes in this write.
      queued = false;
      try {
        await store.save({ ...toPersisted(snapshot, now()), ...(extra ? { extra } : {}) });
      } catch (error) {
        options.onSaveFailed?.(error);
      }
    });
  }

  function update(changed: Snapshot): void {
    if (changed === snapshot) return;
    const before = snapshot;
    // What the app can do follows what is connected.
    const next = changed.connections === before.connections ? changed : { ...changed, features: featuresOf(changed.connections) };
    snapshot = next;
    if (KEPT.some((key) => before[key] !== next[key])) keep();
    for (const listener of listeners) listener();
    // Turned on, or a connection came back: what waits in Automático's line may go on.
    if (next.features !== before.features || next.settings.automatic !== before.settings.automatic) queueMicrotask(() => automatic?.kick());
  }

  const context = (): ChangeContext => ({ now: now().toISOString(), newId });

  function apply<T>(changed: Changed<T>): T {
    update(changed.snapshot);
    return changed.result;
  }

  const refuse = (what: string) => async (): Promise<never> => {
    throw new NotAvailableError(what);
  };

  // Nothing is running when the app starts: a pre-validation left "running" was cut short when it closed. The file says so too.
  update(interruptAll(snapshot, context()));
  // A stretch of work still under way was cut short too: it ends when it was last seen, not now.
  update(recoverFocus(snapshot, context()));

  const connected = connectedActions({ read: () => snapshot, write: update, context, services });
  const automatic = autoActions({ read: () => snapshot, write: update, context, services, connected });
  const cards = cardActions({
    read: () => snapshot,
    write: update,
    context,
    services,
    arrived: (taskIds) => automatic.cardsArrived(taskIds),
    kept: () => saving,
  });
  // What the app writes on the person's cards: their state, hours and "onde parei".
  const board = boardActions({ read: () => snapshot, write: update, context, services, kept: () => saving, hoursStep: options.hoursStep });
  /** Whatever waits for a card goes now; what cannot, waits for the next time. */
  const sendToCards = (): void => void board.send();
  // What was in Automático's line when the app closed goes on; what was cut short is said so.
  automatic.resume();
  // What waited for a card when the app closed goes now.
  sendToCards();

  return {
    getSnapshot: () => snapshot,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    async addInboxItem(input) {
      const item = apply(change.addInboxItem(snapshot, input, context()));
      automatic.received(item.id);
      return item;
    },
    async editInboxItem(id, patch) {
      const before = snapshot.inbox.find((item) => item.id === id);
      update(change.editInboxItem(snapshot, id, patch));
      automatic.edited(id, before);
    },
    async discardInboxItem(id) {
      update(change.discardInboxItem(snapshot, id));
    },
    async convertInboxItem(id, draft) {
      // No card: the task lives on this computer.
      return apply(change.convertInboxItem(snapshot, id, draft, context()));
    },

    async attachRequestToTask(inboxId, taskId) {
      return apply(change.attachRequestToTask(snapshot, inboxId, taskId, context()));
    },
    async detachPending(pendingId) {
      return apply(change.detachPending(snapshot, pendingId));
    },
    async addPending(taskId, input) {
      return apply(change.addPending(snapshot, taskId, input, context()));
    },
    async setPendingDone(pendingId, done) {
      update(change.setPendingDone(snapshot, pendingId, done, context()));
    },
    async removePending(pendingId) {
      update(change.removePending(snapshot, pendingId));
    },

    async moveTask(taskId, stage) {
      update(change.moveTask(snapshot, taskId, stage, context()));
    },
    async startTask(input) {
      // Without the folders connection there are no branches to create: starting is saying "I am on it".
      update(change.startTask(snapshot, { ...input, repositoryIds: [] }, context()));
    },
    async saveStoppedNote(taskId, note) {
      update(change.saveStoppedNote(snapshot, taskId, note, context()));
      sendToCards();
    },
    async focusTask(taskId, how = 'click') {
      update(focusTask(snapshot, taskId, how, context()));
      sendToCards();
    },
    async pauseFocus({ why = 'click', note, at } = {}) {
      const taskId = snapshot.focus?.taskId;
      if (taskId && note?.trim()) update(change.saveStoppedNote(snapshot, taskId, note.trim(), context()));
      update(pauseFocus(snapshot, why, context(), at));
      sendToCards();
    },
    async resumeFocus() {
      update(resumeFocus(snapshot, context()));
      sendToCards();
    },
    previewConclude: board.previewConclude,
    concludeTask: board.concludeTask,
    undoCardMove: board.undoCardMove,
    seenFocus() {
      update(seenFocus(snapshot, context()));
    },
    requestReview: refuse('requestReview'),
    promote: refuse('promote'),
    sendTestScript: refuse('sendTestScript'),
    recordClientValidation: refuse('recordClientValidation'),

    runPipeline: refuse('runPipeline'),
    savePipelineStages: refuse('savePipelineStages'),

    async saveSystem(system) {
      update(change.saveSystem(snapshot, system));
    },
    async saveRepository(repository) {
      update(change.saveRepository(snapshot, repository));
    },
    async saveSettings(patch) {
      update(change.saveSettings(snapshot, patch));
    },

    ...connected,
    makeTask: automatic.makeTask,
    undoTask: automatic.undoTask,
    editTask: automatic.editTask,
    dispose() {
      automatic.dispose();
      connected.dispose();
      update(pauseFocus(snapshot, 'quit', context()));
    },
    ...cards,
    // Each reading of the cards is also when what waits for them goes.
    refreshCards: () => cards.refreshCards().finally(sendToCards),

    async flush() {
      // A change made while a write is under way queues another one; wait until none is left.
      for (;;) {
        const seen = saving;
        await seen;
        if (seen === saving) return;
      }
    },

    setSecretPresence(name, kept) {
      update(setSecretPresence(snapshot, name, kept));
    },

    setProblem(problem, present) {
      const without = snapshot.problems.filter((candidate) => !sameProblem(candidate, problem));
      const has = without.length !== snapshot.problems.length;
      if (has === present) return;
      update({ ...snapshot, problems: present ? [...without, problem] : without });
    },
  };
}
