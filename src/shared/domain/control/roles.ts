import { BLOCK_COLUMN, ROOM_BLOCKS, ROOM_ROLES, isRoomRole } from './layout';
import type { RoomBlockId, RoomLayout, RoomRole } from './layout';

export { ROOM_ROLES, isRoomRole };
export type { RoomRole };

/**
 * Sala por papel: Salas prontas para quem não é dev. O QA vê homologação,
 * Subidas e a saúde; o PO vê projetos, prazos e o que espera aprovação; o
 * líder vê o time, os projetos e os custos. Escolher um papel só monta a
 * "Sala do meu jeito" com os blocos certos, na ordem certa: dá para mexer
 * depois, como sempre.
 *
 * Os blocos são escritos pelo nome e filtrados pelos que existem nesta versão:
 * um bloco que saiu (ou ainda não chegou) é pulado, sem quebrar o papel.
 */

/** O que cada papel vê, na ordem (dentro de cada lugar da Sala). O que não está na lista fica escondido. */
const ROLE_BLOCKS: Readonly<Record<RoomRole, readonly string[]>> = {
  // O dev vê tudo: é a Sala Completa.
  dev: ROOM_BLOCKS,
  qa: ['incidents', 'needsMe', 'stats', 'news', 'tasks', 'team', 'followUps', 'timeline', 'approvals', 'health', 'feed', 'checkin', 'myDay'],
  po: ['incidents', 'needsMe', 'stats', 'news', 'followUps', 'tasks', 'team', 'forecasts', 'approvals', 'timeline', 'checkin', 'myDay'],
  lead: ['incidents', 'needsMe', 'stats', 'news', 'team', 'followUps', 'tasks', 'forecasts', 'awsCost', 'services', 'timeline', 'health', 'approvals', 'myDay'],
};

const exists = (block: string): block is RoomBlockId => (ROOM_BLOCKS as readonly string[]).includes(block);

/** Os blocos que o papel mostra, nesta versão do app. */
export function roleBlocks(role: RoomRole): RoomBlockId[] {
  return [...new Set(ROLE_BLOCKS[role].filter(exists))];
}

/**
 * A Sala pronta do papel. O dev fica na Completa; os outros, no "Do meu
 * jeito" com os blocos do papel primeiro (cada lugar na ordem do papel) e o
 * resto escondido no fim, para quem quiser ligar depois.
 */
export function layoutForRole(role: RoomRole): RoomLayout {
  if (role === 'dev') return { mode: 'complete', order: ROOM_BLOCKS, hidden: [], role };
  const shown = roleBlocks(role);
  const rest = ROOM_BLOCKS.filter((block) => !shown.includes(block));
  const order = [...shown, ...rest];
  // A ordem vale dentro de cada lugar: agrupar por lugar mantém o que o papel pediu e o lugar de cada bloco.
  const byColumn = (['top', 'side', 'main'] as const).flatMap((column) => order.filter((block) => BLOCK_COLUMN[block] === column));
  return { mode: 'custom', order: byColumn, hidden: rest, role };
}

/** Se a Sala ainda está como o papel deixou (para dizer "Sala do QA" ou "Sala do QA, ajustada"). */
export function matchesRole(layout: RoomLayout): boolean {
  if (!layout.role) return false;
  const preset = layoutForRole(layout.role);
  if (layout.mode !== preset.mode) return false;
  if (preset.mode === 'complete') return true;
  const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((each, index) => each === b[index]);
  const visible = (each: RoomLayout): string[] => each.order.filter((block) => !each.hidden.includes(block));
  return same(visible(layout), visible(preset));
}

/**
 * A pergunta da primeira vez, "Qual é o seu papel?" (0.36.0): aparece no alto
 * da Sala até a pessoa escolher um papel ou dizer "Agora não". Um navegador
 * controlado por robô (os testes de tela) não é uma pessoa abrindo o app, a
 * não ser que o teste peça a pergunta.
 */
export function shouldAskRole({ role, dismissed, automated, forced = false }: { role: RoomRole | undefined; dismissed: boolean; automated: boolean; forced?: boolean }): boolean {
  if (role || dismissed) return false;
  return !automated || forced;
}
