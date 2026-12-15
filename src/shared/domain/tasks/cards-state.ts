import type { Snapshot } from '../snapshot';
import type { Task } from '../model';
import type { AzureCard } from './cards';
import { acceptanceOf, cardInfoOf, priorityOfCard, samePath, stageOfCard, systemOfCard, textOfHtml } from './cards';
import { t } from '../../presentation/textos';
import type { ChangeContext } from './transitions';
import { noteCardChange } from './card-change';

/**
 * O que uma leitura dos cards da pessoa muda. O Azure é dono do que um card diz
 * (título, descrição, critérios, prioridade, data, estado); o Maestro é dono do
 * resto da tarefa (onde a pessoa parou, pendências, pré-validação, notas), em
 * que uma leitura nunca mexe.
 */

export interface AppliedCards {
  snapshot: Snapshot;
  /** As tarefas dos cards que acabaram de chegar, quando não foi a primeira leitura. */
  arrived: string[];
}

/** O que a IA leu depende do que foi pedido: uma mudança ali deixa a leitura dela desatualizada. */
const askedOf = (task: Pick<Task, 'title' | 'summary' | 'acceptance' | 'systemId'>): string =>
  JSON.stringify([task.title, task.summary, task.acceptance, task.systemId]);

/**
 * Aplica uma leitura dos cards da pessoa. Um card nunca visto vira uma tarefa
 * (sem alarde na primeira vez, para um board inteiro não "chegar" de uma vez;
 * um card já fechado não é trazido). Um card cuja revisão mudou é atualizado.
 * Um card que saiu da lista (passado para outra pessoa, ou mais antigo do que o
 * alcance da leitura) não apaga nada.
 */
export function applyCards(snapshot: Snapshot, cards: readonly AzureCard[], context: ChangeContext, { quiet }: { quiet: boolean }): AppliedCards {
  let tasks = snapshot.tasks;
  const arrived: string[] = [];
  // Tirados do Maestro pela pessoa (o card continua no Azure): não voltam numa leitura.
  const removed = new Set(snapshot.settings.removedCards ?? []);

  for (const card of cards) {
    const existing = tasks.find((task) => task.cardId === card.id);
    const said = {
      title: card.title.trim() || `Card ${card.id}`,
      summary: textOfHtml(card.description),
      acceptance: acceptanceOf(card.acceptance),
      priority: priorityOfCard(card.priority),
    };

    if (existing) {
      if (existing.card?.rev === card.rev) {
        // O card não mudou, mas a árvore acima dele pode ter mudado: só ela é atualizada.
        if (existing.card && !samePath(card, existing.card)) {
          const kept = existing.card;
          tasks = tasks.map((task) => (task.id === existing.id ? { ...task, card: cardInfoOf(card, kept.arrivedAt, kept.path, kept.openChildren) } : task));
        }
        continue;
      }
      const stage = stageOfCard(card.category);
      const next: Task = {
        ...existing,
        ...said,
        stage,
        card: cardInfoOf(card, existing.card?.arrivedAt, existing.card?.path, existing.card?.openChildren),
        lastActivityAt: context.now,
      };
      if (card.dueOn) next.dueOn = card.dueOn;
      else delete next.dueOn;
      if (existing.card && existing.card.state !== card.state) {
        next.history = [{ at: context.now, text: t.cards.stateChanged(card.state) }, ...existing.history];
      }
      if (next.prevalidation?.status === 'done' && askedOf(next) !== askedOf(existing)) next.prevalidation = { ...next.prevalidation, status: 'stale' };
      // Mudado por outra pessoa no Azure: o que o card dizia antes fica guardado, para a pessoa ver o que mudou.
      const noted = existing.card?.rev === undefined ? next : noteCardChange(existing, next, context.now);
      tasks = tasks.map((task) => (task.id === existing.id ? noted : task));
      continue;
    }

    // Feito antes de o app chegar a vê-lo: não é trabalho para trazer.
    if (stageOfCard(card.category) === 'done') continue;
    if (removed.has(card.id)) continue;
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
