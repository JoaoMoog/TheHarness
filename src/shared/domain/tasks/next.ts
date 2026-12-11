import type { Snapshot } from '../snapshot';
import type { Task } from '../model';
import { byUrgency } from './order';
import { openPendingCount } from './pending';
import { calendarDaysBetween, isSameDay, parseLocalDate } from '../../kernel/time';
import { workTasks } from './card-tree';

/**
 * "Por onde começo?": uma tarefa para fazer agora, por quê, em palavras
 * simples, e o primeiro passo. A mesma regra responde na Visão geral, na
 * bandeja e no aviso do canto. Ela só sugere; quem decide é a pessoa. "Outra
 * sugestão" pula uma tarefa e pergunta de novo.
 */

export type Reason =
  /** Uma subida marcada para hoje, nesse horário. */
  | { kind: 'promotion'; at: string }
  /** O prazo passou; era nesse dia. */
  | { kind: 'overdue'; dueOn: string }
  /** Vence hoje (0), amanhã (1) ou em poucos dias. */
  | { kind: 'due'; days: number }
  | { kind: 'urgent' }
  /** Já está em andamento: retomar é mais fácil do que começar outra. */
  | { kind: 'started' }
  /** A branch dela está aberta no computador agora. */
  | { kind: 'branch' }
  | { kind: 'pending'; count: number }
  /** Perguntas da pré-validação, ainda para enviar a quem pediu. */
  | { kind: 'questions'; count: number; to?: string }
  /** Uma tarefa pequena, e pouco tempo antes da próxima coisa. */
  | { kind: 'fits'; minutes: number }
  /** Tantas tarefas em mãos quanto o limite da pessoa: terminar uma vem primeiro. */
  | { kind: 'finish-first' }
  /** Nada se destaca: é a próxima da fila. */
  | { kind: 'next-in-line' };

export type FirstStep =
  | { kind: 'stopped'; text: string }
  | { kind: 'questions'; count: number; to?: string }
  | { kind: 'where'; text: string; place?: string }
  | { kind: 'criterion'; text: string };

export interface Suggestion {
  taskId: string;
  /** Os dois motivos mais fortes, o mais forte primeiro. */
  reasons: Reason[];
  firstStep?: FirstStep;
  score: number;
}

export interface NextOptions {
  /** Tarefas puladas com "Outra sugestão". */
  skip?: readonly string[];
  /** Minutos livres a partir de agora, até a próxima reunião ou o fim do dia; desconhecido quando não vem. */
  freeMinutes?: number;
  /** Tarefas cuja branch está em checkout no computador agora. */
  checkedOut?: ReadonlySet<string>;
}

/** Perguntas da pré-validação que a pessoa ainda não resolveu. */
function questionsOf(task: Task): number {
  const run = task.prevalidation;
  if (!run || (run.status !== 'done' && run.status !== 'stale')) return 0;
  return run.findings.filter((finding) => finding.section === 'questions' && !finding.verdict).length;
}

/** O que fazer primeiro, a partir do que a tarefa já diz. */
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

/** Minutos de `now` até o fim do dia de trabalho; nada fora dele. */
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

/** Todas as tarefas que vale fazer agora, a melhor primeiro. */
export function suggestions(snapshot: Pick<Snapshot, 'tasks' | 'pending' | 'settings' | 'focus'>, now: Date, options: NextOptions = {}): Suggestion[] {
  const skip = new Set(options.skip ?? []);
  const free = options.freeMinutes;
  const doing = workTasks(snapshot.tasks).filter((task) => task.stage === 'doing').length;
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
      // Com perguntas para enviar antes, os próximos minutos são para perguntar, seja qual for o tamanho da tarefa.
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

/** A tarefa para fazer agora, ou nada quando não há nada para fazer. */
export function suggestNext(snapshot: Pick<Snapshot, 'tasks' | 'pending' | 'settings' | 'focus'>, now: Date, options: NextOptions = {}): Suggestion | null {
  return suggestions(snapshot, now, options)[0] ?? null;
}
