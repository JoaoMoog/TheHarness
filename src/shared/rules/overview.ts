import type { Snapshot } from '../api';
import { ENVIRONMENT_ORDER } from '../domain';
import type { EnvironmentId, PipelineRun, Task } from '../domain';
import { byUrgency } from './order';
import { calendarDaysBetween, isSameDay, parseLocalDate } from './time';

/**
 * The first screen answers three questions: how much is in flight, what needs
 * the person now, and what is coming. This file decides the answers.
 */

export const STALLED_AFTER_DAYS = 3;
export const CLIENT_WAITING_AFTER_DAYS = 2;
export const DUE_SOON_DAYS = 1;
const RESUME_LIMIT = 3;
const TO_START_LIMIT = 3;
const RECENT_RUNS_LIMIT = 4;

export type AttentionItem =
  | { kind: 'pipeline-failed'; severity: 'danger'; pipelineId: string; runId: string }
  | { kind: 'overdue'; severity: 'danger'; taskId: string; days: number }
  | { kind: 'client-rejected'; severity: 'danger'; taskId: string }
  | { kind: 'mixed-changes'; severity: 'danger'; taskId: string; count: number }
  | { kind: 'due-soon'; severity: 'warning'; taskId: string; days: number }
  | { kind: 'stalled'; severity: 'warning'; taskId: string; days: number }
  | { kind: 'client-waiting'; severity: 'warning'; taskId: string; days: number }
  | { kind: 'review-outdated'; severity: 'warning'; taskId: string };

export interface UpcomingPromotion {
  taskId: string;
  environment: EnvironmentId;
  at: string;
}

export interface ResumeItem {
  taskId: string;
  note: string;
  at: string;
}

export interface Overview {
  counts: { doing: number; homologation: number; promotionsToday: number; newRequests: number };
  attention: AttentionItem[];
  upcoming: UpcomingPromotion[];
  resume: ResumeItem[];
  /** Tasks not started yet, most urgent first. */
  toStart: string[];
  recentRuns: PipelineRun[];
}

function taskAttention(task: Task, now: Date): AttentionItem[] {
  if (task.stage === 'done') return [];
  const items: AttentionItem[] = [];
  const taskId = task.id;

  if (task.dueOn) {
    const days = calendarDaysBetween(now, parseLocalDate(task.dueOn));
    if (days < 0) items.push({ kind: 'overdue', severity: 'danger', taskId, days: -days });
    else if (days <= DUE_SOON_DAYS) items.push({ kind: 'due-soon', severity: 'warning', taskId, days });
  }
  if (task.mixedChanges) {
    items.push({ kind: 'mixed-changes', severity: 'danger', taskId, count: task.mixedChanges.count });
  }
  if (task.clientValidation === 'rejected') items.push({ kind: 'client-rejected', severity: 'danger', taskId });
  if (task.clientValidation === 'waiting' && task.clientValidationSince) {
    const days = calendarDaysBetween(new Date(task.clientValidationSince), now);
    if (days >= CLIENT_WAITING_AFTER_DAYS) items.push({ kind: 'client-waiting', severity: 'warning', taskId, days });
  }
  if (task.stage === 'doing') {
    const days = calendarDaysBetween(new Date(task.lastActivityAt), now);
    if (days >= STALLED_AFTER_DAYS) items.push({ kind: 'stalled', severity: 'warning', taskId, days });
  }
  if (task.review.status === 'outdated') items.push({ kind: 'review-outdated', severity: 'warning', taskId });
  return items;
}

/** Only the latest run of each pipeline counts: an old failure that was fixed is not news. */
function failedPipelines(runs: readonly PipelineRun[]): AttentionItem[] {
  const latest = new Map<string, PipelineRun>();
  for (const run of runs) {
    const known = latest.get(run.pipelineId);
    if (!known || run.startedAt > known.startedAt) latest.set(run.pipelineId, run);
  }
  return [...latest.values()]
    .filter((run) => run.status === 'failed')
    .map((run) => ({ kind: 'pipeline-failed', severity: 'danger', pipelineId: run.pipelineId, runId: run.id }));
}

function attentionWeight(item: AttentionItem): number {
  const days = 'days' in item ? item.days : 0;
  return (item.severity === 'danger' ? 1000 : 0) + days;
}

export function buildOverview(snapshot: Snapshot, now: Date, systemId: string | null): Overview {
  const inSystem = (id: string | undefined): boolean => systemId === null || id === systemId;
  const tasks = snapshot.tasks.filter((task) => inSystem(task.systemId));
  const pipelineIds = new Set(snapshot.pipelines.filter((p) => inSystem(p.systemId)).map((p) => p.id));
  const runs = snapshot.runs.filter((run) => pipelineIds.has(run.pipelineId));
  // A request nobody has filed under a system yet belongs to every view.
  const inbox = snapshot.inbox.filter((item) => item.systemId === undefined || inSystem(item.systemId));

  const upcoming = tasks
    .flatMap((task) =>
      ENVIRONMENT_ORDER.flatMap((environment): UpcomingPromotion[] => {
        const promotion = task.promotions[environment];
        return promotion.status === 'scheduled' && promotion.scheduledFor
          ? [{ taskId: task.id, environment, at: promotion.scheduledFor }]
          : [];
      }),
    )
    .sort((a, b) => a.at.localeCompare(b.at));

  const attention = [...failedPipelines(runs), ...tasks.flatMap((task) => taskAttention(task, now))].sort(
    (a, b) => attentionWeight(b) - attentionWeight(a),
  );

  const resume = tasks
    .filter((task) => task.stage !== 'done' && task.stage !== 'todo')
    .flatMap((task): ResumeItem[] =>
      task.stoppedAt ? [{ taskId: task.id, note: task.stoppedAt.note, at: task.stoppedAt.at }] : [],
    )
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, RESUME_LIMIT);

  return {
    counts: {
      doing: tasks.filter((task) => task.stage === 'doing').length,
      homologation: tasks.filter((task) => task.stage === 'homologation').length,
      promotionsToday: upcoming.filter((item) => isSameDay(new Date(item.at), now)).length,
      newRequests: inbox.length,
    },
    attention,
    upcoming,
    resume,
    toStart: tasks
      .filter((task) => task.stage === 'todo')
      .sort(byUrgency)
      .slice(0, TO_START_LIMIT)
      .map((task) => task.id),
    recentRuns: [...runs].sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, RECENT_RUNS_LIMIT),
  };
}
