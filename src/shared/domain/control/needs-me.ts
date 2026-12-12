import type { Snapshot } from '../snapshot';
import type { ReviewRequest } from '../review/model';
import { waitingReviews } from '../review/review-requests';
import { forApproval } from './room';
import type { Approval } from './room';
import { unreadAlerts } from './alerts';
import type { Alert } from './alerts';
import { followUps } from '../tasks/follow-up';
import type { FollowUp } from '../tasks/follow-up';
import { actionable, buildNews, newsSince } from '../tasks/news';
import type { NewsItem } from '../tasks/news';

/**
 * "Precisa de mim": a caixa única (0.29.0). Antes, o sino, Parado e prazos,
 * Novidades, "Para aprovar, feito pela IA" e os PRs para revisar avisavam
 * coisas parecidas em lugares diferentes. Agora tudo o que espera a pessoa sai
 * daqui, numa lista só, o mais urgente primeiro: o sino abre a lista inteira,
 * com filtros, e a Sala mostra os primeiros.
 *
 * Cada coisa aparece uma vez. O que tem estado de verdade (um PR esperando voto,
 * um prazo, o que um agente deixou pronto) vem do estado; dos avisos guardados
 * entram só os não lidos que nada mais cobre (a saúde de produção, a Subida,
 * uma conexão caindo, o orçamento).
 */

export type NeedKind = 'approve' | 'review' | 'due' | 'news' | 'alert';

/** A ordem dos filtros da caixa. */
export const NEED_KINDS: readonly NeedKind[] = ['approve', 'review', 'due', 'news', 'alert'];

export type NeedTone = 'danger' | 'warn' | 'info';

export type NeedItem = { id: string; at: string; tone: NeedTone; weight: number } & (
  | { kind: 'approve'; approval: Approval }
  | { kind: 'review'; review: ReviewRequest }
  | { kind: 'due'; followUp: FollowUp }
  | { kind: 'news'; news: NewsItem }
  | { kind: 'alert'; alert: Alert }
);

/** Novidades que outro tipo já cobre: um PR esperando voto (revisar), a correção pronta (aprovar), o build quebrado (aviso). */
const NEWS_ELSEWHERE: ReadonlySet<NewsItem['kind']> = new Set(['review-waiting', 'fix-ready', 'fix-failed', 'build-broke']);

/** Avisos que outro tipo já cobre: as tarefas (prazos e novidades), os PRs (revisar) e "avisar quem pediu" (aprovar). */
const ALERT_ELSEWHERE = (alert: Alert): boolean => alert.group === 'tasks' || alert.group === 'reviews' || alert.key.startsWith('tell-requester:');

function approvalKey(item: Approval): string {
  switch (item.kind) {
    case 'request':
      return `request:${item.inboxId}`;
    case 'release-plan':
      return `release-plan:${item.taskIds.join(',')}`;
    case 'card-message':
      return `card-message:${item.task.id}:${item.messageId}`;
    default:
      return `${item.kind}:${item.task.id}`;
  }
}

function dueTone(item: FollowUp): NeedTone {
  if (item.reasons.some((reason) => reason.kind === 'overdue')) return 'danger';
  if (item.reasons.some((reason) => reason.kind === 'due-soon' || reason.kind === 'card-moved')) return 'warn';
  return 'info';
}

function dueWeight(item: FollowUp): number {
  const kinds = item.reasons.map((reason) => reason.kind);
  if (kinds.includes('overdue')) return 75;
  if (kinds.includes('card-moved')) return 55;
  if (kinds.includes('due-soon')) return 50;
  if (kinds.includes('waiting')) return 35;
  return 25;
}

const ALERT_WEIGHT: Record<Alert['tone'], number> = { danger: 100, warn: 45, info: 20 };
const ALERT_TONE: Record<Alert['tone'], NeedTone> = { danger: 'danger', warn: 'warn', info: 'info' };

/** Tudo o que espera a pessoa agora, o mais urgente primeiro. */
export function needsMe(snapshot: Snapshot, now: Date, systemId: string | null): NeedItem[] {
  const items: NeedItem[] = [];
  for (const approval of forApproval(snapshot, now, systemId)) {
    items.push({ kind: 'approve', id: `approve:${approvalKey(approval)}`, at: approval.at, tone: 'info', weight: 60, approval });
  }
  for (const review of waitingReviews(snapshot, systemId)) {
    items.push({ kind: 'review', id: `review:${review.id}`, at: review.createdAt, tone: 'info', weight: 50, review });
  }
  for (const followUp of followUps(snapshot, now, systemId)) {
    items.push({ kind: 'due', id: `due:${followUp.task.id}`, at: followUp.task.lastActivityAt, tone: dueTone(followUp), weight: dueWeight(followUp), followUp });
  }
  for (const news of buildNews(snapshot, newsSince(snapshot.briefing, now), systemId)) {
    if (!actionable(news) || NEWS_ELSEWHERE.has(news.kind)) continue;
    items.push({ kind: 'news', id: `news:${news.id}`, at: news.at, tone: news.weight >= 60 ? 'warn' : 'info', weight: Math.min(70, news.weight), news });
  }
  for (const alert of unreadAlerts(snapshot)) {
    if (ALERT_ELSEWHERE(alert)) continue;
    items.push({ kind: 'alert', id: `alert:${alert.id}`, at: alert.at, tone: ALERT_TONE[alert.tone], weight: ALERT_WEIGHT[alert.tone], alert });
  }
  return items.sort((a, b) => b.weight - a.weight || b.at.localeCompare(a.at));
}

/** Quantos de cada tipo: o número de cada filtro. */
export function needCounts(items: readonly NeedItem[]): Record<NeedKind | 'all', number> {
  const counts = { all: items.length, approve: 0, review: 0, due: 0, news: 0, alert: 0 };
  for (const item of items) counts[item.kind] += 1;
  return counts;
}

/** Quantos a Sala mostra: os primeiros da caixa. */
export const ROOM_NEEDS = 5;
