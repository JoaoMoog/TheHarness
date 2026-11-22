import type { EnvironmentId, ReviewStatus, Task } from '../domain';
import { unsentChanges } from './route';

/**
 * What is verified before a change goes up to an environment. Every check
 * answers one plain question, so the screen can show a clear yes or no.
 */

export type Check =
  | { id: 'all-sent'; passed: boolean; unsent: number }
  | { id: 'review-current'; passed: boolean; review: ReviewStatus }
  | { id: 'no-mixed-changes'; passed: boolean; count: number; author?: string }
  | { id: 'client-approved'; passed: boolean };

export function promotionChecks(task: Task, environment: EnvironmentId): Check[] {
  const unsent = unsentChanges(task);
  const checks: Check[] = [
    { id: 'all-sent', passed: unsent === 0, unsent },
    { id: 'review-current', passed: task.review.status === 'approved', review: task.review.status },
    {
      id: 'no-mixed-changes',
      passed: task.mixedChanges === undefined,
      count: task.mixedChanges?.count ?? 0,
      author: task.mixedChanges?.author,
    },
  ];
  // Production only receives what the client has already approved in homologation.
  if (environment === 'prod') {
    checks.push({
      id: 'client-approved',
      passed: task.promotions.hml.status === 'live' && task.clientValidation === 'approved',
    });
  }
  return checks;
}

export function allChecksPassed(checks: readonly Check[]): boolean {
  return checks.every((check) => check.passed);
}
