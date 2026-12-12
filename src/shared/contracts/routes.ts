import type { Task } from '../domain/model';
import { taskRef } from '../domain/tasks/naming';

/**
 * Os lugares do app e como cada um é escrito no endereço. Os nomes são palavras
 * simples, só com hífens, para sobreviverem a qualquer ambiente onde a interface rode.
 */

export type Route =
  /** A Sala de controle: tudo numa tela só (a tela inicial). */
  | { screen: 'control' }
  /** `ref` é o número do card quando a tarefa tem um; se não, o id da própria tarefa. */
  | { screen: 'task'; ref: string }
  | { screen: 'promotions' }
  | { screen: 'environments' }
  | { screen: 'pipelines'; pipelineId?: string }
  | { screen: 'agents' }
  | { screen: 'brain' }
  /** O painel de custos: quanto a IA (e a AWS, quando lida) está custando. */
  | { screen: 'costs' }
  /** Aprender: onde o trabalho espera, os bugs que voltaram e as regras que a revisão aprendeu. */
  | { screen: 'learning' }
  /** O plano de quem faz o quê na semana (Entregas). */
  | { screen: 'plan' }
  /** O primeiro dia de quem chega no time (Inteligência). */
  | { screen: 'firstDay' }
  | { screen: 'connections' }
  /** `part` 'advanced' é o "Avançado" dos Ajustes: as variáveis cruas, escondidas das perguntas. */
  | { screen: 'settings'; part?: 'advanced' }
  | { screen: 'conversation' }
  /** A sala de guerra de um erro em produção. Fica na Sala, como a tarefa fica no Trabalho. */
  | { screen: 'incident'; id: string };

export type ScreenId = Route['screen'];

const NAMES = {
  control: 'sala',
  promotions: 'subidas',
  environments: 'ambientes',
  pipelines: 'pipelines',
  agents: 'agentes',
  brain: 'cerebro',
  costs: 'custos',
  learning: 'aprender',
  plan: 'planejar',
  firstDay: 'primeiro-dia',
  connections: 'conexoes',
  settings: 'ajustes',
  conversation: 'conversa',
} as const;

/**
 * Endereços de telas que não existem mais e viraram a Sala: a Hoje (e as telas
 * que tinham virado a Hoje antes dela) e o lugar "Trabalho". Um link antigo
 * continua chegando a algum lugar.
 */
const OLD_HOME = new Set(['hoje', 'trabalho', 'visao-geral', 'tarefas', 'caixa-de-entrada']);

/**
 * Os endereços dos lugares do menu. Cada um abre a primeira tela dele;
 * os endereços de cada tela (#subidas, #cerebro...) continuam valendo.
 */
const PLACE_NAMES: Readonly<Record<string, Route>> = {
  entregas: { screen: 'promotions' },
  inteligencia: { screen: 'agents' },
};

const ADVANCED = 'ajustes-avancado';

const TASK_PREFIX = 'tarefa-';
const INCIDENT_PREFIX = 'incidente-';
const PIPELINE_PREFIX = 'pipeline-';

export const HOME: Route = { screen: 'control' };

export function hashFor(route: Route): string {
  if (route.screen === 'task') return `#${TASK_PREFIX}${route.ref}`;
  if (route.screen === 'incident') return `#${INCIDENT_PREFIX}${route.id}`;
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
  if (name.startsWith(INCIDENT_PREFIX)) {
    const id = name.slice(INCIDENT_PREFIX.length);
    return /^[a-z0-9][a-z0-9-]*$/i.test(id) ? { screen: 'incident', id } : HOME;
  }
  if (name.startsWith(PIPELINE_PREFIX)) {
    const pipelineId = name.slice(PIPELINE_PREFIX.length);
    return pipelineId ? { screen: 'pipelines', pipelineId } : { screen: 'pipelines' };
  }

  if (OLD_HOME.has(name)) return HOME;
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

/** Onde fica a sala de guerra de um erro em produção. */
export function incidentRoute(id: string): Route {
  return { screen: 'incident', id };
}

/** A tela a que uma rota pertence: uma tarefa e a sala de guerra de um incidente ficam dentro da Sala. */
export function sectionOf(route: Route): Exclude<ScreenId, 'task' | 'incident'> {
  return route.screen === 'task' || route.screen === 'incident' ? 'control' : route.screen;
}

/**
 * Os quatro lugares do menu. Eram nove; as telas parecidas ficaram juntas, em
 * abas dentro do lugar delas, e a Hoje saiu porque a Sala já mostra as
 * tarefas, os pedidos e o que precisa da pessoa.
 * - Sala: o início, com as tarefas; a tela de uma tarefa e o check-in ficam nela.
 * - Entregas: Subidas, Planejar (o plano da semana), Ambientes e Pipelines.
 * - Inteligência: Agentes, Cérebro, Custos, Aprender e Primeiro dia.
 * - Ajustes: as perguntas, as Conexões e o Avançado.
 */
export type PlaceId = 'room' | 'delivery' | 'intelligence' | 'settings';

export interface Place {
  id: PlaceId;
  /** As abas do lugar, na ordem; a primeira que estiver disponível é para onde o menu leva. */
  tabs: readonly Route[];
}

export const PLACES: readonly Place[] = [
  { id: 'room', tabs: [{ screen: 'control' }] },
  { id: 'delivery', tabs: [{ screen: 'promotions' }, { screen: 'plan' }, { screen: 'environments' }, { screen: 'pipelines' }] },
  { id: 'intelligence', tabs: [{ screen: 'agents' }, { screen: 'brain' }, { screen: 'costs' }, { screen: 'learning' }, { screen: 'firstDay' }] },
  { id: 'settings', tabs: [{ screen: 'settings' }, { screen: 'connections' }, { screen: 'settings', part: 'advanced' }] },
];

const PLACE_OF: Readonly<Record<Exclude<ScreenId, 'task' | 'incident'>, PlaceId>> = {
  control: 'room',
  conversation: 'room',
  promotions: 'delivery',
  environments: 'delivery',
  pipelines: 'delivery',
  agents: 'intelligence',
  brain: 'intelligence',
  costs: 'intelligence',
  learning: 'intelligence',
  plan: 'delivery',
  firstDay: 'intelligence',
  settings: 'settings',
  connections: 'settings',
};

/** O lugar do menu a que uma rota pertence: uma tarefa e o check-in ficam na Sala. */
export function placeOf(route: Route): PlaceId {
  return PLACE_OF[sectionOf(route)];
}

/** A aba de um lugar que está aberta: a mesma tela e, nos Ajustes, a mesma parte. */
export function isSameTab(tab: Route, route: Route): boolean {
  if (tab.screen !== sectionOf(route)) return false;
  if (tab.screen === 'settings' && route.screen === 'settings') return (tab.part ?? null) === (route.part ?? null);
  return true;
}
