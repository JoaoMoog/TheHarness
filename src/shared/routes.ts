import type { Task } from './domain';
import { taskRef } from './rules/naming';

/**
 * The app's places and how each one is written in the address. Names are plain
 * words with hyphens only, so they survive every host the interface runs in.
 */

export type Route =
  | { screen: 'overview' }
  | { screen: 'tasks' }
  /** `ref` is the card number when the task has one, else the task's own id. */
  | { screen: 'task'; ref: string }
  | { screen: 'inbox' }
  | { screen: 'promotions' }
  | { screen: 'pipelines'; pipelineId?: string }
  | { screen: 'agents' }
  | { screen: 'brain' }
  | { screen: 'connections' }
  | { screen: 'settings' }
  | { screen: 'conversation' };

export type ScreenId = Route['screen'];

const NAMES = {
  overview: 'visao-geral',
  tasks: 'tarefas',
  inbox: 'caixa-de-entrada',
  promotions: 'subidas',
  pipelines: 'pipelines',
  agents: 'agentes',
  brain: 'cerebro',
  connections: 'conexoes',
  settings: 'ajustes',
  conversation: 'conversa',
} as const;

const TASK_PREFIX = 'tarefa-';
const PIPELINE_PREFIX = 'pipeline-';

export const HOME: Route = { screen: 'overview' };

export function hashFor(route: Route): string {
  if (route.screen === 'task') return `#${TASK_PREFIX}${route.ref}`;
  if (route.screen === 'pipelines' && route.pipelineId) return `#${PIPELINE_PREFIX}${route.pipelineId}`;
  return `#${NAMES[route.screen]}`;
}

export function parseHash(hash: string): Route {
  const name = hash.replace(/^#/, '');

  if (name.startsWith(TASK_PREFIX)) {
    const ref = name.slice(TASK_PREFIX.length);
    return /^[a-z0-9][a-z0-9-]*$/.test(ref) ? { screen: 'task', ref } : { screen: 'tasks' };
  }
  if (name.startsWith(PIPELINE_PREFIX)) {
    const pipelineId = name.slice(PIPELINE_PREFIX.length);
    return pipelineId ? { screen: 'pipelines', pipelineId } : { screen: 'pipelines' };
  }

  const match = (Object.keys(NAMES) as Array<keyof typeof NAMES>).find((screen) => NAMES[screen] === name);
  return match ? { screen: match } : HOME;
}

/** Where a task's own screen is. */
export function taskRoute(task: Pick<Task, 'id' | 'cardId'>): Route {
  return { screen: 'task', ref: taskRef(task) };
}

/** The menu entry a route belongs to: a task lives under "tasks". */
export function sectionOf(route: Route): Exclude<ScreenId, 'task'> {
  return route.screen === 'task' ? 'tasks' : route.screen;
}
