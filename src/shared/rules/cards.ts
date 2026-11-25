import type { Snapshot } from '../api';
import type { CardCategory, CardInfo, SystemDef, TaskStage } from '../domain';
import type { AzureCard } from '../engine/services';

/**
 * The person's cards in Azure DevOps, as the app shows them: Azure keeps a
 * card's text as HTML, and the app shows plain text. Azure owns what the card
 * says (title, description, criteria, state); the Harness owns what is the
 * person's (where they stopped, follow-ups, pre-validation, notes).
 */

const ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Plain text from Azure's HTML: paragraphs and line breaks kept, tags and styles gone. */
export function textOfHtml(html: string): string {
  return html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr|ul|ol)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
      if (code.startsWith('#x') || code.startsWith('#X')) return String.fromCodePoint(Number.parseInt(code.slice(2), 16));
      if (code.startsWith('#')) return String.fromCodePoint(Number(code.slice(1)));
      return ENTITIES[code.toLowerCase()] ?? whole;
    })
    .split('\n')
    .map((line) => line.replace(/[ \t ]+/g, ' ').trim())
    .filter((line, index, lines) => line !== '' || (index > 0 && lines[index - 1] !== ''))
    .join('\n')
    .trim();
}

/** A card's acceptance criteria, one per line: the items of a list, or the lines of the text. */
export function acceptanceOf(html: string): string[] {
  return textOfHtml(html)
    .split('\n')
    .map((line) => line.replace(/^[-•*]\s*/, '').trim())
    .filter(Boolean);
}

/**
 * The system a card belongs to: the one whose cards are in that project. When
 * more than one is, the one whose board (team) the card's area is named after.
 */
export function systemOfCard(systems: readonly SystemDef[], card: Pick<AzureCard, 'project' | 'area'>): SystemDef | undefined {
  const inProject = systems.filter((system) => system.cards.azureProject === card.project);
  if (inProject.length <= 1) return inProject[0];
  const area = card.area.toLowerCase().split('\\');
  return inProject.find((system) => system.cards.board && area.includes(system.cards.board.toLowerCase())) ?? inProject[0];
}

/** Where a task stands, from where its card is: Azure says, the board follows. */
export function stageOfCard(category: CardCategory): TaskStage {
  switch (category) {
    case 'proposed':
      return 'todo';
    case 'completed':
    case 'removed':
      return 'done';
    default:
      // Being done, or resolved and waiting to be closed: still in hand.
      return 'doing';
  }
}

/** Azure's priority (1 to 4) in the app's three. */
export const priorityOfCard = (priority: number | undefined): 1 | 2 | 3 => (priority === 1 ? 1 : priority === 2 || priority === undefined ? 2 : 3);

/** What the task keeps of its card. */
export function cardInfoOf(card: AzureCard, arrivedAt?: string): CardInfo {
  return { url: card.url, state: card.state, category: card.category, type: card.type, rev: card.rev, ...(arrivedAt ? { arrivedAt } : {}) };
}

/** The projects whose cards are read: those of the systems the person set up. */
export function cardProjects(snapshot: Pick<Snapshot, 'systems'>): string[] {
  return [...new Set(snapshot.systems.map((system) => system.cards.azureProject).filter(Boolean))];
}
