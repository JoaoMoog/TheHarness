import { powerMonitor } from 'electron';
import { limitHeaders, serviceOf } from '@shared/domain/connections/usage';
import type { UsageEvent, UsageService } from '@shared/domain/connections/usage';
import type { UsageMeter } from '@shared/application/ports';
import type { Fetch } from './http';

/**
 * Quanto o Maestro consulta, do lado do app de computador: cada pedido que sai
 * pela sessão de conexões é contado aqui (só o nome do serviço, a hora, o
 * status e o que os cabeçalhos dizem do limite; nunca o endereço nem o corpo),
 * e o motor busca a lista a cada minuto.
 */

/** Se o motor parar de buscar, a lista não cresce sem fim. */
const MAX_PENDING = 20_000;

export interface CountingMeter extends UsageMeter {
  /** O mesmo fetch, contando cada pedido. */
  counted(fetch: Fetch): Fetch;
  /** Conta um pedido que não passa pelo fetch (o Azure CLI, por exemplo). */
  count(service: UsageService, outcome: { status?: number; failed?: boolean }): void;
}

export function createUsageMeter(): CountingMeter {
  let pending: UsageEvent[] = [];
  const push = (event: UsageEvent): void => {
    if (pending.length >= MAX_PENDING) pending.shift();
    pending.push(event);
  };
  return {
    counted(fetch) {
      return async (url, init) => {
        const service = serviceOf(url);
        if (!service) return fetch(url, init);
        const at = new Date().toISOString();
        try {
          const response = await fetch(url, init);
          push({ service, at, status: response.status, ...limitHeaders(response.headers) });
          return response;
        } catch (error) {
          // Um pedido que a própria pessoa cancelou não é falha do serviço.
          if (!(init?.signal?.aborted ?? false)) push({ service, at, failed: true });
          throw error;
        }
      };
    },
    count(service, outcome) {
      push({ service, at: new Date().toISOString(), ...outcome });
    },
    drain() {
      const out = pending;
      pending = [];
      return out;
    },
    onBattery() {
      try {
        return powerMonitor.isOnBatteryPower();
      } catch {
        return false;
      }
    },
  };
}
