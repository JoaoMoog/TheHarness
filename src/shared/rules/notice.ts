import type { Snapshot } from '../api';
import type { NoticeState } from '../desktop';
import type { CapturedImage, Task } from '../domain';
import { t } from '../textos';
import { canUndo } from './auto';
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
