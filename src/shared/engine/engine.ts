import type { HarnessApi, Snapshot } from '../api';
import type { AppProblem, BrainNote, ConnectionId } from '../domain';
import { fileOf } from '../rules/brain-file';
import { brainPages } from '../rules/brain-pages';
import { featuresOf } from '../rules/features';
import { VARIABLES } from '../rules/variables';
import { brainFromOutside, checked, logSince, markMissing, tendNotes, withCounts, withUnreadable } from '../state/brain';
import { interruptAll, setSecretPresence } from '../state/connected';
import { focusTask, recoverFocus } from '../state/focus';
import * as change from '../state/transitions';
import { conversationActions } from './conversation';
import type { ChangeContext, Changed } from '../state/transitions';
import { autoActions } from './auto';
import { createMemoryBrainStore } from './brain-store';
import type { BrainLoaded, BrainStore } from './brain-store';
import { boardActions } from './board';
import { cardActions } from './cards';
import { connectedActions } from './connected';
import { localAiActions, localAiRound } from './local-ai';
import { voiceActions } from './voice';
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
  /** Where the second brain is kept: its notes and its journal. Without one, it is kept in memory. */
  brain?: BrainStore;
}

export interface Engine extends HarnessApi {
  /** Resolves when everything changed so far is safely kept. */
  flush(): Promise<void>;
  /** Shows, or stops showing, something wrong with the app itself. */
  setProblem(problem: AppProblem, present: boolean): void;
  /** Says whether a secret is kept, after the desktop app kept or forgot it. */
  setSecretPresence(name: string, kept: boolean): void;
  /** Stops everything under way: the app is closing. */
  dispose(): void;
  /**
   * The gardener, while the computer is idle: checks that the files the
   * notes name are still there, lifts, archives and merges notes, takes old
   * words out of the journal and writes the folder's pages again. With
   * `localAi` (the app says when the local AI may work), it also turns notes
   * into vectors and has the gardener's model look at pairs of notes; the
   * `signal` stops that at once.
   */
  tendBrain(options?: { signal?: AbortSignal; localAi?: boolean }): Promise<void>;
}

/** How long one idle round of the local AI may take, when nothing else stops it; the rest waits for the next one. */
const ROUND_TIMEOUT_MS = 30 * 60_000;

/** The journal keeps what notes said for this long, so a change can be undone; after that, only what happened. */
const JOURNAL_WORDS_DAYS = 30;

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
  const fail = (error: unknown): void => options.onSaveFailed?.(error);

  // The second brain: its notes are files of their own, with their counts kept with the rest of the data.
  const brain = options.brain ?? createMemoryBrainStore();
  const nothing: BrainLoaded = { notes: [], journal: [], unreadable: [] };
  const brainLoaded = await brain.load(logSince(now().toISOString())).catch((error: unknown) => (fail(error), nothing));
  const oldNotes = loaded.state.oldBrain ?? [];
  let notes: BrainNote[] = brainLoaded.notes.map((file) => withCounts(file, loaded.state.brainStats[file.id]));
  /** Notes that are still to move to their own files: until they do, the data file keeps them. */
  let notMoved: BrainNote[] | undefined;
  /** The notes moved to their own files just now: the data file lets them go at once. */
  let moved = false;
  if (brainLoaded.notes.length === 0 && oldNotes.length > 0) {
    // Before 0.9.0 the notes were kept with the rest of the data. They move to their own files, once.
    notes = oldNotes;
    if (!loaded.readOnly) {
      await brain
        .save({ notes: oldNotes.map(fileOf), removed: [], events: [], pages: brainPages({ brain: oldNotes, systems: loaded.state.systems }) })
        .then(() => (moved = true))
        .catch((error: unknown) => {
          fail(error);
          notMoved = oldNotes;
        });
    }
  }

  let snapshot: Snapshot = withUnreadable(
    { ...toSnapshot(loaded.state, loaded.problems, available, now(), options.secretsKept), brain: notes, brainLog: brainLoaded.journal },
    brainLoaded.unreadable,
  );
  /** What a newer version of the app wrote at the top of the file: written back as it was. */
  const extra = notMoved ? { ...loaded.state.extra, brain: notMoved } : loaded.state.extra;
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
        fail(error);
      }
    });
  }

  /**
   * What changed in the second brain is written in the same line as the rest:
   * the notes that changed (one whose file says the same is left alone), the
   * ones that are gone, and the new lines of the journal.
   */
  function keepBrain(before: Snapshot, next: Snapshot): void {
    if (loaded.readOnly) return;
    const was = new Map(before.brain.map((note) => [note.id, note]));
    const changed = next.brain.filter((note) => was.get(note.id) !== note).map(fileOf);
    const still = new Set(next.brain.map((note) => note.id));
    const removed = before.brain.filter((note) => !still.has(note.id)).map((note) => note.id);
    const seen = new Set(before.brainLog.map((event) => event.id));
    const events = next.brainLog.filter((event) => !seen.has(event.id));
    if (changed.length === 0 && removed.length === 0 && events.length === 0) return;
    const pages = brainPages(next);
    saving = saving.then(async () => {
      try {
        await brain.save({ notes: changed, removed, events, pages });
      } catch (error) {
        fail(error);
      }
    });
  }

  function update(changed: Snapshot): void {
    if (changed === snapshot) return;
    const before = snapshot;
    // What the app can do follows what is connected.
    const next = changed.connections === before.connections ? changed : { ...changed, features: featuresOf(changed.connections) };
    snapshot = next;
    if (before.brain !== next.brain || before.brainLog !== next.brainLog) keepBrain(before, next);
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

  /** The variables that point at the local AI's models. */
  const LOCAL_AI_VARIABLES: ReadonlySet<string> = new Set(VARIABLES.filter((variable) => variable.group === 'local-ai').map((variable) => variable.name));

  const refuse = (what: string) => async (): Promise<never> => {
    throw new NotAvailableError(what);
  };

  if (moved) keep();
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
  // The local AI: its files and "Testar". What is on the computer is read right after the
  // engine is handed over: a file pointed at in Administração is read through the engine.
  const localAi = localAiActions({ read: () => snapshot, write: update, services });
  // The voice: what the person says, as text (its model is one of the local AI's files).
  const voice = voiceActions({ services });
  let firstLook: ReturnType<typeof setTimeout> | undefined;
  if (services.localAi) {
    update({ ...snapshot, localAi: { search: {}, gardener: {}, voice: {} } });
    firstLook = setTimeout(() => void localAi.refresh().catch(fail), 0);
  }
  // What the app writes on the person's cards: their state, hours and "onde parei".
  const board = boardActions({ read: () => snapshot, write: update, context, services, kept: () => saving });
  /** Whatever waits for a card goes now; what cannot, waits for the next time. */
  const sendToCards = (): void => void board.send();
  // The Conversa: the questions of the day, the answers understood, each change with "Desfazer".
  const conversation = conversationActions({
    read: () => snapshot,
    write: update,
    context,
    services,
    sendToCards,
    received: (inboxId) => automatic.received(inboxId),
    undoTask: (taskId) => automatic.undoTask(taskId),
    undoCardMove: (taskId) => board.undoCardMove(taskId),
  });
  // The app closed in the middle of a Conversa: what was said about where the person stopped reaches the cards now.
  update(change.releaseHeldNotes(snapshot));
  // Notes the person changes in the brain's folder, in an editor, are theirs: the app takes them in.
  const stopWatching = loaded.readOnly ? undefined : brain.watch?.((outside) => update(brainFromOutside(snapshot, outside, context())));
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
    previewConclude: board.previewConclude,
    concludeTask: board.concludeTask,
    undoCardMove: board.undoCardMove,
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
      clearTimeout(firstLook);
      stopWatching?.();
      automatic.dispose();
      connected.dispose();
      conversation.dispose();
    },
    ...cards,
    chooseLocalAiFiles: localAi.chooseLocalAiFiles,
    cancelLocalAi: localAi.cancelLocalAi,
    removeLocalAi: localAi.removeLocalAi,
    testLocalAi: localAi.testLocalAi,
    ...voice,
    startConversation: conversation.startConversation,
    answerConversation: conversation.answerConversation,
    skipQuestion: conversation.skipQuestion,
    undoConversationChange: conversation.undoConversationChange,
    acceptConversationChange: conversation.acceptConversationChange,
    endConversation: conversation.endConversation,
    // A model pointed at in Administração (IA_LOCAL_MODELO, IA_LOCAL_BUSCA) counts at once, without opening the app again.
    async setVariable(name, value) {
      await connected.setVariable(name, value);
      if (services.localAi && LOCAL_AI_VARIABLES.has(name)) await localAi.refresh().catch(fail);
    },
    async importVariables(text) {
      const imported = await connected.importVariables(text);
      if (services.localAi) await localAi.refresh().catch(fail);
      return imported;
    },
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

    async tendBrain({ signal, localAi = false } = {}) {
      if (loaded.readOnly) return;
      const check = services.repos?.pathExists;
      if (check) {
        const holding: string[] = [];
        for (const note of snapshot.brain) {
          if (note.status !== 'active' || note.paths.length === 0) continue;
          const roots = snapshot.repositories.filter((repository) => note.repositoryIds.includes(repository.id) && repository.localPath).map((each) => each.localPath);
          if (roots.length === 0) continue;
          let missing: string | undefined;
          for (const path of note.paths) {
            let found = false;
            for (const root of roots) if (await check(root, path).catch(() => true)) found = true;
            if (!found) missing ??= path;
          }
          if (missing) update(markMissing(snapshot, note.id, missing, context(), 'gardener'));
          else holding.push(note.id);
        }
        update(checked(snapshot, holding, context()));
      }
      update(tendNotes(snapshot, context()));
      if (localAi && services.localAi) {
        const thinking = signal ?? AbortSignal.timeout(ROUND_TIMEOUT_MS);
        try {
          await localAiRound({ read: () => snapshot, write: update, services, context, now }, thinking);
        } finally {
          // The round is over: the process and its memory go now.
          services.localAi.release();
        }
      }
      const before = new Date(now().getTime() - JOURNAL_WORDS_DAYS * 24 * 60 * 60 * 1000).toISOString();
      saving = saving.then(async () => {
        try {
          await brain.compact?.(before);
          // The pages say what the notes say now: a system renamed, a note in use again.
          await brain.save({ notes: [], removed: [], events: [], pages: brainPages(snapshot) });
        } catch (error) {
          fail(error);
        }
      });
      await saving;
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
