import type { Snapshot } from '@shared/contracts/api';
import { attentionText } from '@shared/presentation/format/attention';
import type { AttentionItem } from '@shared/domain/tasks/overview';
import { taskRoute } from '@shared/contracts/routes';
import type { Route } from '@shared/contracts/routes';
import type { Tone } from '@/components/kit';

/**
 * O que um alerta diz numa linha: de quem é, o motivo e para onde leva. A faixa
 * "Precisa de você" e as etiquetas dos cartões do quadro leem daqui.
 */
export function attentionLine(
  item: AttentionItem,
  snapshot: Snapshot,
  now: Date,
): { title: string; reason: string; to: Route } | null {
  const said = attentionText(item, snapshot, now);
  if (!said) return null;
  if (item.kind === 'pipeline-failed') return { ...said, to: { screen: 'pipelines', pipelineId: item.pipelineId } };
  if (item.kind === 'environment-drift') return { ...said, to: { screen: 'environments' } };
  const task = snapshot.tasks.find((candidate) => candidate.id === said.taskId);
  return task ? { title: said.title, reason: said.reason, to: taskRoute(task) } : null;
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
