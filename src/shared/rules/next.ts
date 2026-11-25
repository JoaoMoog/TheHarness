import type { Snapshot } from '../api';
import type { Task } from '../domain';
import { byUrgency } from './order';
import { openPendingCount } from './pending';
import { calendarDaysBetween, isSameDay, parseLocalDate } from './time';

/**
 * "Por onde começo?": one task to do now, why, in plain words, and the first
 * step. The same rule answers on the overview, in the tray and in the corner
 * notice. It only suggests; the person decides. "Outra sugestão" passes over
 * a task and asks again.
 */

export type Reason =
  /** A promotion booked for today, at that time. */
  | { kind: 'promotion'; at: string }
  /** The due date went by; it was that day. */
  | { kind: 'overdue'; dueOn: string }
  /** Due today (0), tomorrow (1) or in a few days. */
  | { kind: 'due'; days: number }
  | { kind: 'urgent' }
  /** Already under way: picking it up is easier than starting another. */
  | { kind: 'started' }
  /** Its branch is open on the computer right now. */
  | { kind: 'branch' }
  | { kind: 'pending'; count: number }
  /** Questions from the pre-validation, still to send to whoever asked. */
  | { kind: 'questions'; count: number; to?: string }
  /** A small task, and little time before the next thing. */
  | { kind: 'fits'; minutes: number }
  /** As many tasks in hand as the person's limit: finishing one comes first. */
  | { kind: 'finish-first' }
  /** Nothing stands out: it is the next one in line. */
  | { kind: 'next-in-line' };

export type FirstStep =
  | { kind: 'stopped'; text: string }
  | { kind: 'questions'; count: number; to?: string }
  | { kind: 'where'; text: string; place?: string }
  | { kind: 'criterion'; text: string };

export interface Suggestion {
  taskId: string;
  /** The two strongest reasons, the strongest first. */
  reasons: Reason[];
  firstStep?: FirstStep;
  score: number;
}

export interface NextOptions {
  /** Tasks passed over with "Outra sugestão". */
  skip?: readonly string[];
  /** Minutes free from now, until the next meeting or the end of the day; unknown when absent. */
  freeMinutes?: number;
  /** Tasks whose branch is checked out on the computer now. */
  checkedOut?: ReadonlySet<string>;
}

/** Questions of the pre-validation the person has not dealt with yet. */
function questionsOf(task: Task): number {
  const run = task.prevalidation;
  if (!run || (run.status !== 'done' && run.status !== 'stale')) return 0;
  return run.findings.filter((finding) => finding.section === 'questions' && !finding.verdict).length;
}

/** What to do first, from what the task already says. */
export function firstStepOf(task: Task): FirstStep | undefined {
  if (task.stoppedAt?.note) return { kind: 'stopped', text: task.stoppedAt.note };
  const questions = questionsOf(task);
  if (questions > 0) return { kind: 'questions', count: questions, ...(task.requestedBy ? { to: task.requestedBy } : {}) };
  const where = task.prevalidation?.findings.find((finding) => finding.section === 'where');
  if (where) {
    const place = [where.repository, where.path].filter(Boolean).join('/');
    return { kind: 'where', text: where.text, ...(place ? { place } : {}) };
  }
  const criterion = task.acceptance[0];
  return criterion ? { kind: 'criterion', text: criterion } : undefined;
}

/** Minutes from `now` until the end of the working day; nothing outside it. */
export function minutesLeftToday(workday: { start: string; end: string }, now: Date): number | undefined {
  const at = (clock: string): Date => {
    const [hour = 0, minute = 0] = clock.split(':').map(Number);
    return new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute);
  };
  const start = at(workday.start);
  const end = at(workday.end);
  if (now < start || now >= end) return undefined;
  return Math.round((end.getTime() - now.getTime()) / 60_000);
}

/** Every task worth doing now, best first. */
export function suggestions(snapshot: Pick<Snapshot, 'tasks' | 'pending' | 'settings' | 'focus'>, now: Date, options: NextOptions = {}): Suggestion[] {
  const skip = new Set(options.skip ?? []);
  const free = options.freeMinutes;
  const doing = snapshot.tasks.filter((task) => task.stage === 'doing').length;
  const atLimit = doing >= snapshot.settings.maxTasksInProgress;

  const scored = snapshot.tasks
    .filter((task) => (task.stage === 'todo' || task.stage === 'doing') && task.id !== snapshot.focus?.taskId && !skip.has(task.id))
    .map((task): Suggestion & { task: Task } => {
      const points: Array<{ reason: Reason; points: number }> = [];
      const add = (reason: Reason, value: number): void => {
        points.push({ reason, points: value });
      };

      for (const promotion of Object.values(task.promotions)) {
        if (promotion.status === 'scheduled' && promotion.scheduledFor && isSameDay(new Date(promotion.scheduledFor), now) && new Date(promotion.scheduledFor) > now) {
          add({ kind: 'promotion', at: promotion.scheduledFor }, 1000);
        }
      }
      if (task.dueOn) {
        const days = calendarDaysBetween(now, parseLocalDate(task.dueOn));
        if (days < 0) add({ kind: 'overdue', dueOn: task.dueOn }, 600 + Math.min(-days, 30) * 5);
        else if (days === 0) add({ kind: 'due', days }, 500);
        else if (days === 1) add({ kind: 'due', days }, 300);
        else if (days <= 3) add({ kind: 'due', days }, 150);
      }
      if (task.priority === 1) add({ kind: 'urgent' }, 200);
      if (task.priority === 3) add({ kind: 'next-in-line' }, -50);
      if (task.stage === 'doing') {
        add({ kind: 'started' }, task.stoppedAt ? 160 : 120);
        if (atLimit) add({ kind: 'finish-first' }, 100);
      } else if (atLimit) {
        add({ kind: 'finish-first' }, -400);
      }
      if (options.checkedOut?.has(task.id)) add({ kind: 'branch' }, 150);
      const pending = openPendingCount(snapshot, task.id);
      if (pending > 0) add({ kind: 'pending', count: pending }, 30 * Math.min(pending, 3));
      const questions = questionsOf(task);
      if (questions > 0) add({ kind: 'questions', count: questions, ...(task.requestedBy ? { to: task.requestedBy } : {}) }, free !== undefined && free < 30 ? 120 : 40);

      const size = task.prevalidation?.size;
      // With questions to send first, the next minutes are for asking, whatever the task's size.
      if (free !== undefined && questions === 0) {
        if (size === 'small' && free < 45) add({ kind: 'fits', minutes: free }, 80);
        if (size === 'large' && free < 60) add({ kind: 'fits', minutes: free }, -150);
        if (size === 'medium' && free < 30) add({ kind: 'fits', minutes: free }, -60);
      }

      const score = points.reduce((sum, entry) => sum + entry.points, 0);
      const reasons = points
        .filter((entry) => entry.points > 0)
        .sort((a, b) => b.points - a.points)
        .slice(0, 2)
        .map((entry) => entry.reason);
      const firstStep = firstStepOf(task);
      return { task, taskId: task.id, score, reasons: reasons.length > 0 ? reasons : [{ kind: 'next-in-line' }], ...(firstStep ? { firstStep } : {}) };
    });

  return scored
    .sort((a, b) => b.score - a.score || byUrgency(a.task, b.task))
    .map(({ task: _task, ...suggestion }) => suggestion);
}

/** The one task to do now, or nothing when there is nothing to do. */
export function suggestNext(snapshot: Pick<Snapshot, 'tasks' | 'pending' | 'settings' | 'focus'>, now: Date, options: NextOptions = {}): Suggestion | null {
  return suggestions(snapshot, now, options)[0] ?? null;
}
