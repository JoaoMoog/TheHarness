import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { WatchedCard } from '../../domain/model';
import {
  cardsToWatch,
  clearWaitingOn,
  markDueWarned,
  nudgeCopied,
  seenWaitingMove,
  setWaitingOn,
  watchedCardFailed,
  watchedCardRead,
} from '../../domain/tasks/follow-up';
import { FOCUS_MINUTES, dismissFocusSummary, endFocusMode, focusCalendar, startFocusMode } from '../../domain/control/focus-mode';
import { variableValue } from '../../domain/connections/variables';
import { connectionOf } from '../../domain/connections/connected-state';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import { ConnectError, isAbort } from '../ports';
import type { Services } from '../ports';

/**
 * Parado e prazos, e o modo foco: marcar quem a tarefa espera (lendo o card de
 * outro time no Azure), vigiar esse card, anotar a cobrança e o aviso de prazo,
 * e o bloco de foco, com o calendário quando ele está conectado.
 */

export interface FollowUpHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
}

export type FollowUpActions = Pick<
  MaestroApi,
  | 'setWaitingOn'
  | 'clearWaitingOn'
  | 'seenWaitingMove'
  | 'nudgeCopied'
  | 'refreshWaitingCards'
  | 'dueWarned'
  | 'startFocusMode'
  | 'endFocusMode'
  | 'dismissFocusSummary'
>;

/** Uma recusa que a tela mostra como está: a mensagem depois de "waiting refused: " já é para a pessoa. */
export class WaitingRefused extends Error {
  constructor(readonly said: string) {
    super(`waiting refused: ${said}`);
    this.name = 'WaitingRefused';
  }
}

/** O número de um card: "5120", "#5120" ou o endereço dele no Azure DevOps. */
export function cardNumberOf(text: string): number | undefined {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  const fromUrl = /_workitems\/edit\/(\d+)/i.exec(trimmed)?.[1] ?? /[?&]workitem=(\d+)/i.exec(trimmed)?.[1];
  const plain = /^#?(\d+)$/.exec(trimmed)?.[1];
  const id = Number(fromUrl ?? plain);
  return Number.isInteger(id) && id > 0 ? id : undefined;
}

/** Por que a leitura do card não deu, em palavras simples. */
function cardProblem(error: unknown): string {
  if (error instanceof ConnectError) {
    if (error.kind === 'offline') return t.followUp.dialog.cardFailed('sem conexão com o Azure DevOps agora.');
    if (/404/.test(error.detail ?? '')) return t.followUp.dialog.cardFailed('esse card não existe, ou você não tem acesso a ele.');
  }
  const message = String((error as Error)?.message ?? error);
  if (/404|not ?found|does not exist/i.test(message)) return t.followUp.dialog.cardFailed('esse card não existe, ou você não tem acesso a ele.');
  return t.followUp.dialog.cardFailed('o Azure DevOps não respondeu como esperado.');
}

export function followUpActions(host: FollowUpHost): FollowUpActions {
  const { read, write, services } = host;
  const now = (): Date => new Date(host.context().now);
  let watching: Promise<void> | null = null;

  const azureOrg = (): string | undefined => {
    const snapshot = read();
    const connected = connectionOf(snapshot, 'azure')?.status === 'connected';
    return connected && services.azure ? variableValue(snapshot.variables, 'AZURE_DEVOPS_ORG') : undefined;
  };

  async function readCard(cardText: string): Promise<WatchedCard> {
    const id = cardNumberOf(cardText);
    if (id === undefined) throw new WaitingRefused(t.followUp.dialog.badCard);
    const org = azureOrg();
    if (!org || !services.azure) throw new WaitingRefused(t.followUp.dialog.cardNotConnected);
    try {
      const card = await services.azure.card(org, id);
      return {
        id: card.id,
        project: card.project,
        type: card.type,
        title: card.title,
        url: card.url,
        state: card.state,
        category: card.category,
        ...(card.assignedTo ? { assignedTo: card.assignedTo } : {}),
        checkedAt: host.context().now,
      };
    } catch (error) {
      throw new WaitingRefused(cardProblem(error));
    }
  }

  async function watch(): Promise<void> {
    const org = azureOrg();
    const azure = services.azure;
    if (!org || !azure) return;
    for (const task of cardsToWatch(read(), now())) {
      const card = task.waitingOn?.card;
      if (!card) continue;
      try {
        const found = await azure.card(org, card.id);
        // A tarefa pode ter sido destravada, ou passado a esperar outro card, enquanto o Azure respondia.
        if (read().tasks.find((each) => each.id === task.id)?.waitingOn?.card?.id !== card.id) continue;
        write(
          watchedCardRead(read(), task.id, { title: found.title, state: found.state, category: found.category, ...(found.assignedTo ? { assignedTo: found.assignedTo } : {}) }, host.context()),
        );
      } catch (error) {
        if (isAbort(error)) return;
        if (read().tasks.find((each) => each.id === task.id)?.waitingOn?.card?.id !== card.id) continue;
        write(watchedCardFailed(read(), task.id, cardProblem(error).replace(/^Não deu para ler o card: /, ''), host.context()));
      }
    }
  }

  /** O bloco no calendário, quando ele está conectado e o serviço sabe marcar. Nunca segura o foco: ele já começou. */
  async function markCalendar(start: string, end: string): Promise<void> {
    const snapshot = read();
    const calendar = services.calendar;
    const linked = connectionOf(snapshot, 'calendar')?.status === 'connected';
    if (!calendar?.blockTime || !linked) return;
    const f = t.focusMode.calendar;
    try {
      const { id } = await calendar.blockTime({ start, end, subject: f.subject, body: f.body, signal: AbortSignal.timeout(30_000) });
      // O foco pode ter sido trocado enquanto o calendário respondia: o bloco fica só se ainda é o mesmo.
      if (read().focusMode?.startedAt === start) write(focusCalendar(read(), { eventId: id }));
    } catch (error) {
      const why = error instanceof ConnectError && error.kind === 'm365-no-calendar' ? f.noPermission : error instanceof ConnectError && error.kind === 'm365-login-again' ? 'entre de novo no calendário, em Conexões.' : 'o calendário não respondeu.';
      if (read().focusMode?.startedAt === start) write(focusCalendar(read(), { problem: why }));
    }
  }

  return {
    async setWaitingOn(taskId, input) {
      const card = input.card?.trim() ? await readCard(input.card) : undefined;
      const who = input.who?.trim() || card?.assignedTo || card?.project;
      if (!who) throw new WaitingRefused(t.followUp.dialog.needWho);
      write(setWaitingOn(read(), taskId, { who, ...(input.what ? { what: input.what } : {}), ...(card ? { card } : {}) }, host.context()));
    },
    async clearWaitingOn(taskId) {
      write(clearWaitingOn(read(), taskId, host.context()));
    },
    async seenWaitingMove(taskId) {
      write(seenWaitingMove(read(), taskId));
    },
    async nudgeCopied(taskId) {
      write(nudgeCopied(read(), taskId, host.context()));
    },
    refreshWaitingCards() {
      watching ??= watch().finally(() => {
        watching = null;
      });
      return watching;
    },
    async dueWarned(taskIds) {
      write(markDueWarned(read(), taskIds, now()));
    },

    async startFocusMode(minutes = FOCUS_MINUTES) {
      const before = read().focusMode;
      write(startFocusMode(read(), minutes, now()));
      const mode = read().focusMode;
      // Um bloco que já estava no calendário é encurtado: o novo vale daqui.
      if (before?.calendar?.eventId && !before.endedAt && services.calendar?.endBlock) {
        void services.calendar.endBlock({ id: before.calendar.eventId, end: host.context().now }).catch(() => undefined);
      }
      if (mode) void markCalendar(mode.startedAt, mode.until);
    },
    async endFocusMode() {
      const before = read().focusMode;
      write(endFocusMode(read(), now()));
      const after = read().focusMode;
      // Terminou antes da hora: o bloco no calendário acaba agora também.
      const id = before?.calendar?.eventId;
      if (id && after?.endedAt && after.endedAt < before.until && services.calendar?.endBlock) {
        await services.calendar.endBlock({ id, end: after.endedAt }).catch(() => undefined);
      }
    },
    async dismissFocusSummary() {
      write(dismissFocusSummary(read()));
    },
  };
}
