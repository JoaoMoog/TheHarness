import type { HarnessApi, Snapshot } from '../api';
import type { AppProblem } from '../domain';
import * as change from '../state/transitions';
import type { ChangeContext, Changed } from '../state/transitions';
import { toPersisted, toSnapshot } from './persisted';
import type { PersistedState } from './persisted';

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
 * while they are unavailable; see `rules/capabilities`.
 */

/** Where the engine keeps what must survive until tomorrow. */
export interface Store {
  /** What was kept, already in today's shape, and anything that went wrong reading it. */
  load(): Promise<{ state: PersistedState; problems: AppProblem[] }>;
  save(state: PersistedState): Promise<void>;
}

export interface EngineOptions {
  store: Store;
  now?: () => Date;
  /** A new id, never used before, starting with `prefix`. */
  newId?: (prefix: string) => string;
  /** Called when keeping the data fails, so the person can be told. */
  onSaveFailed?: (error: unknown) => void;
}

export interface Engine extends HarnessApi {
  /** Resolves when everything changed so far is safely kept. */
  flush(): Promise<void>;
  /** Shows, or stops showing, something wrong with the app itself. */
  setProblem(problem: AppProblem, present: boolean): void;
}

/** Thrown for what this version of the app cannot do yet. The screens should not have asked. */
export class NotAvailableError extends Error {
  constructor(what: string) {
    super(`"${what}" needs a connection this version of the app does not have yet.`);
    this.name = 'NotAvailableError';
  }
}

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
  let snapshot: Snapshot = toSnapshot(loaded.state, loaded.problems);
  const listeners = new Set<() => void>();

  /* Keeping: one write at a time, and the last picture always wins. */
  let saving: Promise<void> = Promise.resolve();
  let queued = false;

  function keep(): void {
    if (queued) return;
    queued = true;
    saving = saving.then(async () => {
      // Whatever changed up to this moment goes in this write.
      queued = false;
      try {
        await store.save(toPersisted(snapshot));
      } catch (error) {
        options.onSaveFailed?.(error);
      }
    });
  }

  function update(next: Snapshot): void {
    if (next === snapshot) return;
    const before = snapshot;
    snapshot = next;
    const changedWhatIsKept =
      before.tasks !== next.tasks ||
      before.inbox !== next.inbox ||
      before.pending !== next.pending ||
      before.systems !== next.systems ||
      before.repositories !== next.repositories ||
      before.settings !== next.settings;
    if (changedWhatIsKept) keep();
    for (const listener of listeners) listener();
  }

  const context = (): ChangeContext => ({ now: now().toISOString(), newId });

  function apply<T>(changed: Changed<T>): T {
    update(changed.snapshot);
    return changed.result;
  }

  const refuse = (what: string) => async (): Promise<never> => {
    throw new NotAvailableError(what);
  };

  return {
    getSnapshot: () => snapshot,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    async addInboxItem(input) {
      return apply(change.addInboxItem(snapshot, input, context()));
    },
    async editInboxItem(id, patch) {
      update(change.editInboxItem(snapshot, id, patch));
    },
    async discardInboxItem(id) {
      update(change.discardInboxItem(snapshot, id));
    },
    organizeInboxItem: refuse('organizeInboxItem'),
    async convertInboxItem(id, draft) {
      // No card yet: the task lives on this computer until Azure is connected.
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

    async flush() {
      // A change made while a write is under way queues another one; wait until none is left.
      for (;;) {
        const seen = saving;
        await seen;
        if (seen === saving) return;
      }
    },

    setProblem(problem, present) {
      const without = snapshot.problems.filter((candidate) => !sameProblem(candidate, problem));
      const has = without.length !== snapshot.problems.length;
      if (has === present) return;
      update({ ...snapshot, problems: present ? [...without, problem] : without });
    },
  };
}
