import type { MaestroApi, Snapshot } from '../../contracts/api';
import { costConfig, costJumps, costPeriod, jumpKey, readCostGroups } from '../../domain/delivery/aws-cost';
import { addAlerts } from '../../domain/control/alerts';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { redactSecrets } from '../../kernel/redact';
import { t } from '../../presentation/textos';
import { NotAvailableError } from '../ports';
import type { Services } from '../ports';

/**
 * O custo da AWS por sistema (`domain/delivery/aws-cost`): o Cost Explorer é
 * lido no máximo a cada seis horas (cada pedido custa US$ 0,01 na conta da
 * AWS), e "Ler agora" no máximo a cada poucos minutos. Um aumento depois de
 * uma Subida vira aviso na caixa. Só lê: nada muda na AWS.
 */

export interface AwsCostHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
}

export type AwsCostActions = Pick<MaestroApi, 'refreshAwsCost'> & {
  tick(): Promise<void>;
};

/** De quanto em quanto tempo o app lê sozinho. */
export const COST_EVERY_MS = 6 * 3_600_000;
/** "Ler agora" não lê de novo antes disto. */
const COST_AGAIN_MS = 5 * 60_000;

export function awsCostActions(host: AwsCostHost): AwsCostActions {
  const { read, write, services } = host;
  let reading: Promise<void> | null = null;

  const age = (): number => {
    const at = read().awsCost?.at;
    return at ? new Date(host.context().now).getTime() - new Date(at).getTime() : Number.POSITIVE_INFINITY;
  };

  async function readNow(): Promise<void> {
    const aws = services.health;
    const { tagKey, alertPercent } = costConfig(read().variables);
    if (!aws?.costs || !aws.available() || !tagKey) return;
    const now = new Date(host.context().now);
    const { start, end } = costPeriod(now);
    try {
      const answer = await aws.costs({ tagKey, start, end });
      const reading = { at: host.context().now, tagKey, unit: answer.unit, days: readCostGroups(answer.results, tagKey) };
      let next: Snapshot = { ...read(), awsCost: reading };
      const jumps = costJumps(reading, next, alertPercent, now);
      if (jumps.length > 0) {
        next = addAlerts(
          next,
          jumps.map((jump) => ({
            key: jumpKey(jump),
            group: 'health' as const,
            title: t.awsCost.alertTitle(jump.system?.name ?? (jump.tag || t.awsCost.noTag), jump.percent),
            body: t.awsCost.alertBody(jump.release.name, jump.since),
            tone: 'warn' as const,
            target: { kind: 'release' as const, releaseId: jump.release.id },
          })),
          host.context(),
        );
      }
      write(next);
    } catch (error) {
      // O que se sabia fica, com o que a AWS disse (sem chave nenhuma).
      const problem = redactSecrets(String((error as Error)?.message ?? error)).slice(0, 300);
      const known = read().awsCost;
      write({ ...read(), awsCost: { at: host.context().now, tagKey, unit: known?.unit ?? 'USD', days: known?.tagKey === tagKey ? known.days : [], problem } });
    }
  }

  function start(): Promise<void> {
    if (!reading) {
      reading = readNow().finally(() => {
        reading = null;
      });
    }
    return reading;
  }

  return {
    async tick() {
      if (age() < COST_EVERY_MS) return;
      await start();
    },

    async refreshAwsCost() {
      const aws = services.health;
      if (!aws?.costs || !aws.available()) throw new NotAvailableError('refreshAwsCost');
      if (age() < COST_AGAIN_MS && read().awsCost?.tagKey === costConfig(read().variables).tagKey && !read().awsCost?.problem) return;
      await start();
    },
  };
}
