import type { CardPreview, Snapshot } from '../api';
import type { CardCategory, CardInfo, SystemDef, Task, TaskStage } from '../domain';
import type { AzureCard, CardFieldChange, CardTarget } from '../engine/services';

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

/* ------------------------------------------------------------ a new card */

const escapeHtml = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const PRIORITY_LABEL: Readonly<Record<1 | 2 | 3, string>> = { 1: '1 (urgente)', 2: '2 (normal)', 3: '3 (pode esperar)' };

type CardText = Pick<Task, 'title' | 'summary' | 'acceptance' | 'priority'>;

/** What a new card says, as Azure takes it: the task's words, its priority, the person it is for and the team's area. */
export function cardFieldsOf(task: CardText, target: CardTarget, assignedTo: string | undefined): CardFieldChange[] {
  const description = task.summary
    .split('\n')
    .map((line) => escapeHtml(line))
    .join('<br>');
  return [
    { op: 'add', path: '/fields/System.Title', value: task.title },
    { op: 'add', path: '/fields/System.Description', value: `<div>${description}</div>` },
    ...(task.acceptance.length > 0
      ? [{ op: 'add' as const, path: '/fields/Microsoft.VSTS.Common.AcceptanceCriteria', value: `<ul>${task.acceptance.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>` }]
      : []),
    { op: 'add', path: '/fields/Microsoft.VSTS.Common.Priority', value: task.priority },
    ...(assignedTo ? [{ op: 'add' as const, path: '/fields/System.AssignedTo', value: assignedTo }] : []),
    { op: 'add', path: '/fields/System.AreaPath', value: target.areaPath },
  ];
}

/** How the card will look in Azure, field by field, with the names Azure shows; the exact change for whoever wants to see it. */
export function cardPreviewOf(task: CardText, target: CardTarget, assignedTo: string | undefined, where: { project: string; board: string }): CardPreview {
  return {
    project: where.project,
    board: where.board,
    type: target.type,
    fields: [
      { label: 'Título', value: task.title },
      { label: 'Descrição', value: task.summary },
      ...(task.acceptance.length > 0 ? [{ label: 'Critérios de aceite', value: task.acceptance.map((line) => `• ${line}`).join('\n') }] : []),
      { label: 'Prioridade', value: PRIORITY_LABEL[task.priority] },
      ...(assignedTo ? [{ label: 'Atribuído a', value: assignedTo }] : []),
      { label: 'Área', value: target.areaPath },
    ],
    technical: JSON.stringify(cardFieldsOf(task, target, assignedTo), null, 2),
  };
}
