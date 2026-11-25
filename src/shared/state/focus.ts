import type { Snapshot } from '../api';
import type { FocusHow, Task } from '../domain';
import { t } from '../textos';
import { withBoard } from './board';
import type { ChangeContext } from './transitions';

/**
 * The task the person is on right now, as plain changes to the picture.
 * Nothing is timed: it only says what the person is doing, so the app (and the
 * task's card) can keep up without a click.
 */

/** The picture without the task the person is on. The key stays, with nothing in it: a picture merged over the last one (as the sample does) loses it too. */
function withoutFocus(snapshot: Snapshot): Snapshot {
  return snapshot.focus === undefined ? snapshot : { ...snapshot, focus: undefined };
}

/**
 * "Fazer agora", or the branch the person checked out: the task they are on
 * from now. A task still to do is started; its card, when it is still at the
 * start of its board, is set to move to "in progress".
 */
export function focusTask(snapshot: Snapshot, taskId: string, how: FocusHow, context: ChangeContext): Snapshot {
  const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
  if (!task) throw new Error(`Unknown task "${taskId}".`);
  if (task.stage === 'done' || snapshot.focus?.taskId === taskId) return snapshot;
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
    ...snapshot,
    tasks: snapshot.tasks.map((candidate) => (candidate.id === taskId ? started(candidate) : candidate)),
    focus: { taskId, since: context.now, how },
  };
}

/** The task is finished: it is no longer the one the person is on. */
export function endFocusOn(snapshot: Snapshot, taskId: string, _context?: ChangeContext): Snapshot {
  return snapshot.focus?.taskId === taskId ? withoutFocus(snapshot) : snapshot;
}

/** When the app opens, the task the person was on is still the one, unless it is gone or finished. */
export function recoverFocus(snapshot: Snapshot, _context?: ChangeContext): Snapshot {
  const focus = snapshot.focus;
  if (!focus) return snapshot;
  const task = snapshot.tasks.find((candidate) => candidate.id === focus.taskId);
  return task && task.stage !== 'done' ? snapshot : withoutFocus(snapshot);
}
