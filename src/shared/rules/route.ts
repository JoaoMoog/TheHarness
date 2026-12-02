import { ENVIRONMENT_ORDER } from '../domain';
import type { EnvironmentId, Task } from '../domain';

/**
 * O caminho até a produção: as paradas fixas por onde toda tarefa passa, e onde
 * esta tarefa está nele. As telas o desenham; nunca o decidem.
 */

export type RouteStepId = 'code' | 'review' | EnvironmentId;
export type RouteStepState = 'done' | 'current' | 'pending' | 'problem';

export type RouteDetail =
  | { kind: 'nothing-yet' }
  | { kind: 'unsent-changes'; count: number }
  | { kind: 'review-outdated' }
  | { kind: 'review-changes-requested' }
  | { kind: 'scheduled'; at: string }
  | { kind: 'ai-reviewing' }
  | { kind: 'ai-review-blocked' }
  | { kind: 'pr-open' }
  | { kind: 'waiting-pipeline' }
  | { kind: 'pipeline-running' }
  | { kind: 'pipeline-failed' }
  | { kind: 'test-script-not-sent' }
  | { kind: 'client-testing' }
  | { kind: 'client-approved' }
  | { kind: 'client-rejected' };

export interface RouteStep {
  id: RouteStepId;
  state: RouteStepState;
  detail?: RouteDetail;
}

export function unsentChanges(task: Task): number {
  return task.repositories.reduce((total, repository) => total + repository.unsentChanges, 0);
}

export function changedFiles(task: Task): number {
  return task.repositories.reduce((total, repository) => total + repository.changedFiles, 0);
}

function codeStep(task: Task): RouteStep {
  if (task.stage === 'todo') return { id: 'code', state: 'pending' };
  const count = unsentChanges(task);
  if (count > 0) return { id: 'code', state: 'current', detail: { kind: 'unsent-changes', count } };
  // Começada, mas nada escrito ainda: o código não está "pronto", está sendo escrito.
  if (changedFiles(task) === 0) return { id: 'code', state: 'current', detail: { kind: 'nothing-yet' } };
  return { id: 'code', state: 'done' };
}

function reviewStep(task: Task): RouteStep {
  switch (task.review.status) {
    case 'approved':
      return { id: 'review', state: 'done' };
    case 'outdated':
      return { id: 'review', state: 'problem', detail: { kind: 'review-outdated' } };
    case 'changes-requested':
      return { id: 'review', state: 'problem', detail: { kind: 'review-changes-requested' } };
    case 'none':
      return { id: 'review', state: 'pending' };
  }
}

function environmentStep(task: Task, environment: EnvironmentId): RouteStep {
  const promotion = task.promotions[environment];
  switch (promotion.status) {
    case 'not-started':
      return { id: environment, state: 'pending' };
    case 'scheduled':
      return promotion.scheduledFor
        ? { id: environment, state: 'pending', detail: { kind: 'scheduled', at: promotion.scheduledFor } }
        : { id: environment, state: 'pending' };
    case 'reviewing':
      return { id: environment, state: 'current', detail: { kind: 'ai-reviewing' } };
    case 'review-blocked':
      return { id: environment, state: 'problem', detail: { kind: 'ai-review-blocked' } };
    case 'pr-open':
      return { id: environment, state: 'current', detail: { kind: 'pr-open' } };
    case 'waiting-pipeline':
      return { id: environment, state: 'current', detail: { kind: 'waiting-pipeline' } };
    case 'pipeline-running':
      return { id: environment, state: 'current', detail: { kind: 'pipeline-running' } };
    case 'pipeline-failed':
      return { id: environment, state: 'problem', detail: { kind: 'pipeline-failed' } };
    case 'live':
      // A homologação só termina quando o cliente diz que terminou.
      if (environment !== 'hml') return { id: environment, state: 'done' };
      switch (task.clientValidation) {
        case 'approved':
          return { id: environment, state: 'done', detail: { kind: 'client-approved' } };
        case 'rejected':
          return { id: environment, state: 'problem', detail: { kind: 'client-rejected' } };
        case 'waiting':
          return { id: environment, state: 'current', detail: { kind: 'client-testing' } };
        case 'not-sent':
          return { id: environment, state: 'current', detail: { kind: 'test-script-not-sent' } };
      }
  }
}

export function buildRoute(task: Task): RouteStep[] {
  return [
    codeStep(task),
    reviewStep(task),
    ...ENVIRONMENT_ORDER.map((environment) => environmentStep(task, environment)),
  ];
}

/** A parada que melhor diz onde a tarefa está: a primeira que não terminou. */
export function currentStop(route: readonly RouteStep[]): RouteStep | undefined {
  return route.find((step) => step.state !== 'done');
}

/** O ambiente mais adiante onde a mudança já está rodando. */
export function furthestLiveEnvironment(task: Task): EnvironmentId | undefined {
  return [...ENVIRONMENT_ORDER].reverse().find((environment) => task.promotions[environment].status === 'live');
}

/**
 * A única coisa que vale fazer a seguir numa tarefa. Ela comanda o botão
 * principal da tela da tarefa, para a pessoa nunca ter que descobrir o próximo
 * passo.
 */
export type NextAction =
  | { kind: 'start' }
  | { kind: 'code' }
  | { kind: 'send-changes'; count: number }
  | { kind: 'request-review' }
  | { kind: 'promote'; environment: EnvironmentId }
  | { kind: 'run-pipeline'; environment: EnvironmentId }
  | { kind: 'write-test-script' }
  | { kind: 'wait-client' }
  | { kind: 'wait'; environment: EnvironmentId }
  /** Produção sobe pela Subida (release), com o de acordo do cliente. */
  | { kind: 'release' }
  | { kind: 'none' };

/**
 * O que o app sabe fazer nesta versão. Sem o revisor, a revisão é a do pull
 * request no Azure; sem o redator, o roteiro de teste é da pessoa; com a
 * Subida, produção é com ela.
 */
export interface RouteOptions {
  review?: boolean;
  writer?: boolean;
  releaseForProd?: boolean;
}

/** As opções do caminho a partir do que está ligado: o exemplo mostra o desenho inteiro, o app o que ele faz. */
export function routeOptionsOf(features: { review: boolean; writer: boolean; release: boolean }): RouteOptions {
  return { review: features.review, writer: features.writer, releaseForProd: features.release };
}

export function nextAction(task: Task, options: RouteOptions = {}): NextAction {
  const { review = true, writer = true, releaseForProd = false } = options;
  if (task.stage === 'done') return { kind: 'none' };
  if (task.stage === 'todo') return { kind: 'start' };

  const count = unsentChanges(task);
  if (count > 0) return { kind: 'send-changes', count };
  if (changedFiles(task) === 0) return { kind: 'code' };
  if (review && task.review.status !== 'approved') return { kind: 'request-review' };

  for (const environment of ENVIRONMENT_ORDER) {
    const { status } = task.promotions[environment];
    if (status === 'live') {
      // Com a Subida, o de acordo (do cliente ou do dev) é pedido nela.
      if (environment === 'hml' && releaseForProd) continue;
      if (environment === 'hml' && task.clientValidation === 'not-sent' && writer) return { kind: 'write-test-script' };
      if (environment === 'hml' && task.clientValidation !== 'approved') return { kind: 'wait-client' };
      continue;
    }
    if (environment === 'prod' && releaseForProd) return { kind: 'release' };
    if (status === 'not-started' || status === 'scheduled') return { kind: 'promote', environment };
    if (status === 'waiting-pipeline' || status === 'pipeline-failed') return { kind: 'run-pipeline', environment };
    return { kind: 'wait', environment };
  }
  return { kind: 'none' };
}
