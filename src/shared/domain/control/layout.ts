/**
 * "Sala do meu jeito": quais blocos da Sala de controle aparecem e em que
 * ordem. Três jeitos: Simples (só as tarefas com os pedidos e as próximas
 * Subidas), Completa (tudo) e Do meu jeito (o que a pessoa escolheu).
 *
 * A Sala tem três lugares: o topo (os números, as novidades e os erros em produção, que só
 * aparecem quando há um, para não ficarem lá embaixo no celular), a coluna da esquerda e a área
 * principal. Cada bloco fica no lugar dele; a ordem vale dentro do lugar.
 *
 * A coluna da esquerda mostra os blocos dela em abas (Minhas tarefas e O
 * time), um de cada vez; os blocos da área principal recolhem com um
 * clique. Assim as duas colunas ficam de tamanhos parecidos.
 */

/** Os papéis com uma Sala pronta (`domain/control/roles`): dev, QA, PO e líder. */
export type RoomRole = 'dev' | 'qa' | 'po' | 'lead';
export const ROOM_ROLES: readonly RoomRole[] = ['dev', 'qa', 'po', 'lead'];
export const isRoomRole = (value: unknown): value is RoomRole => typeof value === 'string' && (ROOM_ROLES as readonly string[]).includes(value);

/** Os blocos que nunca recolhem: o "Agora", os números e os erros em produção, que precisam ser vistos. */
/**
 * Blocos que moram dentro de outro e não aparecem sozinhos na Sala: os erros
 * em produção ficam dentro do "Agora" (0.32.0), para o mesmo problema não
 * aparecer em dois lugares. O id continua valendo nos jeitos já guardados.
 */
export const INSIDE_NOW: readonly RoomBlockId[] = ['incidents'];

/**
 * Blocos que viraram parte de outro (0.60.0), sem repetir a mesma coisa em dois lugares: a linha
 * do tempo é um jeito de ver o Fluxo ao vivo (Lista ou Linha do tempo), e os serviços do Datadog
 * são uma aba da Saúde. Só somem quando o bloco de quem eles fazem parte está na lista; sozinhos,
 * continuam aparecendo (e mostram o mesmo bloco junto).
 */
export const PART_OF: Readonly<Partial<Record<RoomBlockId, RoomBlockId>>> = { timeline: 'feed', services: 'health' };

/** Tira da lista só os blocos que moram dentro do "Agora": a lista de "O que eu vejo" continua com todos os outros. */
export const withoutNowParts = (blocks: readonly RoomBlockId[]): RoomBlockId[] => blocks.filter((block) => !INSIDE_NOW.includes(block));

/** Tira da lista os blocos que moram dentro do "Agora" e os que fazem parte de outro que está nela. */
export const ownBlocks = (blocks: readonly RoomBlockId[]): RoomBlockId[] =>
  blocks.filter((block) => {
    if (INSIDE_NOW.includes(block)) return false;
    const host = PART_OF[block];
    return !host || !blocks.includes(host);
  });

export const ALWAYS_OPEN: readonly RoomBlockId[] = ['needsMe', 'stats', 'incidents'];

/** Se um bloco pode ser recolhido na Sala: os da coluna da esquerda viram abas, os fixos nunca. */
export function canCollapse(block: RoomBlockId): boolean {
  return BLOCK_COLUMN[block] !== 'side' && !ALWAYS_OPEN.includes(block);
}

/**
 * Os blocos da Sala. Na 0.29.0, Novidades, "Para aprovar" e Parado e prazos
 * viraram um bloco só, "Precisa de mim" (`needsMe`): os primeiros da caixa do
 * sino, onde cada um desses continua inteiro, como um filtro.
 */
export type RoomBlockId = 'stats' | 'needsMe' | 'tasks' | 'team' | 'myDay' | 'incidents' | 'timeline' | 'feed' | 'health' | 'services' | 'awsCost' | 'forecasts';
export type RoomColumn = 'top' | 'side' | 'main';
export type RoomMode = 'simple' | 'complete' | 'custom';

export const ROOM_BLOCKS: readonly RoomBlockId[] = ['incidents', 'needsMe', 'stats', 'tasks', 'team', 'timeline', 'myDay', 'feed', 'health', 'services', 'awsCost', 'forecasts'];
export const ROOM_COLUMNS: readonly RoomColumn[] = ['top', 'side', 'main'];

export const BLOCK_COLUMN: Readonly<Record<RoomBlockId, RoomColumn>> = {
  stats: 'top',
  needsMe: 'top',
  tasks: 'side',
  team: 'side',
  // O Meu dia fica à direita: a coluna da esquerda é das tarefas, em abas (Sala equilibrada).
  myDay: 'main',
  incidents: 'top',
  timeline: 'main',
  feed: 'main',
  health: 'main',
  services: 'main',
  awsCost: 'main',
  forecasts: 'main',
};

/**
 * O modo Simples: o que precisa da pessoa (os primeiros da caixa), as tarefas (com os pedidos soltos
 * dentro), a linha do tempo, onde estão as próximas Subidas, e os erros em produção (que só aparecem quando há um).
 */
// A Sala simples (0.61.0): o "Agora" (com os erros em produção) e as tarefas. O resto está a um clique,
// no "O que eu vejo" ou na Sala completa.
export const SIMPLE_BLOCKS: readonly RoomBlockId[] = ['needsMe', 'tasks', 'incidents'];

export interface RoomLayout {
  mode: RoomMode;
  /** A ordem de todos os blocos (cada um aparece uma vez). Só vale no modo "Do meu jeito". */
  order: readonly RoomBlockId[];
  /** Os blocos escondidos no modo "Do meu jeito". */
  hidden: readonly RoomBlockId[];
  /** O papel de onde a Sala partiu (`domain/control/roles`), quando a pessoa escolheu um. */
  role?: RoomRole;
  /**
   * `false`: todos os blocos aparecem sempre, mesmo sem nada a dizer (`domain/control/calm`).
   * Sem o campo, a Sala é calma: o que está bem vira uma linha "Tudo certo".
   */
  quiet?: false;
  /** `false`: a Sala fica igual o dia todo (`domain/control/moment`). Sem o campo, ela acompanha o dia. */
  followDay?: false;
}

/** Se a Sala esconde o que não tem nada a dizer (o padrão). */
export const isQuiet = (layout: Pick<RoomLayout, 'quiet'>): boolean => layout.quiet !== false;
/** Se a Sala acompanha o momento do dia (o padrão). */
export const followsDay = (layout: Pick<RoomLayout, 'followDay'>): boolean => layout.followDay !== false;

/** Liga ou desliga a Sala calma, guardando só o que difere do padrão. */
export function setQuiet(layout: RoomLayout, quiet: boolean): RoomLayout {
  const { quiet: _quiet, ...rest } = layout;
  return quiet ? rest : { ...rest, quiet: false };
}

/** Liga ou desliga a Sala que acompanha o dia, guardando só o que difere do padrão. */
export function setFollowDay(layout: RoomLayout, follow: boolean): RoomLayout {
  const { followDay: _followDay, ...rest } = layout;
  return follow ? rest : { ...rest, followDay: false };
}

/**
 * Quem abre o Maestro pela primeira vez começa no Simples (0.46.0): pouca coisa à vista, e o resto
 * aparece em "O que eu vejo". Quem já tinha guardado um jeito continua com o dele.
 */
export const DEFAULT_LAYOUT: RoomLayout = { mode: 'simple', order: ROOM_BLOCKS, hidden: [] };

/** A Sala com tudo: o modo Completo. */
export const COMPLETE_LAYOUT: RoomLayout = { mode: 'complete', order: ROOM_BLOCKS, hidden: [] };

const isBlock = (value: unknown): value is RoomBlockId => typeof value === 'string' && (ROOM_BLOCKS as readonly string[]).includes(value);

/**
 * Lê o que foi guardado, venha como vier: um bloco que não existe mais sai, um
 * bloco novo (de uma versão mais nova do app) entra no fim do lugar dele,
 * visível. Assim a Sala nunca perde um bloco por causa do que estava guardado.
 */
export function normalizeLayout(stored: unknown): RoomLayout {
  if (typeof stored !== 'object' || stored === null) return DEFAULT_LAYOUT;
  const raw = stored as { mode?: unknown; order?: unknown; hidden?: unknown };
  const mode: RoomMode = raw.mode === 'simple' || raw.mode === 'custom' || raw.mode === 'complete' ? raw.mode : DEFAULT_LAYOUT.mode;
  const kept = Array.isArray(raw.order) ? raw.order.filter(isBlock) : [];
  const order = [...new Set(kept)];
  for (const block of ROOM_BLOCKS) if (!order.includes(block)) order.push(block);
  const hidden = Array.isArray(raw.hidden) ? [...new Set(raw.hidden.filter(isBlock))] : [];
  const { role, quiet, followDay } = stored as { role?: unknown; quiet?: unknown; followDay?: unknown };
  return { mode, order, hidden, ...(isRoomRole(role) ? { role } : {}), ...(quiet === false ? { quiet: false as const } : {}), ...(followDay === false ? { followDay: false as const } : {}) };
}

/** Os blocos que aparecem, em ordem, num lugar da Sala. */
export function visibleBlocks(layout: RoomLayout, column: RoomColumn): RoomBlockId[] {
  if (layout.mode === 'simple') return ROOM_BLOCKS.filter((block) => BLOCK_COLUMN[block] === column && SIMPLE_BLOCKS.includes(block));
  if (layout.mode === 'complete') return ROOM_BLOCKS.filter((block) => BLOCK_COLUMN[block] === column);
  return layout.order.filter((block) => BLOCK_COLUMN[block] === column && !layout.hidden.includes(block));
}

/** Os blocos de um lugar na ordem do modo "Do meu jeito", escondidos ou não: a lista de "Sala do meu jeito". */
export function blocksIn(layout: RoomLayout, column: RoomColumn): RoomBlockId[] {
  return layout.order.filter((block) => BLOCK_COLUMN[block] === column);
}

/**
 * Passa para "Do meu jeito" partindo do que se vê agora: quem estava no
 * Simples e esconde um bloco não ganha de volta tudo o que o Simples escondia.
 */
function toCustom(layout: RoomLayout): RoomLayout {
  if (layout.mode === 'custom') return layout;
  const shown = new Set(ROOM_COLUMNS.flatMap((column) => visibleBlocks(layout, column)));
  return { ...layout, mode: 'custom', order: layout.order, hidden: ROOM_BLOCKS.filter((block) => !shown.has(block)) };
}

/** Mostra ou esconde um bloco. Mexer em um bloco é escolher o "Do meu jeito". */
export function toggleBlock(layout: RoomLayout, block: RoomBlockId, show: boolean): RoomLayout {
  const custom = toCustom(layout);
  const hidden = show ? custom.hidden.filter((each) => each !== block) : [...new Set([...custom.hidden, block])];
  return { ...custom, hidden };
}

/** Sobe (-1) ou desce (+1) um bloco dentro do lugar dele. No começo ou no fim, nada muda. */
export function moveBlock(layout: RoomLayout, block: RoomBlockId, direction: -1 | 1): RoomLayout {
  const column = BLOCK_COLUMN[block];
  const inColumn = blocksIn(layout, column);
  const at = inColumn.indexOf(block);
  const to = at + direction;
  if (at < 0 || to < 0 || to >= inColumn.length) return layout;
  const swapped = [...inColumn];
  [swapped[at], swapped[to]] = [swapped[to]!, swapped[at]!];
  // Põe a ordem nova do lugar de volta nas posições que os blocos dele ocupavam na lista toda.
  let next = 0;
  const order = layout.order.map((each) => (BLOCK_COLUMN[each] === column ? swapped[next++]! : each));
  return { ...toCustom(layout), order };
}

/** Troca o jeito da Sala. Voltar a "Do meu jeito" recupera o que a pessoa tinha escolhido. */
export function setMode(layout: RoomLayout, mode: RoomMode): RoomLayout {
  return { ...layout, mode };
}

/** Quantos blocos estão escondidos agora. */
export function hiddenCount(layout: RoomLayout): number {
  return ROOM_BLOCKS.length - ROOM_COLUMNS.reduce((total, column) => total + visibleBlocks(layout, column).length, 0);
}
