import type { EnvironmentId, ReviewStatus, Task } from '../model';
import { unsentChanges } from './route';
import type { DoneReport } from '../quality/done';

/**
 * O que é conferido antes de uma mudança subir para um ambiente. Cada
 * verificação responde a uma pergunta simples, para a tela poder mostrar um sim
 * ou um não claro.
 */

export type Check =
  | { id: 'all-sent'; passed: boolean; unsent: number }
  | { id: 'review-current'; passed: boolean; review: ReviewStatus }
  | { id: 'no-mixed-changes'; passed: boolean; count: number; author?: string }
  | { id: 'client-approved'; passed: boolean }
  /** A lista do que é "pronto" para o tipo do card (`domain/quality/done`), antes da homologação. Avisa sem segurar quando `warnOnly`. */
  | { id: 'done-list'; passed: boolean; missing: string[]; warnOnly?: boolean };

/** Para a homologação: a lista de pronto conferida e se ela segura (`bloquear`) ou só avisa. */
export interface DoneGate {
  report: DoneReport;
  mode: 'bloquear' | 'avisar';
}

export function promotionChecks(task: Task, environment: EnvironmentId, done?: DoneGate): Check[] {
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
  // A homologação só recebe o que está "pronto" pela lista do tipo do card; em "avisar", mostra sem segurar.
  if (environment === 'hml' && done) {
    const missing = done.report.missing.map((item) => item.label);
    checks.push({ id: 'done-list', passed: missing.length === 0 || done.mode === 'avisar', missing, ...(done.mode === 'avisar' ? { warnOnly: true } : {}) });
  }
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
