import type { Snapshot } from '../../contracts/api';
import { variableValue } from '../../domain/connections/variables';
import { cardsProjectOf } from '../../domain/connections/cards-project';
import { boardChoices, mySystemIds } from '../../domain/connections/my-boards';
import type { BoardRef } from '../../domain/connections/my-boards';
import { cardPeople } from '../../domain/tasks/all-cards';
import type { AssignResult, AllCardsAnswer, AllCardsQuery, AllCardsFacets, CardPerson } from '../../domain/tasks/all-cards';
import { CardChangedError, CardRefusedError } from '../ports';
import type { Services } from '../ports';

/**
 * "Todo o board" na tela Tarefas (18/12): ler os cards de todo mundo nos
 * boards da pessoa e pôr responsável neles. A leitura é livre; pôr
 * responsável só acontece pelo "Confirmar" da própria pessoa, card a card, e
 * só se ninguém mexeu no card desde que foi lido.
 */

export interface AllCardsHost {
  read(): Snapshot;
  services: Services;
  /** Depois de pôr responsável: as tarefas da pessoa se atualizam (um card que ficou com ela aparece). */
  refreshCards(): Promise<void>;
}

export interface AllCardsActions {
  allCards(query: AllCardsQuery, systemId?: string | null): Promise<AllCardsAnswer | null>;
  allCardsFacets(systemId?: string | null): Promise<AllCardsFacets | null>;
  assignCards(cardIds: number[], person: CardPerson): Promise<AssignResult[]>;
}

/**
 * Os boards que a tela olha: o do sistema pedido, senão os dos sistemas
 * escolhidos no alto, senão todos os dos sistemas; sem sistema nenhum, o time
 * padrão do projeto que guarda os cards.
 */
export function boardsInView(snapshot: Pick<Snapshot, 'systems' | 'settings'>, systemId?: string | null): BoardRef[] {
  const choices = boardChoices(snapshot);
  if (systemId) {
    const own = choices.filter((choice) => choice.systems.some((system) => system.id === systemId));
    if (own.length > 0) return own.map(({ project, board }) => ({ project, board }));
  }
  // Os boards dos sistemas escolhidos no alto (ou dos "Meus boards" de antes).
  const mine = mySystemIds(snapshot);
  const chosen = mine ? choices.filter((choice) => choice.systems.some((system) => mine.has(system.id))) : choices;
  if (chosen.length > 0) return chosen.map(({ project, board }) => ({ project, board }));
  const project = cardsProjectOf(snapshot);
  return project ? [{ project, board: '' }] : [];
}

export function allCardsActions(host: AllCardsHost): AllCardsActions {
  const orgOf = (): string | undefined => variableValue(host.read().variables, 'AZURE_DEVOPS_ORG');

  return {
    async allCards(query, systemId) {
      const azure = host.services.azure;
      const org = orgOf();
      if (!azure?.allCards || !org) return null;
      const boards = boardsInView(host.read(), systemId);
      if (boards.length === 0) return null;
      const scopes = await Promise.all(boards.map(async (board) => ({ project: board.project, area: (await azure.cardTarget(org, board.project, board.board).catch(() => null))?.areaPath || board.project })));
      // Dois boards na mesma área (ou um dentro do outro pelo projeto) não leem duas vezes.
      const unique = scopes.filter((scope, index) => scopes.findIndex((other) => other.project === scope.project && other.area === scope.area) === index);
      return azure.allCards(org, unique, query);
    },

    async allCardsFacets(systemId) {
      const azure = host.services.azure;
      const org = orgOf();
      if (!azure?.allCardsFacets || !org) return null;
      const boards = boardsInView(host.read(), systemId);
      if (boards.length === 0) return null;
      const found = await azure.allCardsFacets(org, boards);
      return { ...found, people: cardPeople(found.people, []) };
    },

    async assignCards(cardIds, person) {
      const azure = host.services.azure;
      const org = orgOf();
      if (!azure || !org) return cardIds.map((id) => ({ id, ok: false, why: 'offline' as const }));
      const results: AssignResult[] = [];
      // Um de cada vez: cada card é lido e mudado só se ainda estiver como foi lido.
      for (const id of cardIds) {
        try {
          const now = await azure.cardNow(org, id);
          await azure.changeCard(org, id, [{ op: 'add', path: '/fields/System.AssignedTo', value: person.key }], now.rev);
          results.push({ id, ok: true });
        } catch (error) {
          if (error instanceof CardChangedError) results.push({ id, ok: false, why: 'changed' });
          else if (error instanceof CardRefusedError) results.push({ id, ok: false, why: 'refused', said: error.reason });
          else results.push({ id, ok: false, why: 'failed', said: error instanceof Error ? error.message : String(error) });
        }
      }
      if (results.some((result) => result.ok)) await host.refreshCards().catch(() => undefined);
      return results;
    },
  };
}
