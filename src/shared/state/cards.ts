import type { Snapshot } from '../api';
import type { Task } from '../domain';
import type { AzureCard } from '../engine/services';
import { acceptanceOf, cardInfoOf, priorityOfCard, stageOfCard, systemOfCard, textOfHtml } from '../rules/cards';
import { t } from '../textos';
import type { ChangeContext } from './transitions';

/**
 * What a reading of the person's cards changes. Azure owns what a card says
 * (title, description, criteria, priority, date, state); the Harness owns the
 * rest of the task (where the person stopped, follow-ups, pre-validation,
 * notes), which a reading never touches.
 */

export interface AppliedCards {
  snapshot: Snapshot;
  /** The tasks of cards that just arrived, when it was not the first reading. */
  arrived: string[];
}

/** What the AI read depends on what was asked: a change there makes its reading out of date. */
const askedOf = (task: Pick<Task, 'title' | 'summary' | 'acceptance' | 'systemId'>): string =>
  JSON.stringify([task.title, task.summary, task.acceptance, task.systemId]);

/**
 * Applies a reading of the person's cards. A card not seen before becomes a
 * task (quietly the first time, so a whole board does not "arrive" at once;
 * a card already closed is not brought in). A card whose revision changed is
 * brought up to date. A card that left the list (reassigned, or older than
 * the reading goes back) deletes nothing.
 */
export function applyCards(snapshot: Snapshot, cards: readonly AzureCard[], context: ChangeContext, { quiet }: { quiet: boolean }): AppliedCards {
  let tasks = snapshot.tasks;
  const arrived: string[] = [];

  for (const card of cards) {
    const existing = tasks.find((task) => task.cardId === card.id);
    const said = {
      title: card.title.trim() || `Card ${card.id}`,
      summary: textOfHtml(card.description),
      acceptance: acceptanceOf(card.acceptance),
      priority: priorityOfCard(card.priority),
    };

    if (existing) {
      if (existing.card?.rev === card.rev) continue;
      const stage = stageOfCard(card.category);
      const next: Task = {
        ...existing,
        ...said,
        stage,
        card: cardInfoOf(card, existing.card?.arrivedAt),
        lastActivityAt: context.now,
      };
      if (card.dueOn) next.dueOn = card.dueOn;
      else delete next.dueOn;
      if (existing.card && existing.card.state !== card.state) {
        next.history = [{ at: context.now, text: t.cards.stateChanged(card.state) }, ...existing.history];
      }
      if (next.prevalidation?.status === 'done' && askedOf(next) !== askedOf(existing)) next.prevalidation = { ...next.prevalidation, status: 'stale' };
      tasks = tasks.map((task) => (task.id === existing.id ? next : task));
      continue;
    }

    // Closed before the app ever saw it: not work to bring in.
    if (card.category === 'completed' || card.category === 'removed') continue;
    const system = systemOfCard(snapshot.systems, card);
    const task: Task = {
      id: context.newId('t'),
      cardId: card.id,
      ...said,
      ...(system ? { systemId: system.id } : {}),
      ...(card.dueOn ? { dueOn: card.dueOn } : {}),
      stage: stageOfCard(card.category),
      lastActivityAt: context.now,
      repositories: [],
      review: { status: 'none' },
      promotions: { dev: { status: 'not-started' }, hml: { status: 'not-started' }, prod: { status: 'not-started' } },
      clientValidation: 'not-sent',
      documents: [],
      history: [{ at: context.now, text: t.cards.broughtIn(card.id) }],
      card: cardInfoOf(card, quiet ? undefined : context.now),
    };
    tasks = [task, ...tasks];
    if (!quiet) arrived.push(task.id);
  }

  return { snapshot: tasks === snapshot.tasks ? snapshot : { ...snapshot, tasks }, arrived };
}
