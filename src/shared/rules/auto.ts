import type { Snapshot } from '../api';
import type { InboxItem, PrevalidationWait, Task } from '../domain';
import { t } from '../textos';
import { automaticUsedToday } from './usage';
import { variableValue } from './variables';

/**
 * The rules of Automático, the part of the app that turns what arrives into
 * tasks with no click: when it may spend, what stops a task's code from being
 * read, and when what it did can still be undone. Plain rules, tested alone.
 */

/** What Automático may spend in a day when nobody said otherwise (COPILOT_LIMITE_DIA). */
export const DEFAULT_DAILY_CREDITS = 100;
/** The most one pre-validation may spend when nobody said otherwise (COPILOT_LIMITE_CREDITOS). */
export const DEFAULT_RUN_CREDITS = 50;
/** What reading one request may spend at most: the engine's lowest ceiling. */
export const ORGANIZE_CREDITS = 30;

const numberOf = (snapshot: Pick<Snapshot, 'variables'>, name: string, fallback: number): number => {
  const value = Number(variableValue(snapshot.variables, name));
  return Number.isFinite(value) && value > 0 ? value : fallback;
};

/** Today's budget: the limit, what was spent, and what is left. */
export function automaticBudget(snapshot: Pick<Snapshot, 'variables' | 'aiUsage'>, now: Date): { limit: number; used: number; left: number } {
  const limit = numberOf(snapshot, 'COPILOT_LIMITE_DIA', DEFAULT_DAILY_CREDITS);
  const used = automaticUsedToday(snapshot.aiUsage, now);
  return { limit, used, left: Math.max(0, limit - used) };
}

/** The most one pre-validation may spend: what is held back from the day's budget before it starts. */
export const runCeiling = (snapshot: Pick<Snapshot, 'variables'>): number => numberOf(snapshot, 'COPILOT_LIMITE_CREDITOS', DEFAULT_RUN_CREDITS);

/** Whether Automático can afford this step now: the whole ceiling must fit in what is left today. */
export const canAfford = (snapshot: Pick<Snapshot, 'variables' | 'aiUsage'>, ceiling: number, now: Date): boolean =>
  automaticBudget(snapshot, now).left >= ceiling;

/**
 * What stops a task's code from being read, in the order the person would
 * fix it: which system it is, whether the AI may read that system, whether
 * its code is on this computer. `undefined` when nothing does.
 */
export function prevalidationBlocker(snapshot: Pick<Snapshot, 'systems' | 'repositories'>, systemId: string | undefined): PrevalidationWait | undefined {
  const system = snapshot.systems.find((candidate) => candidate.id === systemId);
  if (!system) return 'system';
  if (!system.aiAllowed) return 'not-allowed';
  const cloned = snapshot.repositories.some((repository) => system.repositoryIds.includes(repository.id) && repository.localPath);
  return cloned ? undefined : 'no-code';
}

/** The repositories of a system whose code is on this computer: what a pre-validation would read. */
export function readableRepositories(snapshot: Pick<Snapshot, 'systems' | 'repositories'>, systemId: string | undefined): string[] {
  const system = snapshot.systems.find((candidate) => candidate.id === systemId);
  if (!system) return [];
  return snapshot.repositories.filter((repository) => system.repositoryIds.includes(repository.id) && repository.localPath).map((repository) => repository.name);
}

/**
 * The Copilot connection has a problem the person is fixing (or is being
 * connected again): Automático waits instead of writing tasks with the simple
 * rules, so they are written by the AI once it is back.
 */
export function aiPaused(snapshot: Pick<Snapshot, 'connections'>): boolean {
  const copilot = snapshot.connections.find((connection) => connection.id === 'copilot');
  return copilot?.status === 'attention' || copilot?.status === 'connecting';
}

/** Why the code cannot be read, said in plain words; `null` when it can. */
export function blockerText(wait: PrevalidationWait | undefined): string | null {
  return wait ? t.auto.waiting[wait] : null;
}

/**
 * Whether a task the app made from a request can still go back to the inbox,
 * as if nothing happened: nobody started it, it has no card, nothing was
 * filed under it, and nobody judged what the AI found.
 */
export function canUndo(snapshot: Pick<Snapshot, 'pending'>, task: Task): boolean {
  if (!task.origin) return false;
  if (task.stage !== 'todo' || task.card || task.cardId !== undefined) return false;
  if (snapshot.pending.some((item) => item.taskId === task.id)) return false;
  return !task.prevalidation?.findings.some((finding) => finding.verdict);
}

/** A request that waits for the person, not for the app: nothing is being done with it. */
export const waitsForPerson = (item: InboxItem): boolean => item.auto?.step !== 'queued' && item.auto?.step !== 'organizing';
