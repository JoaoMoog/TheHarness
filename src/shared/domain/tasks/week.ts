import type { Snapshot } from '../snapshot';
import type { Task } from '../model';
import { blockerOf } from '../checkin/daily';
import { daysBetween, minutesByTask } from './work-log';
import { toLocalDateString } from '../../kernel/time';

/**
 * "Minha semana em números": só para a pessoa, nunca para o gestor. Tudo vem
 * do que o app já guarda neste computador:
 *
 * - o tempo por tipo de card, pelo tempo em cada tarefa (`work-log`);
 * - onde travou: o que espera outra pessoa agora, e as tarefas que tomaram
 *   tempo sem andar;
 * - o que a IA custou (medido em cada resposta) e quantos trabalhos ela fez;
 * - as Subidas para produção da semana e quantas foram sem problema.
 */

type Week = Pick<Snapshot, 'tasks' | 'focus' | 'workLog' | 'settings' | 'releases'>;

export interface WeekKind {
  /** O tipo do card ("Bug", "User Story"…), ou vazio para as tarefas sem card. */
  type: string;
  minutes: number;
  tasks: number;
}

export interface WeekStuck {
  task: Task;
  /** O que trava agora, numa frase. Sem ela: tomou tempo e não andou. */
  why?: string;
  minutes: number;
}

export interface WeekNumbers {
  /** Segunda e domingo da semana, "AAAA-MM-DD". */
  from: string;
  to: string;
  minutes: number;
  byKind: WeekKind[];
  /** As tarefas concluídas na semana (as passadas a um colega não contam). */
  concluded: Task[];
  stuck: WeekStuck[];
  ai: { credits: number; jobs: number; tasks: number };
  releases: { total: number; clean: number; withProblem: number; failed: number };
}

/** A segunda-feira da semana de `now`, `offset` semanas para trás (negativo) ou para a frente. */
export function weekStart(now: Date, offset = 0): Date {
  const back = (now.getDay() + 6) % 7;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - back + offset * 7);
}

const inRange = (iso: string | undefined, from: number, to: number): boolean => {
  const at = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(at) && at >= from && at < to;
};

/** Os números da semana de `now`, ou de uma semana antes (`offset` -1). */
export function weekNumbers(snapshot: Week, now: Date, offset = 0): WeekNumbers {
  const monday = weekStart(now, offset);
  const nextMonday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 7);
  const from = toLocalDateString(monday);
  const to = toLocalDateString(new Date(nextMonday.getTime() - 1));
  const days = daysBetween(from, to);
  const start = monday.getTime();
  const end = nextMonday.getTime();
  const minutes = minutesByTask(snapshot, days, now);

  const kinds = new Map<string, WeekKind>();
  let total = 0;
  for (const [taskId, spent] of minutes) {
    const task = snapshot.tasks.find((each) => each.id === taskId);
    if (!task || spent < 1) continue;
    const type = task.card?.type ?? task.cardType ?? '';
    const kind = kinds.get(type) ?? { type, minutes: 0, tasks: 0 };
    kind.minutes += spent;
    kind.tasks += 1;
    kinds.set(type, kind);
    total += spent;
  }

  const concluded = snapshot.tasks.filter((task) => task.stage === 'done' && !task.handoff && inRange(task.lastActivityAt, start, end));

  // Travado agora, e as que tomaram muito tempo sem andar (nada no histórico na semana além do tempo).
  const stuck: WeekStuck[] = [];
  for (const task of snapshot.tasks) {
    const spent = minutes.get(task.id) ?? 0;
    const why = offset === 0 ? blockerOf(task, snapshot, now) : undefined;
    const moved = task.history.some((entry) => inRange(entry.at, start, end)) || task.stage === 'done';
    if (why || (spent >= 4 * 60 && !moved)) stuck.push({ task, ...(why ? { why } : {}), minutes: spent });
  }
  stuck.sort((a, b) => Number(Boolean(b.why)) - Number(Boolean(a.why)) || b.minutes - a.minutes);

  let credits = 0;
  let jobs = 0;
  let aiTasks = 0;
  for (const task of snapshot.tasks) {
    let used = 0;
    for (const day of days) {
      const line = task.aiSpend?.byDay?.[day];
      if (!line) continue;
      used += line.credits;
      jobs += line.runs;
    }
    if (used > 0) aiTasks += 1;
    credits += used;
  }

  const releases = snapshot.releases.filter((release) => release.status === 'live' || release.status === 'failed' || release.status === 'pipeline-failed')
    .filter((release) => inRange(release.health?.startedAt ?? release.updatedAt ?? release.createdAt, start, end));
  const failed = releases.filter((release) => release.status !== 'live').length;
  const withProblem = releases.filter((release) => release.status === 'live' && (release.health?.worst === 'bad' || release.rollback !== undefined)).length;

  return {
    from,
    to,
    minutes: total,
    byKind: [...kinds.values()].sort((a, b) => b.minutes - a.minutes),
    concluded,
    stuck: stuck.slice(0, 5),
    ai: { credits, jobs: Math.round(jobs), tasks: aiTasks },
    releases: { total: releases.length, clean: releases.length - failed - withProblem, withProblem, failed },
  };
}

/** Sexta (ou o último dia de trabalho da semana) à tarde: a hora de mostrar a semana sem a pessoa pedir. */
export function weekReady(now: Date, workday: Snapshot['settings']['workday']): boolean {
  const [hour = 18] = workday.end.split(':').map(Number);
  return now.getDay() === 5 && now.getHours() >= Math.max(hour - 4, 12);
}
