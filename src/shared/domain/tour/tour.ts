/**
 * O passeio da primeira vez: uma sequência de paradas por cima da Sala de
 * controle, cada uma apontando uma parte da tela de verdade. Aqui ficam só as
 * regras: quais paradas existem, em que ordem, e quais entram agora. As telas
 * marcam cada parte com `data-tour="<id>"`; a parada que não acha a parte dela
 * (um recurso que precisa de conexão, a tela estreita) é pulada.
 */

/**
 * O passeio curto (0.36.0): 6 paradas que levam ao primeiro uso, em vez de
 * apresentar cada bloco da Sala (eram até 22). O resto fica para o "?" de cada
 * bloco, que já explica o que ele é e o que fazer.
 */
// Na 0.115.0 a Sala virou um painel: "Suas tarefas" e "Começar uma tarefa" deram lugar aos ambientes e ao time.
export type TourStopId = 'connections' | 'environments' | 'needsMe' | 'team' | 'alerts' | 'help';

export interface TourStop {
  id: TourStopId;
  /** Sem parte da tela: a parada aparece no meio, como uma janela. */
  centered: boolean;
}

/** A ordem do passeio: conectar, os ambientes, o Agora, o time, o sino e o "?". */
export const TOUR_ORDER: readonly TourStopId[] = ['connections', 'environments', 'needsMe', 'team', 'alerts', 'help'];

/** O máximo de paradas do passeio: ele é curto de propósito. */
export const TOUR_MAX_STOPS = 6;

/**
 * As paradas que entram agora: as que têm a parte delas na tela. Sem nenhuma
 * (a tela estreita, um recurso desligado), a primeira aparece no meio, para o
 * passeio nunca abrir vazio.
 */
export function tourStops(isOnScreen: (id: TourStopId) => boolean): TourStop[] {
  const found = TOUR_ORDER.filter((id) => isOnScreen(id)).map((id) => ({ id, centered: false }));
  return found.length > 0 ? found : [{ id: TOUR_ORDER[0]!, centered: true }];
}

/** A versão do passeio. Quando ele mudar bastante, subir o número faz quem já viu ver de novo. */
// 3 (0.115.0): a Sala virou o painel dos ambientes.
export const TOUR_VERSION = 3;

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
