import type { Snapshot } from '../api';
import type { FocusNoticeState, NoticeState } from '../desktop';
import type { CapturedImage, Task } from '../domain';
import { t } from '../textos';
import { dayLine } from '../format/calendar';
import { firstStepText, whyText } from '../format/next';
import { canUndo } from './auto';
import { suggestNext } from './next';
import { tasksToOffer } from './pending';

/**
 * What the notice says about a request just picked, wherever it went since:
 * still in the inbox, being read by Automático, filed under a task, or made
 * into one, with how far the reading of its code got. One rule for the little
 * window in the corner and for the notice inside the app.
 */

/** How many messages a request was made of, when more than one. */
function countOf(images: CapturedImage[] | undefined, messageIds: string[] | undefined): number | undefined {
  const count = Math.max(images?.length ?? 0, messageIds?.length ?? 0);
  return count > 1 ? count : undefined;
}

/** Where the reading of a task's code is, in the few words the notice has room for. */
function readingOf(task: Task): NoticeState['prevalidation'] {
  const run = task.prevalidation;
  if (!run) return undefined;
  const questions = run.findings.filter((finding) => finding.section === 'questions' && !finding.verdict).length;
  const status = run.status === 'queued' || run.status === 'running' ? run.status : run.status === 'done' || run.status === 'stale' ? 'done' : 'ended';
  return { status, questions, ...(task.requestedBy ? { askTo: task.requestedBy } : {}) };
}

/** `null` when the request is gone: discarded, or its task removed. */
export function noticeStateOf(snapshot: Snapshot, requestId: string): NoticeState | null {
  const request = snapshot.inbox.find((item) => item.id === requestId);
  if (request) {
    const step = request.auto?.step;
    const shown = {
      id: request.id,
      text: request.text,
      from: request.from,
      image: request.images?.[0],
      count: countOf(request.images, request.messageIds),
      needsText: request.text === t.pick.noText,
      canUndo: false,
    };
    if (step === 'queued' || step === 'organizing') return { ...shown, stage: 'working', tasks: [] };
    if (step === 'not-a-request') return { ...shown, stage: 'not-a-request', tasks: [], why: request.auto?.why };
    return {
      ...shown,
      stage: 'saved',
      tasks: tasksToOffer(snapshot, request.from).map(({ id, title }) => ({ id, title })),
      ...(step === 'failed' ? { why: request.auto?.why } : {}),
    };
  }

  const followUp = snapshot.pending.find((item) => item.id === requestId);
  if (followUp) {
    const task = snapshot.tasks.find((candidate) => candidate.id === followUp.taskId);
    return {
      id: followUp.id,
      stage: 'follow-up',
      text: followUp.text,
      from: followUp.from,
      image: followUp.images?.[0],
      count: countOf(followUp.images, followUp.messageIds),
      tasks: [],
      needsText: false,
      task: task ? { id: task.id, title: task.title } : undefined,
      // Filing it is undone exactly, while it is still open.
      canUndo: !followUp.doneAt,
    };
  }

  // A card that came from Azure: the notice is about its task.
  const fromCard = snapshot.tasks.find((candidate) => candidate.id === requestId && candidate.card && !candidate.origin);
  if (fromCard) {
    const cardSystem = snapshot.systems.find((candidate) => candidate.id === fromCard.systemId);
    return {
      id: fromCard.id,
      stage: 'card',
      text: fromCard.summary,
      tasks: [],
      needsText: false,
      task: { id: fromCard.id, title: fromCard.title, ...(cardSystem ? { system: cardSystem.name } : {}) },
      systems: cardSystem ? undefined : snapshot.systems.map(({ id, name }) => ({ id, name })),
      prevalidation: readingOf(fromCard),
      ...(cardSystem || snapshot.systems.length === 0 ? {} : { waiting: 'system' as const }),
      canUndo: false,
    };
  }

  const task = snapshot.tasks.find((candidate) => candidate.origin?.request.id === requestId);
  if (!task?.origin) return null;
  const { request: origin } = task.origin;
  const system = snapshot.systems.find((candidate) => candidate.id === task.systemId);
  return {
    id: origin.id,
    stage: 'task',
    text: origin.text,
    from: origin.from,
    image: origin.images?.[0],
    count: countOf(origin.images, origin.messageIds),
    tasks: [],
    needsText: false,
    task: { id: task.id, title: task.title, ...(system ? { system: system.name } : {}) },
    systems: system ? undefined : snapshot.systems.map(({ id, name }) => ({ id, name })),
    prevalidation: readingOf(task),
    waiting: task.origin.waiting,
    canUndo: canUndo(snapshot, task),
  };
}

/**
 * The requests whose task just had its code read by Automático, from one
 * picture of the app to the next: the notice comes back for them when the
 * person is not looking at the app.
 */
export function readByAutomatic(before: Pick<Snapshot, 'tasks'>, after: Pick<Snapshot, 'tasks'>): string[] {
  if (before.tasks === after.tasks) return [];
  const was = new Map(before.tasks.map((task) => [task.id, task.prevalidation]));
  return after.tasks.flatMap((task) => {
    const run = task.prevalidation;
    if (!run?.automatic || run.status !== 'done') return [];
    // What the notice is about: the request a task came from, or the task of a card.
    const about = task.origin?.request.id ?? (task.card ? task.id : undefined);
    if (about === undefined) return [];
    const earlier = was.get(task.id);
    return earlier?.runId === run.runId && earlier.status === 'done' ? [] : [about];
  });
}

/** The tasks of cards that just arrived from Azure: the notice says so when the person is not looking. */
export function cardsArrived(before: Pick<Snapshot, 'tasks'>, after: Pick<Snapshot, 'tasks'>): string[] {
  if (before.tasks === after.tasks) return [];
  const known = new Set(before.tasks.map((task) => task.id));
  return after.tasks.filter((task) => !known.has(task.id) && task.card?.arrivedAt).map((task) => task.id);
}

/* --------------------------------------------- the task the person is on */

/** What a notice about the task the person is on is about; what it says is worked out from the data each time. */
export type FocusSeed =
  /** The person switched to `taskId` (by its branch); `leftId` is the task left behind. */
  | { kind: 'switched'; taskId: string; leftId?: string }
  /** The task was paused: someone called, or a meeting began (`meeting` is its name). */
  | { kind: 'stopped'; taskId: string; for: 'called' | 'meeting'; meeting?: string }
  /** Back after a long while, or after a meeting: go back to it? `held` notices waited during the meeting. */
  | { kind: 'back'; taskId: string; afterMeeting?: boolean; held?: number }
  /** Where to start: the best task now, past the ones skipped. */
  | { kind: 'suggest'; skip: string[]; freeMinutes?: number; checkedOut?: string[]; afterMeeting?: boolean; held?: number };

/** After a meeting: the time free now, and what waited, in words. */
function afterMeeting(snapshot: Snapshot, seed: FocusSeed, now: Date): Partial<FocusNoticeState> {
  if ((seed.kind !== 'back' && seed.kind !== 'suggest') || !seed.afterMeeting) return {};
  const free = snapshot.meetings ? dayLine(snapshot.meetings.items, now, snapshot.settings.workday) : null;
  return { afterMeeting: true, ...(free ? { free } : {}), ...(seed.held ? { held: t.focusNotice.held(seed.held) } : {}) };
}

const plainNotice = (id: string, task: { id: string; title: string }): Omit<NoticeState, 'focus'> => ({
  id,
  stage: 'focus',
  text: '',
  tasks: [],
  needsText: false,
  canUndo: false,
  task: { id: task.id, title: task.title },
});

/** The notice about the task the person is on; `null` when there is nothing left to say. */
export function focusNoticeOf(snapshot: Snapshot, seed: FocusSeed, now: Date): NoticeState | null {
  if (seed.kind === 'suggest') {
    const suggestion = suggestNext(snapshot, now, { skip: seed.skip, ...(seed.freeMinutes === undefined ? {} : { freeMinutes: seed.freeMinutes }), ...(seed.checkedOut ? { checkedOut: new Set(seed.checkedOut) } : {}) });
    const task = suggestion && snapshot.tasks.find((candidate) => candidate.id === suggestion.taskId);
    if (!suggestion || !task) return null;
    return {
      ...plainNotice(`focus:suggest:${task.id}`, task),
      focus: {
        kind: 'suggest',
        task: { id: task.id, title: task.title },
        why: whyText(suggestion.reasons, now),
        ...(suggestion.firstStep ? { firstStep: firstStepText(suggestion.firstStep) } : {}),
        ...afterMeeting(snapshot, seed, now),
      },
    };
  }
  const task = snapshot.tasks.find((candidate) => candidate.id === seed.taskId);
  if (!task) return null;
  const about = { id: task.id, title: task.title };
  if (seed.kind === 'switched') {
    const left = seed.leftId ? snapshot.tasks.find((candidate) => candidate.id === seed.leftId) : undefined;
    const moved = task.board?.moved && task.cardId !== undefined && task.card?.state === task.board.moved.to ? { cardId: task.cardId, from: task.board.moved.from, to: task.board.moved.to } : undefined;
    return {
      ...plainNotice(`focus:switched:${task.id}`, task),
      focus: { kind: 'switched', task: about, ...(left ? { left: { id: left.id, title: left.title, ...(left.stoppedAt ? { note: left.stoppedAt.note } : {}) } } : {}), ...(moved ? { moved } : {}) },
    };
  }
  const note = task.stoppedAt?.note;
  return {
    ...plainNotice(`focus:${seed.kind}:${task.id}`, task),
    focus: {
      kind: seed.kind,
      task: about,
      ...(note ? { note } : {}),
      ...(seed.kind === 'stopped' ? { stoppedFor: seed.for, ...(seed.meeting ? { meeting: seed.meeting } : {}) } : {}),
      ...afterMeeting(snapshot, seed, now),
    },
  };
}
