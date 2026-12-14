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
  /** Tem um modal próprio, que abre por cima de uma tela (o check-in, o Plano da semana, o Primeiro dia): conta como uma função com tela. */
  window?: true;
}

/** Uma função que é mais que um bloco da Sala: tem tela ou janela própria. */
const ownsPlace = (fn: AppFunction): boolean => fn.screens.length > 0 || fn.window === true;

/** A lista, na ordem em que aparece nos Ajustes: o que é tela primeiro, depois os blocos da Sala. */
export const APP_FUNCTIONS: readonly AppFunction[] = [
  { id: 'plan', screens: [], blocks: [], window: true },
  { id: 'brain', screens: ['brain'], blocks: [] },
  { id: 'firstDay', screens: [], blocks: [], window: true },
  { id: 'costs', screens: ['costs'], blocks: ['awsCost'] },
  { id: 'quality', screens: ['learning'], blocks: [] },
  { id: 'environments', screens: ['environments'], blocks: [] },
  { id: 'incidents', screens: [], blocks: ['incidents'] },
  { id: 'datadog', screens: [], blocks: ['services'] },
  { id: 'health', screens: [], blocks: ['health'] },
  { id: 'team', screens: [], blocks: ['team'] },
  { id: 'myDay', screens: [], blocks: ['myDay'] },
  { id: 'checkin', screens: [], blocks: ['checkin'], window: true },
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

/*
 * "O que eu vejo" (0.36.0): Funções e "Sala do meu jeito" viraram uma lista
 * só. Um bloco da Sala que é a função inteira (o time, o Meu dia, a saúde...)
 * tem uma chave só, a do bloco; a lista de funções fica com o que é tela, a
 * voz e o check-in.
 */

/** A função que é só um bloco da Sala, sem tela: a chave do bloco liga e desliga a função inteira. */
export function blockOnlyFunction(block: RoomBlockId): AppFunctionId | undefined {
  return APP_FUNCTIONS.find((fn) => !ownsPlace(fn) && fn.blocks.includes(block))?.id;
}

/** A função com tela que leva o bloco junto (Custos leva o custo da AWS; o Check-in leva o bloco dele). */
export function screenFunctionOfBlock(block: RoomBlockId): AppFunctionId | undefined {
  return APP_FUNCTIONS.find((fn) => ownsPlace(fn) && fn.blocks.includes(block))?.id;
}

/** As funções que aparecem na lista de "O que eu vejo": as que têm tela, e as que não são um bloco só. */
export const LISTED_FUNCTIONS: readonly AppFunction[] = APP_FUNCTIONS.filter((fn) => ownsPlace(fn) || fn.blocks.length === 0);
