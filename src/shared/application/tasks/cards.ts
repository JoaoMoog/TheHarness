import type { CardPreview, MaestroApi, Snapshot } from '../../contracts/api';
import type { Task } from '../../domain/model';
import { cardFieldsOf, cardPreviewOf, cardProjects, cardTypeFor, projectOfCard } from '../../domain/tasks/cards';
import { boardFieldsOf } from '../../domain/tasks/board-pattern';
import { cardBack, removeTask } from '../../domain/tasks/card-required';
import { cardTypesIn } from './card-types';
import { variableValue } from '../../domain/connections/variables';
import { applyCards } from '../../domain/tasks/cards-state';
import * as connected from '../../domain/connections/connected-state';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import { CardRefusedError, ConnectError, NotAvailableError } from '../ports';
import type { AzureService, CardTarget, CreatedCard, Services } from '../ports';

/**
 * Os cards da pessoa: lidos do Azure DevOps (a cada poucos minutos pelo app de
 * computador, ou quando a pessoa pede) e guardados como tarefas; e o card de
 * uma tarefa, criado com um clique. Nada é escrito no Azure além desse card.
 */

export interface CardsHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** Cards que acabaram de chegar, como tarefas: o Automático lê o código deles quando está ligado. */
  arrived(taskIds: string[]): void;
  /** Resolve quando o que mudou até agora está no disco: a criação de um card é anotada antes de o Azure ser chamado. */
  kept(): Promise<void>;
}

/** Problemas que são da conexão com o Azure: Conexões os mostra, com o que fazer. */
const CONNECTION_PROBLEMS: ReadonlySet<ConnectError['kind']> = new Set(['token-invalid', 'no-access', 'az-login-failed', 'az-missing']);

/** Dito quando um card já está em outra tarefa. */
export class CardTakenError extends Error {
  constructor(readonly title: string) {
    super(`card already on "${title}"`);
    this.name = 'CardTakenError';
  }
}

export type CardActions = Pick<MaestroApi, 'refreshCards' | 'previewCard' | 'createCard' | 'linkCard' | 'deleteTask'>;

export function cardActions(host: CardsHost): CardActions {
  const { read, write, services } = host;
  /** Uma leitura de cada vez: um segundo pedido espera a que está em andamento. */
  let reading: Promise<void> | null = null;
  /** Uma criação por tarefa de cada vez: um segundo clique espera o primeiro. */
  const creating = new Map<string, Promise<void>>();

  const need = (): AzureService => {
    if (!services.azure) throw new NotAvailableError('cards');
    return services.azure;
  };
  const changeTask = (taskId: string, change: (task: Task) => Task): void => {
    const snapshot = read();
    write({ ...snapshot, tasks: snapshot.tasks.map((task) => (task.id === taskId ? change(task) : task)) });
  };

  /** Um problema que é da conexão aparece nela. */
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

  /** Para onde vai o card de uma tarefa: a organização, o projeto e o quadro do sistema, e para quem ele é. */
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

  /** O card criado (ou encontrado) vai para a tarefa, que para de esperar por ele. */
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
   * Uma criação que pode ter acontecido (a rede caiu, o app fechou): o card é
   * procurado, e ligado à tarefa quando está lá. Não está: a criação é
   * esquecida, e dá para clicar em "Criar card" de novo. `false` quando nem deu
   * para perguntar ao Azure: ele é procurado de novo mais tarde.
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

    // Uma criação interrompida da última vez é resolvida antes, para que o card dela não entre como um estranho.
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
    // A primeira leitura traz os cards em silêncio: um quadro inteiro não "chega" de uma vez.
    const quiet = !connected.connectionOf(latest, 'azure')?.cardsReadAt;
    const applied = applyCards(latest, cards, context, { quiet });
    // Uma leitura que deu certo diz que a conexão funciona, e quando os cards foram lidos.
    const azureNow = connected.connectionOf(applied.snapshot, 'azure');
    write(connected.patchConnection(applied.snapshot, 'azure', { status: azureNow?.status ?? 'connected', checkedAt: context.now, cardsReadAt: context.now }));
    if (applied.arrived.length > 0) host.arrived(applied.arrived);

    // As Iniciativas e os Épicos do board, de todas as colunas (18/12): a árvore de Tarefas mostra todos, não só os
    // que ficam acima das tarefas da pessoa. Sem resposta, fica o que se sabia; os cards da pessoa já entraram.
    if (azure.boardCards) {
      const found = await azure.boardCards(org, projects).catch(() => undefined);
      if (found) write({ ...read(), boardCards: { checkedAt: host.context().now, cards: found } });
    }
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
    // Interrompida antes: procura primeiro, para nunca criar duas vezes.
    if (task.cardCreation) {
      if (!(await settleCreation(taskId))) throw new ConnectError('offline');
      if (read().tasks.find((candidate) => candidate.id === taskId)?.cardId !== undefined) return;
    }
    const target = await targetOf(org, project, board);
    // O tipo que a IA escolheu (Bug, Feature...), quando o processo do projeto o tem; senão, o padrão do time.
    const type = cardTypeFor(task, target, await cardTypesIn(read(), services, project));
    const base = cardFieldsOf(task, target, account, type.fields);
    // O padrão do board (a sprint de agora e os campos que o time sempre preenche); sem ele, o card vai como antes.
    const pattern = await azure.boardPattern?.(org, project, board, AbortSignal.timeout(10_000)).catch(() => undefined);
    const fields = [...base, ...boardFieldsOf({}, pattern, type.fields, base)];
    // O Azure diz antes se aceitaria; isto não cria nada.
    await azure.createCard(org, project, type.name, fields, { validateOnly: true });

    // Anotado antes de o Azure ser chamado: uma criação interrompida é procurada, nunca feita duas vezes.
    changeTask(taskId, (current) => ({ ...current, cardCreation: { startedAt: host.context().now, project, title: task.title } }));
    await host.kept();
    let created;
    try {
      created = await azure.createCard(org, project, type.name, fields);
    } catch (error) {
      if (error instanceof CardRefusedError) {
        forgetCreation(taskId);
        throw error;
      }
      // Pode ter sido criado: é procurado agora, e de novo na próxima leitura se não der para perguntar ao Azure.
      if (await settleCreation(taskId).catch(() => false)) {
        if (read().tasks.find((candidate) => candidate.id === taskId)?.cardId !== undefined) return;
      }
      connectionProblem(error);
      throw error;
    }
    link(taskId, created, type.name);
  }

  return {
    refreshCards() {
      reading ??= readCards().finally(() => {
        reading = null;
      });
      return reading;
    },

    async previewCard(taskId): Promise<CardPreview> {
      // Sem o Azure, não há card para mostrar.
      need();
      const { org, project, board, task, account } = whereOf(taskId);
      const target = await targetOf(org, project, board);
      return cardPreviewOf(task, target, account, { project, board }, cardTypeFor(task, target, await cardTypesIn(read(), services, project)));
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
      // Daqui em diante a tarefa segue o card: o que o Azure diz entra, como em qualquer card.
      changeTask(taskId, (task) => {
        const { card: _none, cardCreation: _gone, ...rest } = task;
        return { ...rest, cardId };
      });
      write(applyCards(cardBack(read(), cardId), [card], host.context(), { quiet: true }).snapshot);
    },

    async deleteTask(taskId, how) {
      const snapshot = read();
      const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
      if (!task) return;
      // Esperando uma criação do card: excluir agora deixaria um card sem tarefa no Azure.
      if (task.cardCreation && task.cardId === undefined) throw new Error(t.deleteTask.creating);
      if (how === 'azure' && task.cardId !== undefined) {
        const azure = need();
        const org = variableValue(snapshot.variables, 'AZURE_DEVOPS_ORG');
        const project = task.card ? projectOfCard(task.card.url) : undefined;
        if (!org || !project || !azure.deleteCard) throw new NotAvailableError('deleteCard');
        try {
          await azure.deleteCard(org, project, task.cardId);
        } catch (error) {
          // Já não estava lá (excluído por alguém, ou já na Lixeira): a tarefa sai do mesmo jeito.
          const gone = error instanceof ConnectError && error.kind === 'no-access' && error.detail?.startsWith('404');
          if (!gone) {
            if (error instanceof ConnectError && error.kind === 'no-access') throw new CardRefusedError(t.deleteTask.noPermission);
            connectionProblem(error);
            throw error;
          }
        }
      }
      write(removeTask(read(), taskId, how));
    },
  };
}
