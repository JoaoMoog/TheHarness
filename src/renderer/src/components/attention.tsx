import type { Snapshot } from '@shared/contracts/api';
import { dayAndTime, whenWas } from '@shared/presentation/format/dates';
import { parseLocalDate } from '@shared/kernel/time';
import type { AttentionItem } from '@shared/domain/tasks/overview';
import { taskRoute } from '@shared/contracts/routes';
import type { Route } from '@shared/contracts/routes';
import type { Tone } from '@/components/kit';
import { t } from '@/textos';

/**
 * O que um alerta diz numa linha: de quem é, o motivo e para onde leva. A faixa
 * "Precisa de você" e as etiquetas dos cartões do quadro leem daqui.
 */
export function attentionLine(
  item: AttentionItem,
  snapshot: Snapshot,
  now: Date,
): { title: string; reason: string; to: Route } | null {
  const a = t.overview.attention;
  if (item.kind === 'pipeline-failed') {
    const pipeline = snapshot.pipelines.find((candidate) => candidate.id === item.pipelineId);
    const failure = snapshot.runs.find((run) => run.id === item.runId)?.failure;
    // O que a IA leu no log, quando já leu: a pessoa sabe o que quebrou sem abrir o Azure.
    const reason =
      failure?.status === 'done' && failure.summary ? a.pipelineFailedBecause(failure.summary) : failure?.status === 'running' ? a.pipelineFailedReading : a.pipelineFailed;
    return pipeline ? { title: pipeline.name, reason, to: { screen: 'pipelines', pipelineId: pipeline.id } } : null;
  }
  if (item.kind === 'environment-drift') return { title: item.repository, reason: a.drift(item.count, t.environment.dev), to: { screen: 'environments' } };
  const task = snapshot.tasks.find((candidate) => candidate.id === item.taskId);
  if (!task) return null;
  const to = taskRoute(task);
  switch (item.kind) {
    case 'promotion-today': {
      const time = dayAndTime(item.at, now).split(' ').at(-1) ?? '';
      return { title: task.title, reason: a.promotionToday(t.environment[item.environment], time), to };
    }
    case 'overdue':
      return { title: task.title, reason: a.overdue(task.dueOn ? whenWas(parseLocalDate(task.dueOn), now) : ''), to };
    case 'due-soon':
      return { title: task.title, reason: a.dueSoon(item.days), to };
    case 'stalled':
      return { title: task.title, reason: a.stalled(whenWas(new Date(task.lastActivityAt), now)), to };
    case 'client-waiting':
      return { title: task.title, reason: a.clientWaiting(item.days), to };
    case 'client-rejected':
      return { title: task.title, reason: a.clientRejected, to };
    case 'review-outdated':
      return { title: task.title, reason: a.reviewOutdated, to };
    case 'mixed-changes':
      return { title: task.title, reason: a.mixedChanges(item.count), to };
    case 'new-card':
      return { title: task.title, reason: a.newCard, to };
    case 'prevalidation-questions':
      return { title: task.title, reason: a.prevalidationQuestions(item.count, task.requestedBy), to };
    case 'fix-ready':
      return { title: task.title, reason: a.fixReady, to };
    case 'fix-failed':
      return { title: task.title, reason: a.fixFailed, to };
    case 'reproduction-unclear':
      return { title: task.title, reason: a.reproductionUnclear, to };
    case 'ai-review':
      return { title: task.title, reason: a.aiReview(t.environment[item.environment], item.severity === 'danger'), to };
    case 'homologation-ready':
      return { title: task.title, reason: a.homologationReady, to };
    case 'branch-behind':
      return { title: task.title, reason: a.branchBehind(item.repository, item.base, item.behind, item.conflicts.length), to };
  }
}

const SEVERITY_TONE: Record<AttentionItem['severity'], Tone> = { danger: 'danger', today: 'info', warning: 'warn' };

/** Atraso é algo para resolver, não um alarme: vermelho é para o que quebrou. */
export function attentionTone(item: AttentionItem): Tone {
  return item.kind === 'overdue' ? 'warn' : SEVERITY_TONE[item.severity];
}

/**
 * Os alertas que o cartão do quadro mostra como etiqueta. O prazo e o card novo
 * ficam de fora: o cartão já mostra os dois do seu jeito.
 */
export function showsOnCard(item: AttentionItem): boolean {
  return item.kind !== 'overdue' && item.kind !== 'due-soon' && item.kind !== 'new-card' && item.kind !== 'pipeline-failed' && item.kind !== 'environment-drift';
}
