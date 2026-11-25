import type { Snapshot } from '../api';
import type { FocusHow, PauseWhy, Task } from '../domain';
import { minutesBetween, withStretch } from '../rules/time-spent';
import { t } from '../textos';
import { hoursToCard, withBoard } from './board';
import type { ChangeContext } from './transitions';

/**
 * The task the person is on right now, as plain changes to the picture. Its
 * time is counted from the moment it became the one, and every stretch that
 * ends is kept on the task. A card task's minutes also wait to go to the card.
 */

/**
 * The picture without the task the person is on, or the one they paused. The
 * key stays, with nothing in it: a picture merged over the last one (as the
 * sample does) loses it too.
 */
function without<K extends 'focus' | 'paused'>(snapshot: Snapshot, key: K): Snapshot {
  return snapshot[key] === undefined ? snapshot : { ...snapshot, [key]: undefined };
}

/** The stretch under way ends at `end`: it is kept on the task, and the task is no longer the one. */
function closeStretch(snapshot: Snapshot, end: string): Snapshot {
  const focus = snapshot.focus;
  if (!focus) return snapshot;
  const rest = without(snapshot, 'focus');
  const minutes = minutesBetween(focus.since, end);
  if (minutes <= 0) return rest;
  const counted = (task: Task): Task => {
    const timed: Task = {
      ...task,
      time: withStretch(task.time, { start: focus.since, end }, new Date(end)),
      lastActivityAt: task.lastActivityAt > end ? task.lastActivityAt : end,
    };
    return task.card && snapshot.settings.cardHours ? hoursToCard(timed, minutes) : timed;
  };
  return { ...rest, tasks: rest.tasks.map((task) => (task.id === focus.taskId ? counted(task) : task)) };
}

/**
 * "Fazer agora": the task the person is on from now. The one before stops
 * counting. A task still to do is started; its card, when it is still at the
 * start of its board, is set to move to "in progress".
 */
export function focusTask(snapshot: Snapshot, taskId: string, how: FocusHow, context: ChangeContext): Snapshot {
  const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
  if (!task) throw new Error(`Unknown task "${taskId}".`);
  if (task.stage === 'done' || snapshot.focus?.taskId === taskId) return snapshot;
  const closed = without(closeStretch(snapshot, context.now), 'paused');
  const started = (current: Task): Task => {
    const moving = current.card?.category === 'proposed' && snapshot.features.cardsMove && current.board?.move === undefined;
    const begun: Task =
      current.stage === 'todo'
        ? { ...current, stage: 'doing', history: [{ at: context.now, text: t.history.startedPlain }, ...current.history] }
        : current;
    const active: Task = { ...begun, lastActivityAt: context.now };
    return moving && current.card
      ? withBoard(active, (board) => ({ ...board, move: { why: 'start', from: current.card?.state ?? '', at: context.now } }))
      : active;
  };
  return {
    ...closed,
    tasks: closed.tasks.map((candidate) => (candidate.id === taskId ? started(candidate) : candidate)),
    focus: { taskId, since: context.now, seenAt: context.now, how },
  };
}

/**
 * The person stops. The stretch ends at `at` when given (the moment they went
 * idle, say), never later than now, and the task waits to be picked up again.
 */
export function pauseFocus(snapshot: Snapshot, why: PauseWhy, context: ChangeContext, at?: string): Snapshot {
  const focus = snapshot.focus;
  if (!focus) return snapshot;
  const end = at === undefined || at > context.now ? context.now : at < focus.since ? focus.since : at;
  return { ...closeStretch(snapshot, end), paused: { taskId: focus.taskId, at: end, why } };
}

/** Back to the task the person paused, when it is still there to do. */
export function resumeFocus(snapshot: Snapshot, context: ChangeContext): Snapshot {
  const paused = snapshot.paused;
  if (!paused) return snapshot;
  const task = snapshot.tasks.find((candidate) => candidate.id === paused.taskId);
  if (!task || task.stage === 'done') return without(snapshot, 'paused');
  return focusTask(snapshot, paused.taskId, 'resume', context);
}

/** The person is still at it: should the app close without saying, the time up to now counts. */
export function seenFocus(snapshot: Snapshot, context: ChangeContext): Snapshot {
  return snapshot.focus ? { ...snapshot, focus: { ...snapshot.focus, seenAt: context.now } } : snapshot;
}

/** The task is finished: its stretch ends now, and it is no longer the one, nor the one to come back to. */
export function endFocusOn(snapshot: Snapshot, taskId: string, context: ChangeContext): Snapshot {
  const closed = snapshot.focus?.taskId === taskId ? closeStretch(snapshot, context.now) : snapshot;
  return closed.paused?.taskId === taskId ? without(closed, 'paused') : closed;
}

/**
 * When the app opens with a stretch still under way, the app closed without
 * saying (or the computer died): the stretch ends when it was last seen.
 */
export function recoverFocus(snapshot: Snapshot, context: ChangeContext): Snapshot {
  const focus = snapshot.focus;
  if (!focus) return snapshot;
  if (!snapshot.tasks.some((task) => task.id === focus.taskId)) return without(snapshot, 'focus');
  return pauseFocus(snapshot, 'quit', context, focus.seenAt);
}
