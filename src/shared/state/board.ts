import type { CardNote, CardSync, Task } from '../domain';
import { toLocalDateString } from '../rules/time';

/**
 * What the app has to write on the person's card, as plain changes to the
 * task. Writing it is `engine/board`'s job; here it is only written down, so a
 * change cut short is finished later and never made twice.
 */

/** How many days of "onde parei" comments are kept until they reach the card. */
export const NOTES_KEPT_DAYS = 3;

/** The task with its card sync changed; an empty sync goes away. */
export function withBoard(task: Task, change: (board: CardSync) => CardSync): Task {
  const next = change(task.board ?? {});
  const { board: _was, ...without } = task;
  return Object.keys(next).length === 0 ? without : { ...task, board: next };
}

/** "Onde parei" joins today's comment on the card. The same words twice in a row are one line. */
export function noteForCard(task: Task, note: string, now: string): Task {
  const day = toLocalDateString(new Date(now));
  return withBoard(task, (board) => {
    const notes = board.notes ?? [];
    const today = notes.find((entry) => entry.day === day);
    if (today?.lines.at(-1)?.note === note) return board;
    const changed: CardNote = today ? { ...today, lines: [...today.lines, { at: now, note }] } : { day, lines: [{ at: now, note }], sent: 0 };
    const others = notes.filter((entry) => entry.day !== day);
    return { ...board, notes: [...others, changed].sort((a, b) => a.day.localeCompare(b.day)).slice(-NOTES_KEPT_DAYS) };
  });
}

/** Minutes worked on a card task, waiting to go to its hours. */
export function hoursToCard(task: Task, minutes: number): Task {
  if (minutes <= 0) return task;
  return withBoard(task, (board) => ({
    ...board,
    hours: { pending: (board.hours?.pending ?? 0) + minutes, logged: board.hours?.logged ?? 0, ...(board.hours?.sending ? { sending: board.hours.sending } : {}) },
  }));
}
