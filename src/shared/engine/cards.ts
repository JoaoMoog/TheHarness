import type { HarnessApi, Snapshot } from '../api';
import { cardProjects } from '../rules/cards';
import { variableValue } from '../rules/variables';
import { applyCards } from '../state/cards';
import * as connected from '../state/connected';
import type { ChangeContext } from '../state/transitions';
import { ConnectError, NotAvailableError } from './services';
import type { Services } from './services';

/**
 * The person's cards: read from Azure DevOps (every few minutes by the
 * desktop app, or when the person asks), and kept as tasks. Only reads.
 */

export interface CardsHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** Cards that just arrived, as tasks: Automático reads their code when it is on. */
  arrived(taskIds: string[]): void;
}

/** Problems that are the Azure connection's: Conexões shows them, with what to do. */
const CONNECTION_PROBLEMS: ReadonlySet<ConnectError['kind']> = new Set(['token-invalid', 'no-access', 'az-login-failed', 'az-missing']);

export function cardActions(host: CardsHost): Pick<HarnessApi, 'refreshCards'> {
  const { read, write, services } = host;
  /** One reading at a time: a second ask waits for the one under way. */
  let reading: Promise<void> | null = null;

  async function readCards(): Promise<void> {
    const azure = services.azure;
    if (!azure) throw new NotAvailableError('refreshCards');
    const snapshot = read();
    const org = variableValue(snapshot.variables, 'AZURE_DEVOPS_ORG');
    const projects = cardProjects(snapshot);
    if (!snapshot.features.cards || !org || projects.length === 0) return;

    let cards;
    try {
      cards = await azure.myCards(org, projects);
    } catch (error) {
      if (error instanceof ConnectError && CONNECTION_PROBLEMS.has(error.kind)) {
        const current = connected.connectionOf(read(), 'azure');
        write(
          connected.patchConnection(read(), 'azure', {
            status: 'attention',
            account: current?.account,
            detail: current?.detail ?? '',
            problem: { kind: error.kind, detail: error.detail },
          }),
        );
      }
      throw error;
    }

    const latest = read();
    const context = host.context();
    // The first reading brings the cards in quietly: a whole board does not "arrive" at once.
    const quiet = !connected.connectionOf(latest, 'azure')?.cardsReadAt;
    const applied = applyCards(latest, cards, context, { quiet });
    // A reading that worked says the connection works, and when the cards were read.
    const azureNow = connected.connectionOf(applied.snapshot, 'azure');
    write(connected.patchConnection(applied.snapshot, 'azure', { status: azureNow?.status ?? 'connected', checkedAt: context.now, cardsReadAt: context.now }));
    if (applied.arrived.length > 0) host.arrived(applied.arrived);
  }

  return {
    refreshCards() {
      reading ??= readCards().finally(() => {
        reading = null;
      });
      return reading;
    },
  };
}
