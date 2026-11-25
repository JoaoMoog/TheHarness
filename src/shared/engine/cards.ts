import type { CardPreview, HarnessApi, Snapshot } from '../api';
import type { Task } from '../domain';
import { cardFieldsOf, cardPreviewOf, cardProjects } from '../rules/cards';
import { variableValue } from '../rules/variables';
import { applyCards } from '../state/cards';
import * as connected from '../state/connected';
import type { ChangeContext } from '../state/transitions';
import { t } from '../textos';
import { CardRefusedError, ConnectError, NotAvailableError } from './services';
import type { AzureService, CardTarget, CreatedCard, Services } from './services';

/**
 * The person's cards: read from Azure DevOps (every few minutes by the
 * desktop app, or when the person asks) and kept as tasks; and a task's card,
 * created with one click. Nothing is written to Azure but that card.
 */

export interface CardsHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** Cards that just arrived, as tasks: Automático reads their code when it is on. */
  arrived(taskIds: string[]): void;
  /** Resolves when what was changed so far is on the disk: a card creation is written down before Azure is asked. */
  kept(): Promise<void>;
}

/** Problems that are the Azure connection's: Conexões shows them, with what to do. */
const CONNECTION_PROBLEMS: ReadonlySet<ConnectError['kind']> = new Set(['token-invalid', 'no-access', 'az-login-failed', 'az-missing']);

/** Said when a card is already on another task. */
export class CardTakenError extends Error {
  constructor(readonly title: string) {
    super(`card already on "${title}"`);
    this.name = 'CardTakenError';
  }
}

export type CardActions = Pick<HarnessApi, 'refreshCards' | 'previewCard' | 'createCard' | 'linkCard'>;

export function cardActions(host: CardsHost): CardActions {
  const { read, write, services } = host;
  /** One reading at a time: a second ask waits for the one under way. */
  let reading: Promise<void> | null = null;
  /** One creation per task at a time: a second click waits for the first. */
  const creating = new Map<string, Promise<void>>();

  const need = (): AzureService => {
    if (!services.azure) throw new NotAvailableError('cards');
    return services.azure;
  };
  const changeTask = (taskId: string, change: (task: Task) => Task): void => {
    const snapshot = read();
    write({ ...snapshot, tasks: snapshot.tasks.map((task) => (task.id === taskId ? change(task) : task)) });
  };

  /** A problem that is the connection's shows on it. */
  function connectionProblem(error: unknown): void {
    if (!(error instanceof ConnectError) || !CONNECTION_PROBLEMS.has(error.kind)) return;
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

  /** Where a task's card goes: the organization, the system's project and board, and who it is for. */
  function whereOf(taskId: string): { org: string; project: string; board: string; task: Task; account?: string } {
    const snapshot = read();
    const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
    if (!task) throw new Error(`Unknown task "${taskId}".`);
    const system = snapshot.systems.find((candidate) => candidate.id === task.systemId);
    const org = variableValue(snapshot.variables, 'AZURE_DEVOPS_ORG');
    if (!system || !org || !snapshot.features.cardsCreate) throw new NotAvailableError('createCard');
    const account = connected.connectionOf(snapshot, 'azure')?.account;
    return { org, project: system.cards.azureProject, board: system.cards.board, task, ...(account ? { account } : {}) };
  }

  /** The created (or found) card goes on the task, which stops waiting for it. */
  function link(taskId: string, card: CreatedCard, type: string): void {
    const now = host.context().now;
    changeTask(taskId, (task) => {
      const { cardCreation: _done, ...rest } = task;
      return {
        ...rest,
        cardId: card.id,
        card: { url: card.url, state: card.state, category: card.category, type, rev: card.rev },
        lastActivityAt: now,
        history: [{ at: now, text: t.cardBlock.created(card.id) }, ...task.history],
      };
    });
  }

  const forgetCreation = (taskId: string): void =>
    changeTask(taskId, (task) => {
      const { cardCreation: _gone, ...rest } = task;
      return rest;
    });

  /**
   * A creation that may have happened (the network fell, the app closed): the
   * card is looked for, and linked when it is there. Not there: the creation
   * is forgotten, and "Criar card" can be clicked again. `false` when Azure
   * could not even be asked: it is looked for again later.
   */
  async function settleCreation(taskId: string): Promise<boolean> {
    const azure = need();
    const snapshot = read();
    const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
    const org = variableValue(snapshot.variables, 'AZURE_DEVOPS_ORG');
    if (!task?.cardCreation || task.cardId !== undefined || !org) return true;
    const { project, title } = task.cardCreation;
    let ids: number[];
    try {
      ids = await azure.findCreated(org, project, title);
    } catch {
      return false;
    }
    const taken = new Set(read().tasks.flatMap((candidate) => (candidate.cardId === undefined ? [] : [candidate.cardId])));
    const found = ids.find((id) => !taken.has(id));
    if (found === undefined) {
      forgetCreation(taskId);
      return true;
    }
    const card = await azure.card(org, found);
    link(taskId, { id: card.id, rev: card.rev, url: card.url, state: card.state, category: card.category }, card.type);
    return true;
  }

  async function readCards(): Promise<void> {
    const azure = need();
    const snapshot = read();
    const org = variableValue(snapshot.variables, 'AZURE_DEVOPS_ORG');
    const projects = cardProjects(snapshot);
    if (!snapshot.features.cards || !org || projects.length === 0) return;

    // A creation cut short last time is settled first, so its card is not brought in as a stranger.
    for (const task of snapshot.tasks.filter((candidate) => candidate.cardCreation && candidate.cardId === undefined)) await settleCreation(task.id);

    let cards;
    try {
      cards = await azure.myCards(org, projects);
    } catch (error) {
      connectionProblem(error);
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

  async function targetOf(org: string, project: string, board: string): Promise<CardTarget> {
    try {
      return await need().cardTarget(org, project, board);
    } catch (error) {
      connectionProblem(error);
      throw error;
    }
  }

  async function create(taskId: string): Promise<void> {
    const azure = need();
    const { org, project, board, task, account } = whereOf(taskId);
    if (task.cardId !== undefined) return;
    // Cut short before: look for it first, so it is never made twice.
    if (task.cardCreation) {
      if (!(await settleCreation(taskId))) throw new ConnectError('offline');
      if (read().tasks.find((candidate) => candidate.id === taskId)?.cardId !== undefined) return;
    }
    const target = await targetOf(org, project, board);
    const fields = cardFieldsOf(task, target, account);
    // Azure says first whether it would take it; nothing is created by this.
    await azure.createCard(org, project, target.type, fields, { validateOnly: true });

    // Written down before Azure is asked: a creation cut short is looked for, never made twice.
    changeTask(taskId, (current) => ({ ...current, cardCreation: { startedAt: host.context().now, project, title: task.title } }));
    await host.kept();
    let created;
    try {
      created = await azure.createCard(org, project, target.type, fields);
    } catch (error) {
      if (error instanceof CardRefusedError) {
        forgetCreation(taskId);
        throw error;
      }
      // It may have been created: it is looked for now, and again at the next reading if Azure cannot be asked.
      if (await settleCreation(taskId).catch(() => false)) {
        if (read().tasks.find((candidate) => candidate.id === taskId)?.cardId !== undefined) return;
      }
      connectionProblem(error);
      throw error;
    }
    link(taskId, created, target.type);
  }

  return {
    refreshCards() {
      reading ??= readCards().finally(() => {
        reading = null;
      });
      return reading;
    },

    async previewCard(taskId): Promise<CardPreview> {
      // Without Azure, there is no card to show.
      need();
      const { org, project, board, task, account } = whereOf(taskId);
      const target = await targetOf(org, project, board);
      return cardPreviewOf(task, target, account, { project, board });
    },

    createCard(taskId) {
      let running = creating.get(taskId);
      if (!running) {
        running = create(taskId).finally(() => creating.delete(taskId));
        creating.set(taskId, running);
      }
      return running;
    },

    async linkCard(taskId, cardId) {
      const azure = need();
      const snapshot = read();
      const org = variableValue(snapshot.variables, 'AZURE_DEVOPS_ORG');
      if (!org) throw new NotAvailableError('linkCard');
      const other = snapshot.tasks.find((task) => task.cardId === cardId && task.id !== taskId);
      if (other) throw new CardTakenError(other.title);
      const card = await azure.card(org, cardId);
      // From now on the task follows the card: what Azure says comes in, as for any card.
      changeTask(taskId, (task) => {
        const { card: _none, cardCreation: _gone, ...rest } = task;
        return { ...rest, cardId };
      });
      write(applyCards(read(), [card], host.context(), { quiet: true }).snapshot);
    },
  };
}
