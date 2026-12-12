import type { RoomBlockId } from '../control/layout';
import type { ScreenId } from '../../contracts/routes';

/**
 * "Funções" nos Ajustes: o que a pessoa pode esconder porque não usa. Uma
 * função escondida some do menu, da Sala e do passeio (o passeio pula a parada
 * de um bloco que não está na tela). Nada é apagado: ao ligar de novo, tudo
 * volta como estava. Fica guardado neste computador, como a "Sala do meu jeito",
 * e vai junto quando a pessoa leva os ajustes para outro computador.
 *
 * O que é a base do app (as tarefas, os pedidos, a Subida, os Ajustes) não entra
 * na lista: sem isso o app não tem o que mostrar.
 */

export type AppFunctionId =
  | 'plan'
  | 'brain'
  | 'firstDay'
  | 'costs'
  | 'quality'
  | 'environments'
  | 'incidents'
  | 'datadog'
  | 'health'
  | 'team'
  | 'myDay'
  | 'checkin'
  | 'voice'
  | 'feed'
  | 'forecasts';

export interface AppFunction {
  id: AppFunctionId;
  /** As telas que somem do menu (e para onde um link leva a outra aba do mesmo lugar). */
  screens: readonly ScreenId[];
  /** Os blocos que somem da Sala. */
  blocks: readonly RoomBlockId[];
}

/** A lista, na ordem em que aparece nos Ajustes: o que é tela primeiro, depois os blocos da Sala. */
export const APP_FUNCTIONS: readonly AppFunction[] = [
  { id: 'plan', screens: ['plan'], blocks: [] },
  { id: 'brain', screens: ['brain', 'firstDay'], blocks: [] },
  { id: 'firstDay', screens: ['firstDay'], blocks: [] },
  { id: 'costs', screens: ['costs'], blocks: ['awsCost'] },
  { id: 'quality', screens: ['learning'], blocks: [] },
  { id: 'environments', screens: ['environments'], blocks: [] },
  { id: 'incidents', screens: [], blocks: ['incidents'] },
  { id: 'datadog', screens: [], blocks: ['services'] },
  { id: 'health', screens: [], blocks: ['health'] },
  { id: 'team', screens: [], blocks: ['team'] },
  { id: 'myDay', screens: [], blocks: ['myDay'] },
  { id: 'checkin', screens: ['conversation'], blocks: ['checkin'] },
  { id: 'voice', screens: [], blocks: [] },
  { id: 'feed', screens: [], blocks: ['feed'] },
  { id: 'forecasts', screens: [], blocks: ['forecasts'] },
];

export const APP_FUNCTION_IDS: readonly AppFunctionId[] = APP_FUNCTIONS.map((each) => each.id);

const isFunction = (value: unknown): value is AppFunctionId => typeof value === 'string' && (APP_FUNCTION_IDS as readonly string[]).includes(value);

/** Lê o que foi guardado, venha como vier: uma função que não existe mais sai. */
export function normalizeHidden(stored: unknown): AppFunctionId[] {
  return Array.isArray(stored) ? [...new Set(stored.filter(isFunction))] : [];
}

/** Liga ou desliga uma função. */
export function toggleFunction(hidden: readonly AppFunctionId[], id: AppFunctionId, show: boolean): AppFunctionId[] {
  return show ? hidden.filter((each) => each !== id) : [...new Set([...hidden, id])];
}

/** Se a pessoa escondeu a tela. */
export function isScreenHidden(screen: ScreenId, hidden: readonly AppFunctionId[]): boolean {
  return APP_FUNCTIONS.some((fn) => hidden.includes(fn.id) && fn.screens.includes(screen));
}

/** Se a pessoa escondeu o bloco da Sala. */
export function isBlockHidden(block: RoomBlockId, hidden: readonly AppFunctionId[]): boolean {
  return APP_FUNCTIONS.some((fn) => hidden.includes(fn.id) && fn.blocks.includes(block));
}

/** Os blocos de uma lista que continuam ligados. */
export function shownBlocks(blocks: readonly RoomBlockId[], hidden: readonly AppFunctionId[]): RoomBlockId[] {
  return hidden.length === 0 ? [...blocks] : blocks.filter((block) => !isBlockHidden(block, hidden));
}
