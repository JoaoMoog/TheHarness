import type { Task } from '../domain/model';
import { taskRef } from '../domain/tasks/naming';

/**
 * Os lugares do app e como cada um é escrito no endereço. Os nomes são palavras
 * simples, só com hífens, para sobreviverem a qualquer ambiente onde a interface rode.
 */

export type Route =
  /** A Sala de controle: tudo numa tela só (a tela inicial). */
  | { screen: 'control' }
  /** Hoje: a tarefa atual, o que precisa da pessoa, os pedidos e o quadro, numa tela só. */
  | { screen: 'overview' }
  /** `ref` é o número do card quando a tarefa tem um; se não, o id da própria tarefa. */
  | { screen: 'task'; ref: string }
  | { screen: 'promotions' }
  | { screen: 'environments' }
  | { screen: 'pipelines'; pipelineId?: string }
  | { screen: 'agents' }
  | { screen: 'brain' }
  | { screen: 'connections' }
  | { screen: 'settings' }
  | { screen: 'conversation' };

export type ScreenId = Route['screen'];

const NAMES = {
  control: 'sala',
  overview: 'hoje',
  promotions: 'subidas',
  environments: 'ambientes',
  pipelines: 'pipelines',
  agents: 'agentes',
  brain: 'cerebro',
  connections: 'conexoes',
  settings: 'ajustes',
  conversation: 'conversa',
} as const;

/** Endereços das telas que viraram a Hoje: um link antigo continua chegando lá. */
const OLD_HOME = new Set(['visao-geral', 'tarefas', 'caixa-de-entrada']);
const OLD_BOARD: Route = { screen: 'overview' };

const TASK_PREFIX = 'tarefa-';
const PIPELINE_PREFIX = 'pipeline-';

export const HOME: Route = { screen: 'control' };

export function hashFor(route: Route): string {
  if (route.screen === 'task') return `#${TASK_PREFIX}${route.ref}`;
  if (route.screen === 'pipelines' && route.pipelineId) return `#${PIPELINE_PREFIX}${route.pipelineId}`;
  return `#${NAMES[route.screen]}`;
}

export function parseHash(hash: string): Route {
  const name = hash.replace(/^#/, '');

  if (name.startsWith(TASK_PREFIX)) {
    const ref = name.slice(TASK_PREFIX.length);
    return /^[a-z0-9][a-z0-9-]*$/.test(ref) ? { screen: 'task', ref } : HOME;
  }
  if (name.startsWith(PIPELINE_PREFIX)) {
    const pipelineId = name.slice(PIPELINE_PREFIX.length);
    return pipelineId ? { screen: 'pipelines', pipelineId } : { screen: 'pipelines' };
  }

  if (OLD_HOME.has(name)) return OLD_BOARD;
  const match = (Object.keys(NAMES) as Array<keyof typeof NAMES>).find((screen) => NAMES[screen] === name);
  return match ? { screen: match } : HOME;
}

/** Onde fica a tela da própria tarefa. */
export function taskRoute(task: Pick<Task, 'id' | 'cardId'>): Route {
  return { screen: 'task', ref: taskRef(task) };
}

/** A entrada do menu a que uma rota pertence: uma tarefa fica dentro de "Hoje". */
export function sectionOf(route: Route): Exclude<ScreenId, 'task'> {
  return route.screen === 'task' ? 'overview' : route.screen;
}
