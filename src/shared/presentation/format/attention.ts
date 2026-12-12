import type { Snapshot } from '../../domain/snapshot';
import type { AttentionItem } from '../../domain/tasks/overview';
import { parseLocalDate } from '../../kernel/time';
import { dayAndTime, whenWas } from './dates';
import { t } from '../textos';

/**
 * O que um alerta da Sala diz em palavras: de quem é e o motivo. A faixa de
 * alertas, as etiquetas do quadro e a caixa de avisos leem daqui, para dizerem
 * a mesma coisa do mesmo jeito.
 */
export interface AttentionText {
  title: string;
  reason: string;
  /** A tarefa de que o alerta fala, quando é de uma tarefa. */
  taskId?: string;
}

export function attentionText(item: AttentionItem, snapshot: Pick<Snapshot, 'pipelines' | 'runs' | 'tasks'>, now: Date): AttentionText | null {
  const a = t.overview.attention;
  if (item.kind === 'pipeline-failed') {
    const pipeline = snapshot.pipelines.find((candidate) => candidate.id === item.pipelineId);
    const failure = snapshot.runs.find((run) => run.id === item.runId)?.failure;
    // O que a IA leu no log, quando já leu: a pessoa sabe o que quebrou sem abrir o Azure.
    const reason =
      failure?.status === 'done' && failure.summary ? a.pipelineFailedBecause(failure.summary) : failure?.status === 'running' ? a.pipelineFailedReading : a.pipelineFailed;
    return pipeline ? { title: pipeline.name, reason } : null;
  }
  if (item.kind === 'environment-drift') return { title: item.repository, reason: a.drift(item.count, t.environment.dev) };
  const task = snapshot.tasks.find((candidate) => candidate.id === item.taskId);
  if (!task) return null;
  const said = (reason: string): AttentionText => ({ title: task.title, reason, taskId: task.id });
  switch (item.kind) {
    case 'promotion-today': {
      const time = dayAndTime(item.at, now).split(' ').at(-1) ?? '';
      return said(a.promotionToday(t.environment[item.environment], time));
    }
    case 'overdue':
      return said(a.overdue(task.dueOn ? whenWas(parseLocalDate(task.dueOn), now) : ''));
    case 'due-soon':
      return said(a.dueSoon(item.days));
    case 'stalled':
      return said(a.stalled(whenWas(new Date(task.lastActivityAt), now)));
    case 'client-waiting':
      return said(a.clientWaiting(item.days));
    case 'client-rejected':
      return said(a.clientRejected);
    case 'review-outdated':
      return said(a.reviewOutdated);
    case 'mixed-changes':
      return said(a.mixedChanges(item.count));
    case 'new-card':
      return said(a.newCard);
    case 'prevalidation-questions':
      return said(a.prevalidationQuestions(item.count, task.requestedBy));
    case 'fix-ready':
      return said(a.fixReady);
    case 'fix-failed':
      return said(a.fixFailed);
    case 'reproduction-unclear':
      return said(a.reproductionUnclear);
    case 'ai-review':
      return said(a.aiReview(t.environment[item.environment], item.severity === 'danger'));
    case 'homologation-ready':
      return said(a.homologationReady);
    case 'branch-behind':
      return said(a.branchBehind(item.repository, item.base, item.behind, item.conflicts.length));
  }
}
