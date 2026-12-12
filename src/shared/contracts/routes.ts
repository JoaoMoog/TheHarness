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
  /** `part` 'advanced' é o "Avançado" dos Ajustes: as variáveis cruas, escondidas das perguntas. */
  | { screen: 'settings'; part?: 'advanced' }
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

/**
 * Os endereços dos cinco lugares do menu. Cada um abre a primeira tela dele;
 * os endereços de cada tela (#hoje, #subidas, #cerebro...) continuam valendo.
 */
const PLACE_NAMES: Readonly<Record<string, Route>> = {
  trabalho: { screen: 'overview' },
  entregas: { screen: 'promotions' },
  inteligencia: { screen: 'agents' },
};

const ADVANCED = 'ajustes-avancado';

const TASK_PREFIX = 'tarefa-';
const PIPELINE_PREFIX = 'pipeline-';

export const HOME: Route = { screen: 'control' };

export function hashFor(route: Route): string {
  if (route.screen === 'task') return `#${TASK_PREFIX}${route.ref}`;
  if (route.screen === 'pipelines' && route.pipelineId) return `#${PIPELINE_PREFIX}${route.pipelineId}`;
  if (route.screen === 'settings' && route.part === 'advanced') return `#${ADVANCED}`;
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
  if (name === ADVANCED) return { screen: 'settings', part: 'advanced' };
  const place = PLACE_NAMES[name];
  if (place) return place;
  const match = (Object.keys(NAMES) as Array<keyof typeof NAMES>).find((screen) => NAMES[screen] === name);
  return match ? { screen: match } : HOME;
}

/** Onde fica a tela da própria tarefa. */
export function taskRoute(task: Pick<Task, 'id' | 'cardId'>): Route {
  return { screen: 'task', ref: taskRef(task) };
}

/** A tela a que uma rota pertence: uma tarefa fica dentro de "Hoje". */
export function sectionOf(route: Route): Exclude<ScreenId, 'task'> {
  return route.screen === 'task' ? 'overview' : route.screen;
}

/**
 * Os cinco lugares do menu. Antes eram nove; agora as telas parecidas ficam
 * juntas, em abas dentro do lugar delas.
 * - Sala: o início.
 * - Trabalho: a Hoje, as tarefas e o check-in.
 * - Entregas: Subidas, Ambientes e Pipelines.
 * - Inteligência: Agentes e Cérebro.
 * - Ajustes: as perguntas, as Conexões e o Avançado.
 */
export type PlaceId = 'room' | 'work' | 'delivery' | 'intelligence' | 'settings';

export interface Place {
  id: PlaceId;
  /** As abas do lugar, na ordem; a primeira que estiver disponível é para onde o menu leva. */
  tabs: readonly Route[];
}

export const PLACES: readonly Place[] = [
  { id: 'room', tabs: [{ screen: 'control' }] },
  { id: 'work', tabs: [{ screen: 'overview' }] },
  { id: 'delivery', tabs: [{ screen: 'promotions' }, { screen: 'environments' }, { screen: 'pipelines' }] },
  { id: 'intelligence', tabs: [{ screen: 'agents' }, { screen: 'brain' }] },
  { id: 'settings', tabs: [{ screen: 'settings' }, { screen: 'connections' }, { screen: 'settings', part: 'advanced' }] },
];

const PLACE_OF: Readonly<Record<Exclude<ScreenId, 'task'>, PlaceId>> = {
  control: 'room',
  overview: 'work',
  conversation: 'work',
  promotions: 'delivery',
  environments: 'delivery',
  pipelines: 'delivery',
  agents: 'intelligence',
  brain: 'intelligence',
  settings: 'settings',
  connections: 'settings',
};

/** O lugar do menu a que uma rota pertence: uma tarefa e o check-in ficam em "Trabalho". */
export function placeOf(route: Route): PlaceId {
  return PLACE_OF[sectionOf(route)];
}

/** A aba de um lugar que está aberta: a mesma tela e, nos Ajustes, a mesma parte. */
export function isSameTab(tab: Route, route: Route): boolean {
  if (tab.screen !== sectionOf(route)) return false;
  if (tab.screen === 'settings' && route.screen === 'settings') return (tab.part ?? null) === (route.part ?? null);
  return true;
}
