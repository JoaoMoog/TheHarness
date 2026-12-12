/**
 * O passeio da primeira vez: uma sequência de paradas por cima da Sala de
 * controle, cada uma apontando uma parte da tela de verdade. Aqui ficam só as
 * regras: quais paradas existem, em que ordem, e quais entram agora. As telas
 * marcam cada parte com `data-tour="<id>"`; a parada que não acha a parte dela
 * (um recurso que precisa de conexão, a tela estreita) é pulada.
 */

export type TourStopId =
  | 'welcome'
  | 'places'
  | 'actions'
  | 'roomMode'
  | 'stats'
  | 'news'
  | 'sideTabs'
  | 'tasks'
  | 'followUps'
  | 'team'
  | 'checkin'
  | 'myDay'
  | 'incidents'
  | 'timeline'
  | 'feed'
  | 'health'
  | 'services'
  | 'awsCost'
  | 'approvals'
  | 'forecasts'
  | 'connections'
  | 'alerts'
  | 'help'
  | 'done';

export interface TourStop {
  id: TourStopId;
  /** Sem parte da tela: a parada aparece no meio, como uma janela. */
  centered: boolean;
}

/** A ordem do passeio: de cima para baixo e da esquerda para a direita, como os olhos leem a Sala. */
export const TOUR_ORDER: readonly TourStopId[] = [
  'welcome',
  'places',
  'actions',
  'roomMode',
  'stats',
  'news',
  'sideTabs',
  'tasks',
  'followUps',
  'team',
  'checkin',
  'myDay',
  'incidents',
  'timeline',
  'feed',
  'health',
  'services',
  'awsCost',
  'approvals',
  'forecasts',
  'connections',
  'alerts',
  'help',
  'done',
];

const CENTERED: ReadonlySet<TourStopId> = new Set(['welcome', 'done']);

/** As paradas que entram agora: as do meio sempre; as outras só se a parte delas está na tela. */
export function tourStops(isOnScreen: (id: TourStopId) => boolean): TourStop[] {
  return TOUR_ORDER.filter((id) => CENTERED.has(id) || isOnScreen(id)).map((id) => ({ id, centered: CENTERED.has(id) }));
}

/** A versão do passeio. Quando ele mudar bastante, subir o número faz quem já viu ver de novo. */
export const TOUR_VERSION = 1;

/**
 * Abre sozinho só para uma pessoa que nunca viu esta versão. Um navegador
 * controlado por robô (os testes de tela) não é uma pessoa abrindo o app pela
 * primeira vez.
 */
export function shouldStartTour({ seenVersion, automated }: { seenVersion: number | null; automated: boolean }): boolean {
  if (automated) return false;
  return seenVersion === null || seenVersion < TOUR_VERSION;
}

/** O que a última parada sugere: conectar o que falta para o app trabalhar de verdade. */
export function missingSetup({ azure, ai }: { azure: boolean; ai: boolean }): Array<'azure' | 'ai'> {
  return [...(azure ? [] : (['azure'] as const)), ...(ai ? [] : (['ai'] as const))];
}
