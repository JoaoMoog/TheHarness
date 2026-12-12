import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { DatadogReading } from '../../domain/model';
import { datadogConfig, errorQuery, servicesHealth } from '../../domain/delivery/datadog';
import * as connected from '../../domain/connections/connected-state';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { ConnectError } from '../ports';
import type { Services } from '../ports';

/**
 * Os serviços no Datadog, lidos de tempos em tempos: o estado dos monitores
 * e os erros nos logs da última hora (e da anterior, para dizer se está
 * subindo). Fica só na memória; a Sala mostra, e um monitor em alerta vira
 * erro em produção (`application/delivery/incidents`).
 *
 * Só lê o Datadog: nada muda lá.
 */

export interface DatadogHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
}

export type DatadogActions = Pick<MaestroApi, 'refreshDatadog'> & {
  /** Uma leitura, quando já passou o intervalo. */
  tick(): Promise<void>;
  dispose(): void;
};

/** De quanto em quanto tempo perguntar ao Datadog. */
export const DATADOG_EVERY_MS = 5 * 60_000;
const HOUR_MS = 3_600_000;

/** Se o Datadog está conectado agora. */
export const datadogConnected = (snapshot: Pick<Snapshot, 'connections'>): boolean =>
  snapshot.connections.some((each) => each.id === 'datadog' && each.status === 'connected');

export function datadogActions(host: DatadogHost): DatadogActions {
  const { read, write, services } = host;
  let lookedAt = 0;
  let looking: Promise<void> | null = null;
  let disposed = false;

  async function look(): Promise<void> {
    const datadog = services.datadog;
    if (!datadog || !datadogConnected(read())) return;
    const config = datadogConfig(read().variables);
    const now = new Date(host.context().now);
    const iso = (ms: number): string => new Date(now.getTime() - ms).toISOString();
    try {
      const monitors = await datadog.monitors({ query: config.monitorQuery });
      const query = errorQuery(config.env);
      // Os logs são à parte: sem a permissão de ler logs, os monitores continuam valendo.
      const [errors, errorsBefore] = await Promise.all([
        datadog.errorCounts({ query, from: iso(HOUR_MS), to: now.toISOString() }).catch(() => null),
        datadog.errorCounts({ query, from: iso(2 * HOUR_MS), to: iso(HOUR_MS) }).catch(() => null),
      ]);
      if (disposed) return;
      const reading: DatadogReading = {
        readAt: host.context().now,
        site: config.site,
        ...(config.env ? { env: config.env } : {}),
        services: servicesHealth({ monitors, ...(errors ? { errors, errorsBefore: errorsBefore ?? {} } : {}), only: config.services }),
        logs: errors ? 'ok' : 'no-access',
      };
      write({ ...read(), datadog: reading });
    } catch (error) {
      if (disposed) return;
      const said = String((error as Error)?.message ?? error).slice(0, 300);
      const before = read().datadog;
      write({ ...read(), datadog: { ...(before ?? { site: config.site, services: [], logs: 'ok', readAt: host.context().now }), problem: said } });
      // O token venceu ou foi tirado: o cartão do Datadog pede a pessoa de novo. Uma rede que vai e volta, não.
      if (error instanceof ConnectError && error.kind.startsWith('datadog-')) {
        const current = connected.connectionOf(read(), 'datadog');
        write(connected.patchConnection(read(), 'datadog', { status: 'attention', account: current?.account, detail: current?.detail ?? '', problem: { kind: error.kind, detail: error.detail } }));
      }
      throw error;
    }
  }

  function run(): Promise<void> {
    lookedAt = Date.now();
    looking ??= look().finally(() => {
      looking = null;
    });
    return looking;
  }

  return {
    async tick() {
      if (looking) return looking.catch(() => undefined);
      if (Date.now() - lookedAt < DATADOG_EVERY_MS - 5_000) return;
      await run().catch(() => undefined);
    },

    async refreshDatadog() {
      if (!services.datadog || !datadogConnected(read())) return;
      await run();
    },

    dispose() {
      disposed = true;
    },
  };
}
