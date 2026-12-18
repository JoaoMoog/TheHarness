import type { Connection, ConnectionId, TaskStage } from '../model';
import type { ScreenId } from '../../contracts/routes';

/**
 * O que o app consegue fazer agora. Um recurso só fica ligado quando funciona
 * de verdade: o que ele precisa está conectado, e esta versão do app sabe
 * fazer. As telas perguntam aqui antes de oferecer qualquer coisa, para não
 * mostrar nada que não funcione. Sem nada conectado o app continua útil:
 * pedidos, pendências, tarefas simples e "onde parei" só precisam deste
 * computador.
 *
 * Quem responde às telas publica isto no snapshot: os dados de exemplo ligam
 * tudo (eles mostram o design inteiro), o app de verdade só o que ele tem.
 */
export interface Features {
  /** O Azure DevOps está conectado: os projetos, quadros e repositórios dele são conhecidos. */
  azure: boolean;
  /** As tarefas seguem os cards do Azure Boards: número, estado e um link para abrir o card. */
  cards: boolean;
  /** "Virar tarefa" cria o card no Azure. */
  cardsCreate: boolean;
  /** Começar, terminar ou mover uma tarefa move o card dela no Azure. Sem isso, uma tarefa com card segue o Azure. */
  cardsMove: boolean;
  /** Os repositórios estão neste computador e ligados aos do Azure. */
  repos: boolean;
  /** Cada tarefa ganha a sua branch e a sua pasta, e abre no editor. */
  branches: boolean;
  /** Pull Requests, pipelines e a subida até a produção, com as colunas de homologação no quadro. */
  pipelines: boolean;
  /** A subida de uma tarefa para desenvolvimento e homologação por pull request e pipeline, e as telas Subidas e Pipelines. */
  promote: boolean;
  /** A Subida para produção: o de acordo com evidência, a branch de release com só os commits das tarefas, agendada ou agora. */
  release: boolean;
  /** A IA está conectada: o GitHub Copilot do usuário (a única IA do app). */
  ai: boolean;
  /** "Pré-validar com IA": a IA lê os repositórios da tarefa e diz o que achou. */
  prevalidate: boolean;
  /** O Cérebro: o que a pessoa ensinou à IA. */
  brain: boolean;
  /** O organizador preenche o card a partir de um pedido solto. */
  organize: boolean;
  /** O revisor de código, na tela da tarefa. */
  review: boolean;
  /** O redator: o roteiro de testes do cliente e as mensagens. */
  writer: boolean;
  /** "Pode iniciar": a IA corrige numa branch própria, e o app envia e abre o pull request. */
  fix: boolean;
  /** A tela própria dos agentes. */
  agents: boolean;
  /** As reuniões da pessoa, do calendário do Microsoft 365: o tempo livre, e a tarefa pausada durante uma. */
  calendar: boolean;
}

export type FeatureId = keyof Features;

/** Uma conexão, ou `ai`: a IA (o GitHub Copilot). A conexão "AWS" (id `bedrock`) não é IA. */
type Need = Exclude<ConnectionId, 'copilot' | 'bedrock'> | 'ai';

/** O que cada recurso precisa ter conectado. */
const NEEDS: Record<FeatureId, readonly Need[]> = {
  azure: ['azure'],
  cards: ['azure'],
  cardsCreate: ['azure'],
  cardsMove: ['azure'],
  repos: ['folders'],
  branches: ['folders'],
  pipelines: ['azure'],
  promote: ['azure'],
  release: ['azure', 'folders'],
  ai: ['ai'],
  prevalidate: ['ai', 'folders'],
  brain: ['ai'],
  organize: ['ai'],
  review: ['ai', 'folders'],
  writer: ['ai'],
  fix: ['ai', 'folders'],
  agents: ['ai'],
  calendar: ['calendar'],
};

const FEATURE_IDS = Object.keys(NEEDS) as FeatureId[];

const every = (on: boolean): Features =>
  Object.fromEntries(FEATURE_IDS.map((id) => [id, on])) as unknown as Features;

/** Tudo ligado: os dados de exemplo, que mostram o design inteiro. */
export const ALL_FEATURES: Features = every(true);

/** Tudo desligado: nada conectado. */
export const NO_FEATURES: Features = every(false);

/**
 * O que esta versão do app faz de verdade, quando a conexão dele existe.
 * Um recurso entra nesta lista na mesma mudança que o faz funcionar.
 */
export const IMPLEMENTED: Readonly<Record<FeatureId, boolean>> = {
  ...every(false),
  // 0.4.0: conexão de verdade. O Azure só é lido; com a IA, o login é feito e testado.
  azure: true,
  repos: true,
  ai: true,
  // 0.5.0: a IA lê pedidos e faz um rascunho da tarefa, e lê o código da tarefa, só lendo; as correções viram notas.
  organize: true,
  prevalidate: true,
  brain: true,
  // 0.6.0: os cards da pessoa chegam do Azure; o card de uma tarefa é criado com um clique.
  cards: true,
  cardsCreate: true,
  // 0.7.0: começar uma tarefa move o card dela para "in progress"; concluir, com um clique, para resolvido.
  cardsMove: true,
  // 0.8.0: o calendário do Microsoft 365, só lido: as reuniões pausam a tarefa, e o tempo livre molda a sugestão.
  calendar: true,
  // Maestro: "Validar com IA" e "Pode iniciar" na tarefa, e a aba Agentes com o que cada um faz.
  fix: true,
  agents: true,
  // Maestro: a subida para desenvolvimento e homologação por pull request e pipeline, conferida a cada minuto.
  promote: true,
  // Maestro: a Subida para produção, com o de acordo no card e só os commits das tarefas, numa branch de release.
  release: true,
  // Maestro: "Começar" cria a branch da tarefa a partir da dev em cada repositório, faz o checkout e abre o VS Code.
  branches: true,
  // Maestro: "Revisar" antes do pull request: a IA lê a branch e os testes rodam neste computador.
  review: true,
};

/** Os recursos que estão ligados, dadas as conexões e o que está implementado. */
export function featuresOf(
  connections: readonly Pick<Connection, 'id' | 'status'>[],
  implemented: Readonly<Record<FeatureId, boolean>> = IMPLEMENTED,
): Features {
  const connected = (need: Need): boolean =>
    need === 'ai'
      ? connections.some((connection) => connection.id === 'copilot' && connection.status === 'connected')
      : connections.some((connection) => connection.id === need && connection.status === 'connected');
  return Object.fromEntries(
    FEATURE_IDS.map((id) => [id, implemented[id] && NEEDS[id].every(connected)]),
  ) as unknown as Features;
}

/** Telas que só fazem sentido com algum recurso ligado. Todas as outras telas estão sempre lá. */
const SCREEN_NEEDS: Partial<Record<ScreenId, FeatureId>> = {
  promotions: 'promote',
  schedule: 'promote',
  environments: 'promote',
  pipelines: 'promote',
  agents: 'agents',
  brain: 'brain',
  // Sem IA conectada não há gasto para mostrar.
  costs: 'ai',
};

/** Os modais que só fazem sentido com algum recurso ligado: o Plano da semana lê os cards do time; o Primeiro dia, o Cérebro. */
export const MODAL_NEEDS: Readonly<Record<'week-plan' | 'first-day', FeatureId>> = {
  'week-plan': 'cards',
  'first-day': 'brain',
};

/** Se uma tela tem algo para mostrar agora. */
export function isScreenAvailable(screen: ScreenId, features: Features): boolean {
  const need = SCREEN_NEEDS[screen];
  return need === undefined || features[need];
}

/**
 * As colunas por onde uma tarefa passa. Homologação e "Pronta para produção"
 * são lugares na subida, que só existe com pipelines; sem eles, uma tarefa
 * está a fazer, sendo feita ou feita.
 */
export function boardStages(features: Pick<Features, 'pipelines'>): Array<Exclude<TaskStage, 'done'>> {
  return features.pipelines ? ['todo', 'doing', 'homologation', 'ready'] : ['todo', 'doing'];
}
