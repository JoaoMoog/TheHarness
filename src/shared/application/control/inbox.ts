import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { AlertDraft } from '../../domain/control/alerts';
import { addAlerts, isMuted, markAlertUnread, markAlertsRead, muteAlertGroup } from '../../domain/control/alerts';
import type { DoneEntry } from '../../domain/control/done';
import { canUndo, changeDone } from '../../domain/control/done';
import { withBoard } from '../../domain/tasks/board-state';
import { changeTask } from '../../domain/connections/connected-state';
import { variableValue } from '../../domain/connections/variables';
import * as change from '../../domain/tasks/transitions';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import type { Services } from '../ports';

/**
 * A caixa de avisos e "O que o Maestro fez por você", do lado do motor: marcar
 * como lido, silenciar um grupo, guardar um aviso do Windows e desfazer o que
 * um agente fez. As regras moram em `domain/control/alerts` e `domain/control/done`.
 */

export interface InboxHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** Volta para a Caixa de entrada uma tarefa que o Automático criou (`application/tasks/auto`). */
  undoTask?(taskId: string): Promise<void>;
  /** O que espera para ir aos cards vai agora (o card que volta de estado). */
  sendToCards?(): void;
}

export type InboxActions = Pick<MaestroApi, 'markAlertsRead' | 'markAlertUnread' | 'muteAlertGroup' | 'undoDone'> & {
  /**
   * Guarda um aviso que o app de computador vai mostrar no Windows. Devolve se
   * ele deve mesmo aparecer lá: um grupo silenciado fica só na caixa.
   */
  recordAlert(draft: AlertDraft): boolean;
};

export function inboxActions(host: InboxHost): InboxActions {
  const { read, write, services } = host;

  async function undo(entry: DoneEntry): Promise<void> {
    const plan = entry.undo!;
    const snapshot = read();
    const org = variableValue(snapshot.variables, 'AZURE_DEVOPS_ORG');
    const azure = services.azure;
    switch (plan.kind) {
      case 'abandon-pr':
        if (!azure?.abandonPullRequest || !org) throw new Error(t.done.offline);
        await azure.abandonPullRequest(org, plan.project, plan.repository, plan.pullRequestId);
        return;
      case 'cancel-run': {
        const run = snapshot.runs.find((candidate) => candidate.id === plan.runId);
        const pipeline = snapshot.pipelines.find((candidate) => candidate.id === run?.pipelineId);
        if (!azure?.cancelRun || !org || !run || !pipeline || run.azureRunId === undefined) throw new Error(t.done.offline);
        await azure.cancelRun(org, pipeline.azureProject, run.azureRunId);
        return;
      }
      case 'delete-comment':
        if (!azure?.deleteComment || !org) throw new Error(t.done.offline);
        await azure.deleteComment(org, plan.project, plan.cardId, plan.commentId);
        return;
      case 'card-move':
        // Como o "Desfazer" de quando a tarefa começa: o card volta pelo mesmo caminho que o fez andar.
        write(
          changeTask(snapshot, plan.taskId, (task) =>
            withBoard(task, ({ moved: _undone, ...rest }) => ({ ...rest, move: { why: 'undo', from: plan.to, state: plan.from, at: host.context().now } })),
          ),
        );
        host.sendToCards?.();
        return;
      case 'card-message': {
        let next = snapshot;
        if (plan.pendingId && next.pending.some((item) => item.id === plan.pendingId)) next = change.removePending(next, plan.pendingId);
        const lines = new Set(plan.acceptance);
        write(changeTask(next, plan.taskId, (task) => ({ ...task, acceptance: task.acceptance.filter((line) => !lines.has(line)) })));
        return;
      }
      case 'remove-task':
        if (!host.undoTask) throw new Error(t.done.offline);
        await host.undoTask(plan.taskId);
        return;
      case 'discard-request':
        write(change.discardInboxItem(snapshot, plan.inboxId));
        return;
      case 'stopped-note':
        write(changeTask(snapshot, plan.taskId, (task) => (task.stoppedAt?.at === plan.at ? (({ stoppedAt: _gone, ...rest }) => rest)(task) : task)));
        return;
    }
  }

  return {
    async markAlertsRead(ids) {
      write(markAlertsRead(read(), ids, host.context().now));
    },
    async markAlertUnread(id) {
      write(markAlertUnread(read(), id));
    },
    async muteAlertGroup(group, muted) {
      write(muteAlertGroup(read(), group, muted, host.context().now));
    },
    recordAlert(draft) {
      write(addAlerts(read(), [{ ...draft, system: true }], host.context()));
      return !isMuted(read().settings, draft.group);
    },
    async undoDone(id) {
      const entry = (read().doneForYou ?? []).find((candidate) => candidate.id === id);
      if (!entry || !canUndo(entry, read())) return;
      try {
        await undo(entry);
        write(changeDone(read(), id, ({ undoProblem: _gone, ...rest }) => ({ ...rest, undoneAt: host.context().now })));
      } catch (error) {
        const why = String((error as Error)?.message ?? error).slice(0, 300);
        write(changeDone(read(), id, (current) => ({ ...current, undoProblem: why })));
      }
    },
  };
}
