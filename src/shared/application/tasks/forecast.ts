import type { MaestroApi, Snapshot } from '../../contracts/api';
import { variableValue } from '../../domain/connections/variables';
import { forecastOf } from '../../domain/tasks/forecast';
import type { CardForecast, ForecastData } from '../../domain/tasks/forecast';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { NotAvailableError } from '../ports';
import type { Services } from '../ports';

/**
 * "Quando fica pronto?" (`domain/tasks/forecast`): lê do Azure os cards de
 * ponta da Feature ou do Épico e o ritmo do time, e roda as simulações aqui.
 * A leitura vale por alguns minutos; abrir de novo depois disso lê de novo, e
 * a previsão acompanha os cards novos e os que fecharam.
 */

export interface ForecastHost {
  read(): Snapshot;
  context(): ChangeContext;
  services: Services;
}

export type ForecastActions = Pick<MaestroApi, 'forecastCard'>;

/** Por quanto tempo uma leitura do Azure vale. */
const FRESH_MS = 10 * 60_000;

export function forecastActions(host: ForecastHost): ForecastActions {
  const kept = new Map<number, { at: number; data: ForecastData }>();
  return {
    async forecastCard(cardId, options) {
      const snapshot = host.read();
      const org = variableValue(snapshot.variables, 'AZURE_DEVOPS_ORG');
      const read = host.services.azure?.cardForecast?.bind(host.services.azure);
      if (!org || !read) throw new NotAvailableError('cardForecast');
      const now = new Date(host.context().now);
      const known = kept.get(cardId);
      const data = known && !options?.fresh && now.getTime() - known.at < FRESH_MS ? known.data : await read(org, cardId);
      if (data !== known?.data) kept.set(cardId, { at: now.getTime(), data });
      const open = data.items.filter((item) => item.category !== 'removed' && item.category !== 'completed');
      const byPerson = new Map<string, number>();
      for (const item of open) byPerson.set(item.assignedTo ?? '', (byPerson.get(item.assignedTo ?? '') ?? 0) + 1);
      const result: CardForecast = {
        card: data.card,
        readAt: new Date(kept.get(cardId)?.at ?? now.getTime()).toISOString(),
        forecast: forecastOf(data, now),
        people: [...byPerson.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
        closedInPace: data.closed.length,
        days: data.days,
      };
      return result;
    },
  };
}
