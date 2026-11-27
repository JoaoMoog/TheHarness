import type { InboxItemPatch, NewInboxItem, NewPendingItem, Snapshot, StartTaskInput } from '../api';
import type {
  InboxItem,
  PendingItem,
  PipelineStage,
  RepositoryDef,
  Settings,
  SystemDef,
  Task,
  TaskDraft,
  TaskOrigin,
  TaskStage,
} from '../domain';
import { t } from '../textos';
import { noteForCard } from './board';
import { endFocusOn } from './focus';

/**
 * Every change a person makes to their own data, as a plain function from one
 * picture of the app to the next. The sample and the real app both go through
 * here, so a rule is written, and tested, once.
 *
 * Nothing in this file talks to the outside: no Azure, no git, no AI.
 */

/** What a change needs from the outside world: the time and a fresh id. */
export interface ChangeContext {
  now: string;
  newId: (prefix: string) => string;
}

export interface Changed<T> {
  snapshot: Snapshot;
  result: T;
}

function requireTask(snapshot: Snapshot, taskId: string): Task {
  const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
  if (!task) throw new Error(`Unknown task "${taskId}".`);
  return task;
}

function requireRequest(snapshot: Snapshot, inboxId: string): InboxItem {
  const item = snapshot.inbox.find((candidate) => candidate.id === inboxId);
  if (!item) throw new Error(`Unknown request "${inboxId}".`);
  return item;
}

function requirePending(snapshot: Snapshot, pendingId: string): PendingItem {
  const item = snapshot.pending.find((candidate) => candidate.id === pendingId);
  if (!item) throw new Error(`Unknown follow-up "${pendingId}".`);
  return item;
}

function changeTask(snapshot: Snapshot, taskId: string, change: (task: Task) => Task): Snapshot {
  requireTask(snapshot, taskId);
  return { ...snapshot, tasks: snapshot.tasks.map((task) => (task.id === taskId ? change(task) : task)) };
}

/** A line in the task's history. It records what happened; it does not count as working on the task. */
const noted = (task: Task, text: string, now: string): Task => ({
  ...task,
  history: [{ at: now, text }, ...task.history],
});

/** A line in the history for something the person did on the task itself. */
const worked = (task: Task, text: string, now: string): Task => ({ ...noted(task, text, now), lastActivityAt: now });

/* ---------------------------------------------------------------- requests */

export function addInboxItem(snapshot: Snapshot, input: NewInboxItem, context: ChangeContext): Changed<InboxItem> {
  const item: InboxItem = { id: context.newId('in'), receivedAt: context.now, ...input };
  return { snapshot: { ...snapshot, inbox: [item, ...snapshot.inbox] }, result: item };
}

/** Corrects a request. An empty text is not a correction, and an empty name means nobody was named. */
export function editInboxItem(snapshot: Snapshot, inboxId: string, patch: InboxItemPatch): Snapshot {
  requireRequest(snapshot, inboxId);
  return {
    ...snapshot,
    inbox: snapshot.inbox.map((item) => {
      if (item.id !== inboxId) return item;
      const text = patch.text?.trim();
      const { from: _was, ...unnamed } = item;
      const named = patch.from === undefined ? item : patch.from.trim() ? { ...item, from: patch.from.trim() } : unnamed;
      return text ? { ...named, text } : named;
    }),
  };
}

export function discardInboxItem(snapshot: Snapshot, inboxId: string): Snapshot {
  return { ...snapshot, inbox: snapshot.inbox.filter((item) => item.id !== inboxId) };
}

/**
 * A request becomes a task. `cardId` is given when a card was created for it;
 * without one the task lives on this computer only, for now.
 */
export function convertInboxItem(
  snapshot: Snapshot,
  inboxId: string,
  draft: TaskDraft,
  context: ChangeContext,
  card?: { cardId: number },
): Changed<Task> {
  const item = requireRequest(snapshot, inboxId);
  const task: Task = {
    ...taskFrom(item, draft, context, card),
    history: [{ at: context.now, text: card ? t.history.cardCreated(item.from) : t.history.taskCreated(item.from) }],
    origin: originOf(item, { draftBy: 'person', automatic: false }, context.now),
  };
  return {
    snapshot: { ...snapshot, tasks: [task, ...snapshot.tasks], inbox: snapshot.inbox.filter((candidate) => candidate.id !== inboxId) },
    result: task,
  };
}

/** The request as it was, kept on the task it became: its prints stay, and "Desfazer" can put it back exactly. */
export function originOf(item: InboxItem, how: Pick<TaskOrigin, 'draftBy' | 'automatic'>, now: string): TaskOrigin {
  return {
    request: {
      id: item.id,
      text: item.text,
      from: item.from,
      source: item.source,
      receivedAt: item.receivedAt,
      systemId: item.systemId,
      images: item.images,
      messageIds: item.messageIds,
    },
    ...how,
    createdAt: now,
  };
}

/** A new task from a request and what it should say. */
function taskFrom(item: InboxItem, draft: TaskDraft, context: ChangeContext, card?: { cardId: number }): Omit<Task, 'history'> {
  return {
    id: card ? `t-${card.cardId}` : context.newId('t'),
    cardId: card?.cardId,
    title: draft.title,
    systemId: draft.systemId,
    requestedBy: item.from,
    summary: draft.summary,
    acceptance: draft.acceptance,
    priority: draft.priority ?? 2,
    dueOn: draft.dueOn,
    stage: 'todo',
    lastActivityAt: context.now,
    repositories: [],
    review: { status: 'none' },
    promotions: { dev: { status: 'not-started' }, hml: { status: 'not-started' }, prod: { status: 'not-started' } },
    clientValidation: 'not-sent',
    documents: [],
  };
}

/* --------------------------------------------------------------- follow-ups */

/** The request leaves the inbox and becomes something to do on the task. It keeps its id. */
export function attachRequestToTask(
  snapshot: Snapshot,
  inboxId: string,
  taskId: string,
  context: ChangeContext,
): Changed<PendingItem> {
  const item = requireRequest(snapshot, inboxId);
  const pending: PendingItem = {
    id: item.id,
    taskId,
    text: item.text,
    from: item.from,
    source: item.source,
    createdAt: item.receivedAt,
    images: item.images,
    messageIds: item.messageIds,
  };
  const withNote = changeTask(snapshot, taskId, (task) => noted(task, t.history.pendingAdded, context.now));
  return {
    snapshot: {
      ...withNote,
      inbox: withNote.inbox.filter((candidate) => candidate.id !== inboxId),
      pending: [pending, ...withNote.pending],
    },
    result: pending,
  };
}

/** The undo of `attachRequestToTask`: back to the inbox, as it was. */
export function detachPending(snapshot: Snapshot, pendingId: string): Changed<InboxItem> {
  const pending = requirePending(snapshot, pendingId);
  const task = snapshot.tasks.find((candidate) => candidate.id === pending.taskId);
  const item: InboxItem = {
    id: pending.id,
    text: pending.text,
    from: pending.from,
    source: pending.source,
    receivedAt: pending.createdAt,
    systemId: task?.systemId,
    images: pending.images,
    messageIds: pending.messageIds,
  };
  return {
    snapshot: {
      ...snapshot,
      pending: snapshot.pending.filter((candidate) => candidate.id !== pendingId),
      inbox: [item, ...snapshot.inbox],
    },
    result: item,
  };
}

export function addPending(
  snapshot: Snapshot,
  taskId: string,
  input: NewPendingItem,
  context: ChangeContext,
): Changed<PendingItem> {
  requireTask(snapshot, taskId);
  const pending: PendingItem = { id: context.newId('pe'), taskId, createdAt: context.now, ...input };
  return { snapshot: { ...snapshot, pending: [pending, ...snapshot.pending] }, result: pending };
}

export function setPendingDone(snapshot: Snapshot, pendingId: string, done: boolean, context: ChangeContext): Snapshot {
  requirePending(snapshot, pendingId);
  return {
    ...snapshot,
    pending: snapshot.pending.map((item) => {
      if (item.id !== pendingId) return item;
      const { doneAt: _was, ...open } = item;
      return done ? { ...open, doneAt: context.now } : open;
    }),
  };
}

export function removePending(snapshot: Snapshot, pendingId: string): Snapshot {
  return { ...snapshot, pending: snapshot.pending.filter((item) => item.id !== pendingId) };
}

/* -------------------------------------------------------------------- tasks */

/** Moves a task by hand, for when nothing is connected to say where it is. */
export function moveTask(snapshot: Snapshot, taskId: string, stage: TaskStage, context: ChangeContext): Snapshot {
  // A finished task is no longer the one the person is on: its time stops here.
  const before = stage === 'done' ? endFocusOn(snapshot, taskId, context) : snapshot;
  return changeTask(before, taskId, (task) =>
    task.stage === stage ? task : worked({ ...task, stage }, t.history.moved(t.stage[stage]), context.now),
  );
}

export function startTask(snapshot: Snapshot, input: StartTaskInput, context: ChangeContext): Snapshot {
  const names = new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(input.repositoryIds);
  return changeTask(snapshot, input.taskId, (task) =>
    worked(
      {
        ...task,
        stage: 'doing',
        repositories: input.repositoryIds.map((repositoryId) => ({
          repositoryId,
          branch: input.branch,
          unsentChanges: 0,
          changedFiles: 0,
        })),
      },
      input.repositoryIds.length > 0 ? t.history.started(names) : t.history.startedPlain,
      context.now,
    ),
  );
}

/** Where the person stopped. On a card task it also joins today's comment on the card, when the person wants that. */
/**
 * "Onde parei". With `holdCard` (a Conversa), the comment on the card waits
 * until the Conversa ends; a correction while one is still waiting waits too,
 * and takes its place.
 */
export function saveStoppedNote(snapshot: Snapshot, taskId: string, note: string, context: ChangeContext, options: { holdCard?: boolean } = {}): Snapshot {
  return changeTask(snapshot, taskId, (task) => {
    const toCard = Boolean(task.card) && snapshot.settings.cardNotes;
    const hold = toCard && (options.holdCard === true || (task.stoppedAt?.cardHeld === true && conversationOpen(snapshot)));
    const kept = worked({ ...task, stoppedAt: { note, at: context.now, ...(hold ? { cardHeld: true as const } : {}) } }, t.history.stoppedNote, context.now);
    return toCard && !hold ? noteForCard(kept, note, context.now) : kept;
  });
}

/** A Conversa is open: what it says about where the person stopped waits for its end to reach the cards. */
export const conversationOpen = (snapshot: Pick<Snapshot, 'conversation'>): boolean => Boolean(snapshot.conversation && !snapshot.conversation.endedAt);

/**
 * The comments held back while a Conversa was open go to their cards, each
 * with the time it was said; a task whose note changed since keeps the new
 * one. Called when the Conversa ends, and when the app opens (it may have
 * closed in the middle of one).
 */
export function releaseHeldNotes(snapshot: Snapshot): Snapshot {
  if (!snapshot.tasks.some((task) => task.stoppedAt?.cardHeld)) return snapshot;
  return {
    ...snapshot,
    tasks: snapshot.tasks.map((task) => {
      const stopped = task.stoppedAt;
      if (!stopped?.cardHeld) return task;
      const { cardHeld: _held, ...released } = stopped;
      const freed: Task = { ...task, stoppedAt: released };
      return task.card && snapshot.settings.cardNotes ? noteForCard(freed, released.note, released.at) : freed;
    }),
  };
}

/* ----------------------------------------------------------------- settings */

export function saveSettings(snapshot: Snapshot, patch: Partial<Settings>): Snapshot {
  return { ...snapshot, settings: { ...snapshot.settings, ...patch } };
}

export function saveSystem(snapshot: Snapshot, system: SystemDef): Snapshot {
  const known = snapshot.systems.some((candidate) => candidate.id === system.id);
  return {
    ...snapshot,
    systems: known
      ? snapshot.systems.map((candidate) => (candidate.id === system.id ? system : candidate))
      : [...snapshot.systems, system],
  };
}

export function saveRepository(snapshot: Snapshot, repository: RepositoryDef): Snapshot {
  return {
    ...snapshot,
    repositories: snapshot.repositories.map((candidate) => (candidate.id === repository.id ? repository : candidate)),
  };
}

export function savePipelineStages(snapshot: Snapshot, pipelineId: string, stages: PipelineStage[]): Snapshot {
  return {
    ...snapshot,
    pipelines: snapshot.pipelines.map((pipeline) => (pipeline.id === pipelineId ? { ...pipeline, stages } : pipeline)),
  };
}
