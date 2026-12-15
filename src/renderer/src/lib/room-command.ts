import { useCallback } from 'react';
import type { RoomCommand } from '@shared/domain/control/command';
import type { Snapshot } from '@shared/domain/snapshot';
import { taskRoute } from '@shared/contracts/routes';
import { dayAndTime, clock } from '@shared/presentation/format/dates';
import { closeDialogThen } from '@/components/kit';
import { useApp, useDayLog, useTalk } from '@/lib/app';
import { navigate } from '@/lib/router';
import { t } from '@/textos';

/**
 * Os pedidos escritos ("sobe o #4521 para homologação", "foco 30 min"): o que
 * cada um vai fazer, numa linha, e quem faz. Servem à busca (Ctrl K) e à caixa
 * "Peça ao Maestro" no alto da Sala, que mostram a mesma coisa antes de fazer.
 */

/** O que o pedido vai fazer, numa linha: "Agendar Subida de #4521, hoje 22:00". */
export function commandLabel(command: RoomCommand, snapshot: Pick<Snapshot, 'tasks' | 'pipelines'>, now: Date): string {
  const s = t.search.command;
  const ref = (taskId: string): string => {
    const task = snapshot.tasks.find((each) => each.id === taskId);
    return task ? (task.cardId === undefined ? task.title : `#${task.cardId}`) : taskId;
  };
  switch (command.kind) {
    case 'release':
      return s.release(command.taskIds.map(ref).join(', '), command.scheduledFor ? dayAndTime(command.scheduledFor, now).toLowerCase() : null);
    case 'promote':
      return s.promote(ref(command.taskId), t.environment[command.environment]);
    case 'run':
      return s.run(snapshot.pipelines.find((each) => each.id === command.pipelineId)?.name ?? '');
    case 'checkin':
      return s.checkin;
    case 'capture':
      return s.capture(command.text);
    case 'open':
      return s.open(ref(command.taskId));
    case 'focus':
      return s.focus(command.minutes ?? null);
    case 'log-day':
      return s.logDay;
    case 'daily':
      return s.daily;
    case 'card':
      return s.card(command.text);
  }
}

/**
 * Como o pedido acontece: `confirm`, abre a janela certa já preenchida e a
 * pessoa confirma lá; `open`, só abre algo para ver; `start`, começa na hora
 * (uma conversa, o modo foco), e dá para parar quando quiser.
 */
export type CommandHow = 'confirm' | 'open' | 'start';

export function commandHow(command: RoomCommand): CommandHow {
  switch (command.kind) {
    case 'release':
    case 'promote':
    case 'run':
    case 'capture':
    case 'card':
      return 'confirm';
    case 'open':
    case 'daily':
      return 'open';
    case 'checkin':
    case 'log-day':
    case 'focus':
      return 'start';
  }
}

/**
 * Faz o pedido. Quando ele veio de dentro de uma janela (a busca), a janela
 * fecha antes, para a tela nova pegar o foco. Nada que mude algo lá fora
 * acontece aqui: abre a janela já preenchida, e a pessoa confirma nela.
 */
export function useObey(): (order: RoomCommand, from?: Element | null) => void {
  const { api, snapshot, open, notify } = useApp();
  const talk = useTalk();
  const dayLog = useDayLog();
  return useCallback(
    (order: RoomCommand, from: Element | null = null) => {
      switch (order.kind) {
        case 'release':
          open({ kind: 'schedule-release', taskIds: order.taskIds, ...(order.scheduledFor ? { scheduledFor: order.scheduledFor } : {}) });
          return;
        case 'promote':
          open({ kind: 'promote', taskId: order.taskId, environment: order.environment });
          return;
        case 'run':
          open({ kind: 'run', pipelineId: order.pipelineId });
          return;
        case 'capture':
          open({ kind: 'capture', pasted: order.text });
          return;
        case 'checkin':
          closeDialogThen(from, talk);
          return;
        case 'log-day':
          closeDialogThen(from, dayLog);
          return;
        case 'daily':
          open({ kind: 'daily' });
          return;
        case 'card':
          open({ kind: 'spoken-card', text: order.text });
          return;
        case 'focus':
          closeDialogThen(from, () =>
            void api.startFocusMode(order.minutes).then(() => {
              const until = api.getSnapshot().focusMode?.until;
              if (until) notify(t.focusMode.started(clock(new Date(until))));
            }),
          );
          return;
        case 'open': {
          const task = snapshot.tasks.find((each) => each.id === order.taskId);
          if (task) closeDialogThen(from, () => navigate(taskRoute(task)));
          return;
        }
      }
    },
    [api, snapshot.tasks, open, notify, talk, dayLog],
  );
}
