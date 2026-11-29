import type { EnvironmentId, ReviewStatus, Task } from '../domain';
import { unsentChanges } from './route';

/**
 * O que é conferido antes de uma mudança subir para um ambiente. Cada
 * verificação responde a uma pergunta simples, para a tela poder mostrar um sim
 * ou um não claro.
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
  // A produção só recebe o que o cliente já aprovou em homologação.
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
