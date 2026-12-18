import type { Task } from '../domain/model';
import { taskRef } from '../domain/tasks/naming';

/**
 * Os lugares do app e como cada um é escrito no endereço. Os nomes são palavras
 * simples, só com hífens, para sobreviverem a qualquer ambiente onde a interface rode.
 */

export type Route =
  /** A Sala de controle: tudo numa tela só (a tela inicial). */
  | { screen: 'control' }
  /** Tarefas: a lista inteira do que a pessoa está fazendo, com filtros, busca e páginas (a Sala mostra o resumo). */
  | { screen: 'tasks' }
  /** `ref` é o número do card quando a tarefa tem um; se não, o id da própria tarefa. */
  | { screen: 'task'; ref: string }
  | { screen: 'promotions' }
  /** Agendar subidas (0.103.0): escolher homologação ou produção, as tarefas e um horário que dá. */
  | { screen: 'schedule' }
  | { screen: 'environments' }
  | { screen: 'pipelines'; pipelineId?: string }
  | { screen: 'agents' }
  | { screen: 'brain' }
  /** O painel de custos: quanto a IA (e a AWS, quando lida) está custando. */
  | { screen: 'costs' }
  /** Aprender: onde o trabalho espera, os bugs que voltaram e as regras que a revisão aprendeu. */
  | { screen: 'learning' }
  | { screen: 'connections' }
  /**
   * `part` 'advanced' é o "Avançado" dos Ajustes: as variáveis cruas, escondidas das perguntas.
   * 'functions' é "Funções": as chaves para esconder o que a pessoa não usa.
   */
  | { screen: 'settings'; part?: SettingsPart };

/**
 * O que abre num modal por cima de uma tela, e não tem tela própria: o Plano da semana,
 * o Primeiro dia e a sala de guerra de um incidente (0.43.0). Os endereços antigos
 * (#planejar, #primeiro-dia, #incidente-…) levam à tela de baixo com o modal aberto.
 */
export type ModalLink = { kind: 'week-plan' } | { kind: 'first-day' } | { kind: 'incident'; incidentId: string };

export type ScreenId = Route['screen'];

/** As partes dos Ajustes que têm aba própria; sem parte, são as perguntas. */
export type SettingsPart = 'advanced' | 'functions';

const NAMES = {
  control: 'sala',
  tasks: 'tarefas',
  promotions: 'subidas',
  schedule: 'agendar',
  environments: 'ambientes',
  pipelines: 'pipelines',
  agents: 'agentes',
  brain: 'cerebro',
  costs: 'custos',
  learning: 'qualidade',
  connections: 'conexoes',
  settings: 'ajustes',
} as const;

/**
 * Endereços de telas que não existem mais e viraram a Sala: a Hoje (e as telas
 * que tinham virado a Hoje antes dela; #tarefas voltou a ser uma tela na 0.77.0), o lugar "Trabalho" e a tela do check-in (saiu na 0.61.0). Um link antigo
 * continua chegando a algum lugar.
 */
const OLD_HOME = new Set(['hoje', 'trabalho', 'visao-geral', 'caixa-de-entrada', 'conversa']);

/** Endereços de telas que mudaram de nome: Aprender virou Qualidade (0.29.0). */
const RENAMED: Readonly<Record<string, Route>> = {
  aprender: { screen: 'learning' },
};

/**
 * Os endereços dos lugares do menu. Cada um abre a primeira tela dele;
 * os endereços de cada tela (#subidas, #cerebro...) continuam valendo.
 */
const PLACE_NAMES: Readonly<Record<string, Route>> = {
  entregas: { screen: 'promotions' },
  inteligencia: { screen: 'agents' },
};

const SETTINGS_PARTS: Readonly<Record<SettingsPart, string>> = {
  advanced: 'ajustes-avancado',
  functions: 'ajustes-funcoes',
};

const TASK_PREFIX = 'tarefa-';
const INCIDENT_PREFIX = 'incidente-';
const PIPELINE_PREFIX = 'pipeline-';

export const HOME: Route = { screen: 'control' };

export function hashFor(route: Route): string {
  if (route.screen === 'task') return `#${TASK_PREFIX}${route.ref}`;
  if (route.screen === 'pipelines' && route.pipelineId) return `#${PIPELINE_PREFIX}${route.pipelineId}`;
  if (route.screen === 'settings' && route.part) return `#${SETTINGS_PARTS[route.part]}`;
  return `#${NAMES[route.screen]}`;
}

export function parseHash(hash: string): Route {
  const name = hash.replace(/^#/, '');

  if (name.startsWith(TASK_PREFIX)) {
    const ref = name.slice(TASK_PREFIX.length);
    return /^[a-z0-9][a-z0-9-]*$/.test(ref) ? { screen: 'task', ref } : HOME;
  }
  const modal = modalLinkOf(hash);
  if (modal) return modal.under;
  if (name.startsWith(PIPELINE_PREFIX)) {
    const pipelineId = name.slice(PIPELINE_PREFIX.length);
    return pipelineId ? { screen: 'pipelines', pipelineId } : { screen: 'pipelines' };
  }

  if (OLD_HOME.has(name)) return HOME;
  const part = (Object.keys(SETTINGS_PARTS) as SettingsPart[]).find((each) => SETTINGS_PARTS[each] === name);
  if (part) return { screen: 'settings', part };
  const place = PLACE_NAMES[name] ?? RENAMED[name];
  if (place) return place;
  const match = (Object.keys(NAMES) as Array<keyof typeof NAMES>).find((screen) => NAMES[screen] === name);
  return match ? { screen: match } : HOME;
}

/** Onde fica a tela da própria tarefa. */
export function taskRoute(task: Pick<Task, 'id' | 'cardId'>): Route {
  return { screen: 'task', ref: taskRef(task) };
}

/**
 * Um endereço antigo de algo que virou modal: a tela que fica embaixo e o modal que abre por cima.
 * O Primeiro dia fica no Cérebro; o Plano da semana e a sala de guerra, na Sala.
 */
export function modalLinkOf(hash: string): { under: Route; modal: ModalLink } | null {
  const name = hash.replace(/^#/, '');
  if (name === 'planejar') return { under: HOME, modal: { kind: 'week-plan' } };
  if (name === 'primeiro-dia') return { under: { screen: 'brain' }, modal: { kind: 'first-day' } };
  if (name.startsWith(INCIDENT_PREFIX)) {
    const id = name.slice(INCIDENT_PREFIX.length);
    return /^[a-z0-9][a-z0-9-]*$/i.test(id) ? { under: HOME, modal: { kind: 'incident', incidentId: id } } : null;
  }
  return null;
}

/** A tela a que uma rota pertence: uma tarefa fica dentro da Sala. */
export function sectionOf(route: Route): Exclude<ScreenId, 'task'> {
  return route.screen === 'task' ? 'control' : route.screen;
}

/**
 * Os quatro lugares do menu. Eram nove; as telas parecidas ficaram juntas, em
 * abas dentro do lugar delas, e a Hoje saiu porque a Sala já mostra as
 * tarefas, os pedidos e o que precisa da pessoa. Na 0.29.0 o menu foi revisto
 * para cada coisa ficar onde a pessoa procura:
 * - Sala: o início, com o resumo das tarefas, e o Plano da semana (é sobre o trabalho).
 * - Tarefas (0.77.0): a lista inteira para manejar, com filtros e páginas; a tela de uma tarefa fica nela.
 * - Entregas: só o que sobe: Subidas, Ambientes e Pipelines.
 * - Inteligência: Agentes, Cérebro (com o Primeiro dia dentro), Custos (todo o custo num lugar só) e Qualidade (o antigo Aprender).
 * - Ajustes: as perguntas, as Conexões, as Funções (esconder o que não usa) e o Avançado.
 */
export type PlaceId = 'room' | 'tasks' | 'schedule' | 'delivery' | 'intelligence' | 'settings';

export interface Place {
  id: PlaceId;
  /** As abas do lugar, na ordem; a primeira que estiver disponível é para onde o menu leva. */
  tabs: readonly Route[];
}

export const PLACES: readonly Place[] = [
  { id: 'room', tabs: [{ screen: 'control' }] },
  { id: 'tasks', tabs: [{ screen: 'tasks' }] },
  // Gestão de release (18/12): junta o que era Agendar subidas, Entregas › Subidas e Ambientes numa tela só.
  { id: 'schedule', tabs: [{ screen: 'schedule' }] },
  // Pipelines fica num lugar próprio ("às vezes o usuário quer ver o que subiu em cada pipeline"); o id ficou o de Entregas.
  { id: 'delivery', tabs: [{ screen: 'pipelines' }] },
  { id: 'intelligence', tabs: [{ screen: 'agents' }, { screen: 'brain' }, { screen: 'costs' }, { screen: 'learning' }] },
  { id: 'settings', tabs: [{ screen: 'settings' }, { screen: 'connections' }, { screen: 'settings', part: 'functions' }, { screen: 'settings', part: 'advanced' }] },
];

const PLACE_OF: Readonly<Record<Exclude<ScreenId, 'task'>, PlaceId>> = {
  control: 'room',
  tasks: 'tasks',
  promotions: 'schedule',
  schedule: 'schedule',
  environments: 'schedule',
  pipelines: 'delivery',
  agents: 'intelligence',
  brain: 'intelligence',
  costs: 'intelligence',
  learning: 'intelligence',
  settings: 'settings',
  connections: 'settings',
};

/** A tela cuja aba fica acesa quando esta rota está aberta. */
export function tabSectionOf(route: Route): ScreenId {
  return sectionOf(route);
}

/** O lugar do menu a que uma rota pertence: a tela de uma tarefa fica em Tarefas (0.77.0). */
export function placeOf(route: Route): PlaceId {
  if (route.screen === 'task') return 'tasks';
  return PLACE_OF[sectionOf(route)];
}

/** A aba de um lugar que está aberta: a mesma tela e, nos Ajustes, a mesma parte. */
export function isSameTab(tab: Route, route: Route): boolean {
  if (tab.screen !== tabSectionOf(route)) return false;
  if (tab.screen === 'settings' && route.screen === 'settings') return (tab.part ?? null) === (route.part ?? null);
  return true;
}
