import type { CardAncestor, SystemDef } from '../model';
import { levelOf } from './card-tree';

/** Os níveis que guardam outros (Iniciativa, Épico, Feature): os únicos que servem de "Fica dentro de". */
const isContainerLevel = (type: string): boolean => ['initiative', 'epic', 'feature', 'other'].includes(levelOf(type));

/**
 * O board inteiro (18/12, pedido do João): as Iniciativas, os Épicos, as
 * Features e as User Stories (e Bugs) de todas as colunas (Backlog, as de
 * andamento, as de pronto, Done), de qualquer pessoa. Antes a árvore de Tarefas só mostrava o que ficava acima
 * das tarefas da pessoa: quem tinha tarefa numa Iniciativa só via aquela uma.
 * Lidos do Azure junto com os cards da pessoa; ficam só na memória.
 */
export interface BoardCard extends CardAncestor {
  /** O projeto do Azure em que o card mora. */
  project: string;
  /** O estado como o Azure chama ("New", "Em andamento", "Done"). */
  state: string;
  /** A coluna do board em que ele está ("Backlog", "0.4", "Have done"), quando o Azure diz. */
  column?: string;
  /** A área do card: diz de qual board (time) ele é. */
  area?: string;
  /** O card logo acima (o Épico aponta para a Iniciativa). */
  parentId?: number;
  /** Com quem o card está, como o Azure mostra o nome. */
  assignedTo?: string;
  /** Num estado de pronto (Done, Closed, Concluído): aparece depois dos abertos. */
  closed?: true;
}

/** O que o snapshot guarda: os cards de cima e quando foram lidos. */
export interface BoardCardsReading {
  checkedAt: string;
  cards: BoardCard[];
}

/**
 * O sistema dono de um card de cima, só quando a área diz com certeza (o time
 * do sistema está no caminho da área). Uma Iniciativa do portfólio, numa área
 * acima dos times, não é de nenhum: aparece para todos do projeto.
 */
export function boardSystemOf(systems: readonly SystemDef[], card: Pick<BoardCard, 'project' | 'area'>): SystemDef | undefined {
  const area = (card.area ?? '').toLowerCase().split('\\');
  return systems.find((system) => system.cards.azureProject === card.project && system.cards.board && area.includes(system.cards.board.toLowerCase()));
}

/**
 * Os cards de cima que valem para o sistema escolhido (null = todos): os do
 * projeto de cards dele, menos os que a área diz serem de outro board.
 */
export function boardCardsFor(cards: readonly BoardCard[], systems: readonly SystemDef[], systemId: string | null): BoardCard[] {
  if (systemId === null) return [...cards];
  const system = systems.find((each) => each.id === systemId);
  if (!system) return [];
  return cards.filter((card) => {
    if (card.project !== system.cards.azureProject) return false;
    const owner = boardSystemOf(systems, card);
    return !owner || owner.id === system.id;
  });
}

/**
 * As Iniciativas e os Épicos abertos já lidos, como cards de cima para o
 * "Fica dentro de": valem mesmo quando o padrão do board não responde a tempo.
 */
export function boardParents(
  reading: BoardCardsReading | undefined,
  systems: readonly SystemDef[],
  systemId: string | undefined,
): Array<{ id: number; type: string; title: string; parentId?: number }> {
  return boardCardsFor(reading?.cards ?? [], systems, systemId ?? null)
    .filter((card) => !card.closed && isContainerLevel(card.type))
    .map((card) => ({ id: card.id, type: card.type, title: card.title, ...(card.parentId !== undefined ? { parentId: card.parentId } : {}) }));
}
