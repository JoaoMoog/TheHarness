import type { Snapshot, TaskPatch } from '../api';
import type { InboxAuto, InboxItem, PrevalidationWait, Task, TaskDraft, TaskOrigin } from '../domain';
import { t } from '../textos';
import { originOf } from './transitions';
import type { ChangeContext, Changed } from './transitions';

/**
 * The changes Automático makes, as plain functions from one picture of the
 * app to the next, like every other change (see `transitions`). Whoever does
 * the slow part (asking the AI) is in `engine/auto`.
 */

function changeRequest(snapshot: Snapshot, inboxId: string, change: (item: InboxItem) => InboxItem): Snapshot {
  return { ...snapshot, inbox: snapshot.inbox.map((item) => (item.id === inboxId ? change(item) : item)) };
}

function changeTask(snapshot: Snapshot, taskId: string, change: (task: Task) => Task): Snapshot {
  return { ...snapshot, tasks: snapshot.tasks.map((task) => (task.id === taskId ? change(task) : task)) };
}

/** Where the app is with a request. */
export function setRequestStep(snapshot: Snapshot, inboxId: string, auto: InboxAuto | undefined): Snapshot {
  return changeRequest(snapshot, inboxId, (item) => {
    const { auto: _was, ...without } = item;
    return auto ? { ...without, auto } : without;
  });
}

/** A request waits in line to be turned into a task. */
export function queueRequest(snapshot: Snapshot, inboxId: string, trigger: InboxAuto['trigger'], now: string): Snapshot {
  return setRequestStep(snapshot, inboxId, { step: 'queued', trigger, attempts: 0, at: now });
}

/** A request whose reading was cut short by a problem with the connection waits in line again; that try does not count. */
export function backInLine(snapshot: Snapshot, inboxId: string, now: string): Snapshot {
  return changeRequest(snapshot, inboxId, (item) => ({
    ...item,
    auto: { step: 'queued', trigger: 'auto', attempts: Math.max(0, (item.auto?.attempts ?? 1) - 1), at: now },
  }));
}

/**
 * Automático was turned off: what only waited in its line is let go. The
 * requests stay in the inbox for the person; the tasks keep their "Pré-validar".
 * What had already started goes on to the end.
 */
export function dropQueue(snapshot: Snapshot): Snapshot {
  const waits = (item: InboxItem): boolean => item.auto?.step === 'queued';
  if (!snapshot.inbox.some(waits) && !snapshot.tasks.some((task) => task.prevalidation?.status === 'queued')) return snapshot;
  return {
    ...snapshot,
    inbox: snapshot.inbox.map((item): InboxItem => {
      if (!waits(item)) return item;
      const { auto: _was, ...left } = item;
      return left;
    }),
    tasks: snapshot.tasks.map((task): Task => {
      if (task.prevalidation?.status !== 'queued') return task;
      const { prevalidation: _never, ...rest } = task;
      return rest;
    }),
  };
}

/** The AI starts reading the request. */
export function markOrganizing(snapshot: Snapshot, inboxId: string, now: string): Snapshot {
  return changeRequest(snapshot, inboxId, (item) => ({
    ...item,
    auto: { step: 'organizing', trigger: item.auto?.trigger ?? 'auto', attempts: (item.auto?.attempts ?? 0) + 1, at: now },
  }));
}

/** The request stays in the inbox, with what the app found: it is not a request, or it could not be understood. */
export function markLeft(snapshot: Snapshot, inboxId: string, step: 'not-a-request' | 'failed', why: string, now: string): Snapshot {
  return changeRequest(snapshot, inboxId, (item) => ({
    ...item,
    auto: { step, trigger: item.auto?.trigger ?? 'auto', attempts: item.auto?.attempts ?? 0, at: now, why },
  }));
}

/**
 * A request becomes a task, written from `draft`, keeping where it came
 * from. The request leaves the inbox; its prints go with the task.
 */
export function createTaskFromRequest(
  snapshot: Snapshot,
  inboxId: string,
  draft: TaskDraft,
  how: { automatic: boolean; draftBy: TaskOrigin['draftBy']; requestedBy?: string },
  context: ChangeContext,
): Changed<Task> {
  const item = snapshot.inbox.find((candidate) => candidate.id === inboxId);
  if (!item) throw new Error(`Unknown request "${inboxId}".`);
  const requestedBy = how.requestedBy?.trim() || item.from;
  const task: Task = {
    id: context.newId('t'),
    title: draft.title,
    systemId: draft.systemId,
    requestedBy,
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
    history: [{ at: context.now, text: how.automatic ? t.auto.createdBy(requestedBy) : t.history.taskCreated(requestedBy) }],
    origin: originOf(item, { draftBy: how.draftBy, automatic: how.automatic }, context.now),
  };
  return {
    snapshot: { ...snapshot, tasks: [task, ...snapshot.tasks], inbox: snapshot.inbox.filter((candidate) => candidate.id !== inboxId) },
    result: task,
  };
}

/** Why the task's code was not read on its own; `undefined` when nothing stops it any more. */
export function noteWaiting(snapshot: Snapshot, taskId: string, waiting: PrevalidationWait | undefined): Snapshot {
  return changeTask(snapshot, taskId, (task) => {
    if (!task.origin || task.origin.waiting === waiting) return task;
    const { waiting: _was, ...origin } = task.origin;
    return { ...task, origin: waiting ? { ...origin, waiting } : origin };
  });
}

/**
 * The exact undo of making a task from a request: the task goes away and the
 * request comes back to the inbox as it was, with what the task said kept as
 * its draft, so nothing the person wrote is lost.
 */
export function returnTaskToInbox(snapshot: Snapshot, taskId: string): Changed<InboxItem> {
  const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
  if (!task?.origin) throw new Error(`Task "${taskId}" did not come from a request.`);
  const { request } = task.origin;
  const item: InboxItem = {
    id: request.id,
    text: request.text,
    from: request.from,
    source: request.source,
    receivedAt: request.receivedAt,
    systemId: request.systemId,
    images: request.images,
    messageIds: request.messageIds,
    suggestion: {
      title: task.title,
      summary: task.summary,
      acceptance: task.acceptance,
      systemId: task.systemId,
      priority: task.priority,
      dueOn: task.dueOn,
    },
  };
  return {
    snapshot: {
      ...snapshot,
      tasks: snapshot.tasks.filter((candidate) => candidate.id !== taskId),
      inbox: [item, ...snapshot.inbox.filter((candidate) => candidate.id !== item.id)],
    },
    result: item,
  };
}

/**
 * After the app opens again: a request Automático was reading goes back in
 * line (twice is enough: then it is left for the person); one the person had
 * asked for with a click is left for them to ask again.
 */
export function resumeAfterRestart(snapshot: Snapshot, now: string): Snapshot {
  const underWay = (item: InboxItem): boolean => item.auto?.step === 'organizing' || (item.auto?.step === 'queued' && item.auto.trigger === 'click');
  if (!snapshot.inbox.some(underWay)) return snapshot;
  return {
    ...snapshot,
    inbox: snapshot.inbox.map((item): InboxItem => {
      if (!item.auto || !underWay(item)) return item;
      if (item.auto.trigger === 'click') {
        const { auto: _was, ...left } = item;
        return left;
      }
      return item.auto.attempts >= 2
        ? { ...item, auto: { ...item.auto, step: 'failed', why: t.auto.failed, at: now } }
        : { ...item, auto: { ...item.auto, step: 'queued', at: now } };
    }),
  };
}

/**
 * The person corrects a task. A pre-validation already done no longer matches
 * a task whose title, description, acceptance or system changed: it says so.
 */
export function editTask(snapshot: Snapshot, taskId: string, patch: TaskPatch, context: ChangeContext): Snapshot {
  return changeTask(snapshot, taskId, (task) => {
    const next: Task = { ...task, lastActivityAt: context.now };
    if (patch.title !== undefined && patch.title.trim()) next.title = patch.title.trim();
    if (patch.summary !== undefined) next.summary = patch.summary.trim();
    if (patch.acceptance !== undefined) next.acceptance = patch.acceptance.map((line) => line.trim()).filter(Boolean);
    if (patch.priority !== undefined) next.priority = patch.priority;
    if (patch.systemId !== undefined) {
      if (patch.systemId) next.systemId = patch.systemId;
      else delete next.systemId;
    }
    if (patch.dueOn !== undefined) {
      if (patch.dueOn) next.dueOn = patch.dueOn;
      else delete next.dueOn;
    }
    if (patch.requestedBy !== undefined) {
      if (patch.requestedBy.trim()) next.requestedBy = patch.requestedBy.trim();
      else delete next.requestedBy;
    }
    // What the AI read depends on what was asked, and on which system's code it read.
    const asked = (candidate: Task): string => JSON.stringify([candidate.title, candidate.summary, candidate.acceptance, candidate.systemId]);
    if (next.prevalidation?.status === 'done' && asked(next) !== asked(task)) next.prevalidation = { ...next.prevalidation, status: 'stale' };
    return next;
  });
}
