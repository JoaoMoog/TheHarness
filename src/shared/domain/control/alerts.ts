import type { Snapshot } from '../snapshot';
import type { Settings } from '../model';
import type { RoomTarget } from './room';
import { buildOverview } from '../tasks/overview';
import type { AttentionItem } from '../tasks/overview';
import { waitingReviews } from '../review/review-requests';
import { deliveredToTell } from '../delivery/tell-requester';
import { attentionText } from '../../presentation/format/attention';
import { t } from '../../presentation/textos';
import { budgetWarning } from '../costs/dashboard';
import { openLogLeaks } from '../delivery/log-secrets';

/**
 * A caixa de avisos: tudo o que o Maestro avisou num lugar só, com lido e não
 * lido. Os avisos do Windows (a Subida agendada, a saúde de produção, a hora de
 * registrar o dia) entram quando saem; os alertas da Sala entram quando
 * aparecem pela primeira vez. Cada aviso tem um grupo, e um grupo pode ser
 * silenciado: o aviso continua guardado, mas não chama atenção (nem no
 * Windows, nem no número do sino).
 */

export type AlertGroup = 'releases' | 'health' | 'day' | 'pipelines' | 'agents' | 'tasks' | 'branches' | 'reviews' | 'costs' | 'connections';

/** A ordem em que a caixa mostra os grupos: o que pode quebrar produção primeiro. */
export const ALERT_GROUPS: readonly AlertGroup[] = ['health', 'releases', 'connections', 'pipelines', 'agents', 'reviews', 'branches', 'tasks', 'costs', 'day'];

export type AlertTone = 'danger' | 'warn' | 'info';

/** Para onde o aviso leva: o que a Sala abre, uma tela, ou o check-in do dia. */
export type AlertTarget =
  | RoomTarget
  | { kind: 'screen'; screen: 'promotions' | 'environments' | 'pipelines' | 'agents' | 'costs' | 'connections' }
  | { kind: 'pipeline'; pipelineId: string }
  | { kind: 'day-log' }
  /** A sala de guerra de um erro em produção. */
  | { kind: 'incident'; incidentId: string };

export interface Alert {
  id: string;
  /** O que torna este aviso único: o mesmo aviso nunca entra duas vezes. */
  key: string;
  group: AlertGroup;
  at: string;
  title: string;
  body: string;
  tone: AlertTone;
  target?: AlertTarget;
  /** Também saiu como aviso do Windows. */
  system?: boolean;
  /** Quando a pessoa viu (abriu, ou marcou como lido). Um aviso de grupo silenciado já nasce visto. */
  readAt?: string;
}

/** O que basta para criar um aviso; o id, a hora e o lido vêm de quem guarda. */
export type AlertDraft = Omit<Alert, 'id' | 'at' | 'readAt'> & { at?: string };

/** Quantos avisos ficam guardados, e por quanto tempo: os mais novos. */
export const ALERTS_KEEP = 300;
export const ALERTS_DAYS = 30;

export interface AlertContext {
  now: string;
  newId: (prefix: string) => string;
}

export const isMuted = (settings: Pick<Settings, 'mutedAlerts'>, group: AlertGroup): boolean => (settings.mutedAlerts ?? []).includes(group);

/** Os avisos que ainda pedem o olhar da pessoa: não lidos, de grupos que ela não silenciou. */
export function unreadAlerts(snapshot: Pick<Snapshot, 'alerts' | 'settings'>): Alert[] {
  return (snapshot.alerts ?? []).filter((alert) => !alert.readAt && !isMuted(snapshot.settings, alert.group));
}

/** Os mais novos primeiro, até o limite, e nada mais velho que um mês. */
function trimmed(alerts: readonly Alert[], now: string): Alert[] {
  const since = new Date(now).getTime() - ALERTS_DAYS * 86_400_000;
  return alerts.filter((alert) => new Date(alert.at).getTime() >= since).slice(0, ALERTS_KEEP);
}

/** Guarda avisos novos. Um que já está na caixa (pela chave) fica como está. */
export function addAlerts(snapshot: Snapshot, drafts: readonly AlertDraft[], context: AlertContext): Snapshot {
  const known = new Set((snapshot.alerts ?? []).map((alert) => alert.key));
  const fresh: Alert[] = [];
  for (const draft of drafts) {
    if (known.has(draft.key)) continue;
    known.add(draft.key);
    const { at, ...rest } = draft;
    fresh.push({ id: context.newId('alr'), at: at ?? context.now, ...rest, ...(isMuted(snapshot.settings, draft.group) ? { readAt: context.now } : {}) });
  }
  if (fresh.length === 0) return snapshot;
  return { ...snapshot, alerts: trimmed([...fresh.sort((a, b) => b.at.localeCompare(a.at)), ...(snapshot.alerts ?? [])], context.now) };
}

/** Marca como lidos os avisos com estes ids, ou todos. */
export function markAlertsRead(snapshot: Snapshot, ids: readonly string[] | 'all', now: string): Snapshot {
  const wanted = ids === 'all' ? null : new Set(ids);
  let changed = false;
  const alerts = (snapshot.alerts ?? []).map((alert) => {
    if (alert.readAt || (wanted && !wanted.has(alert.id))) return alert;
    changed = true;
    return { ...alert, readAt: now };
  });
  return changed ? { ...snapshot, alerts } : snapshot;
}

/** Volta um aviso para "não lido". */
export function markAlertUnread(snapshot: Snapshot, id: string): Snapshot {
  const alert = (snapshot.alerts ?? []).find((each) => each.id === id);
  if (!alert?.readAt) return snapshot;
  return { ...snapshot, alerts: (snapshot.alerts ?? []).map((each) => (each.id === id ? (({ readAt: _read, ...rest }) => rest)(each) : each)) };
}

/** Silencia (ou volta a ouvir) um grupo. Silenciar também dá como lido o que o grupo tinha. */
export function muteAlertGroup(snapshot: Snapshot, group: AlertGroup, muted: boolean, now: string): Snapshot {
  const current = snapshot.settings.mutedAlerts ?? [];
  if (current.includes(group) === muted) return snapshot;
  const mutedAlerts = muted ? [...current, group] : current.filter((each) => each !== group);
  const settings = { ...snapshot.settings, mutedAlerts };
  const alerts = muted ? (snapshot.alerts ?? []).map((alert) => (alert.group === group && !alert.readAt ? { ...alert, readAt: now } : alert)) : snapshot.alerts;
  return { ...snapshot, settings, alerts };
}

/* ------------------------------------------------- os alertas da Sala */

/** O grupo de cada alerta da Sala. */
const GROUP_OF: Record<AttentionItem['kind'], AlertGroup> = {
  'pipeline-failed': 'pipelines',
  'promotion-today': 'releases',
  'homologation-ready': 'releases',
  'client-waiting': 'releases',
  'client-rejected': 'releases',
  overdue: 'tasks',
  'due-soon': 'tasks',
  stalled: 'tasks',
  'new-card': 'tasks',
  'prevalidation-questions': 'agents',
  'fix-ready': 'agents',
  'fix-failed': 'agents',
  'reproduction-unclear': 'agents',
  'ai-review': 'agents',
  'mixed-changes': 'branches',
  'review-outdated': 'branches',
  'branch-behind': 'branches',
  'environment-drift': 'branches',
};

/**
 * O que torna um alerta da Sala o mesmo de antes: a mesma falha da mesma
 * execução, o mesmo prazo da mesma tarefa. Quando a situação muda (outro
 * prazo, outra correção), é um aviso novo.
 */
function attentionKey(item: AttentionItem, snapshot: Snapshot): string {
  if (item.kind === 'pipeline-failed') return `pipeline-failed:${item.runId}`;
  if (item.kind === 'environment-drift') return `environment-drift:${item.repositoryId}:${item.count}`;
  const task = snapshot.tasks.find((candidate) => candidate.id === item.taskId);
  const base = `${item.kind}:${item.taskId}`;
  switch (item.kind) {
    case 'promotion-today':
      return `${base}:${item.environment}:${item.at}`;
    case 'overdue':
    case 'due-soon':
      return `${base}:${task?.dueOn ?? ''}:${item.kind === 'due-soon' ? item.days : ''}`;
    case 'stalled':
      return `${base}:${task?.lastActivityAt ?? ''}`;
    case 'client-waiting':
    case 'client-rejected':
      return `${base}:${task?.clientValidationSince ?? ''}`;
    case 'new-card':
      return `${base}:${task?.card?.arrivedAt ?? ''}`;
    case 'prevalidation-questions':
      return `${base}:${task?.prevalidation?.runId ?? ''}`;
    case 'fix-ready':
    case 'fix-failed':
      return `${base}:${task?.fix?.runId ?? ''}`;
    case 'reproduction-unclear':
      return `${base}:${task?.reproduction?.runId ?? ''}`;
    case 'ai-review':
      return `${base}:${item.environment}:${task?.promotions[item.environment].aiReview?.runId ?? ''}`;
    case 'homologation-ready':
      return `${base}:${task?.promotions.dev.updatedAt ?? ''}`;
    case 'branch-behind':
      return `${base}:${item.repository}:${item.conflicts.length > 0 ? 'conflict' : 'behind'}`;
    default:
      return base;
  }
}

function attentionTarget(item: AttentionItem): AlertTarget {
  if (item.kind === 'pipeline-failed') return { kind: 'run', pipelineId: item.pipelineId, runId: item.runId };
  if (item.kind === 'environment-drift') return { kind: 'screen', screen: 'environments' };
  return { kind: 'task', taskId: item.taskId };
}

const toneOf = (item: AttentionItem): AlertTone => (item.kind === 'overdue' ? 'warn' : item.severity === 'danger' ? 'danger' : item.severity === 'warning' ? 'warn' : 'info');

/** Os alertas da Sala agora, e um PR novo para revisar, como avisos. Quem guarda decide quais são novos. */
export function roomAlerts(snapshot: Snapshot, now: Date): AlertDraft[] {
  const drafts: AlertDraft[] = [];
  for (const item of buildOverview(snapshot, now, null).attention) {
    const said = attentionText(item, snapshot, now);
    if (!said) continue;
    drafts.push({ key: attentionKey(item, snapshot), group: GROUP_OF[item.kind], title: said.title, body: said.reason, tone: toneOf(item), target: attentionTarget(item) });
  }
  for (const item of deliveredToTell(snapshot, now)) {
    drafts.push({
      key: `tell-requester:${item.task.id}`,
      group: 'releases',
      title: t.people.tell.alertTitle(item.task.cardId === undefined ? item.task.title : `#${item.task.cardId} ${item.task.title}`),
      body: t.people.tell.alertBody(item.who),
      tone: 'info',
      target: { kind: 'task', taskId: item.task.id },
    });
  }
  // Senha ou chave no log da pipeline: um aviso por execução, até a pessoa dizer "Já resolvi".
  for (const run of openLogLeaks(snapshot.runs)) {
    const leak = run.logLeak!;
    const pipeline = snapshot.pipelines.find((each) => each.id === run.pipelineId)?.name ?? run.pipelineId;
    drafts.push({
      key: `log-secret:${run.id}:${leak.leaks.map((each) => each.fingerprint).join(',')}`,
      group: 'pipelines',
      title: t.logSecrets.alertTitle(pipeline),
      body: t.logSecrets.alertBody(t.logSecrets.kind[leak.leaks[0]!.kind], leak.step),
      tone: 'danger',
      target: { kind: 'run', pipelineId: run.pipelineId, runId: run.id },
    });
  }
  const budget = budgetWarning(snapshot, now);
  if (budget) {
    const said = t.costs.alert(budget.state, budget.budget, budget.forecast);
    drafts.push({ key: budget.key, group: 'costs', title: said.title, body: said.body, tone: budget.state === 'near' ? 'info' : 'warn', target: { kind: 'screen', screen: 'costs' } });
  }
  for (const review of waitingReviews(snapshot, null)) {
    drafts.push({
      key: `review:${review.id}`,
      group: 'reviews',
      title: review.title,
      body: t.alerts.review(review.author, review.repository, review.pullRequestId),
      tone: 'info',
      target: { kind: 'review', reviewId: review.id, url: review.url },
    });
  }
  return drafts;
}

/** As partes do retrato de onde saem os alertas da Sala: sem mudança nelas, não há o que conferir. */
const WATCHED = ['tasks', 'runs', 'pipelines', 'reviewRequests', 'drift', 'releases', 'features', 'spendLog', 'variables'] as const satisfies ReadonlyArray<keyof Snapshot>;

/**
 * O retrato depois de uma mudança, com os alertas da Sala que apareceram nela
 * guardados na caixa. Sem a caixa ainda (o app acabou de ganhar a caixa), o que
 * já estava na Sala entra como visto: a caixa começa sem um monte de avisos velhos.
 */
export function withRoomAlerts(before: Snapshot, after: Snapshot, context: AlertContext): Snapshot {
  if (after.alerts === undefined) return after;
  if (before.alerts !== undefined && WATCHED.every((key) => before[key] === after[key])) return after;
  const now = new Date(context.now);
  return addAlerts(after, roomAlerts(after, now), context);
}

/** A primeira vez: o que a Sala já mostra vai para a caixa como lido. */
export function seedAlerts(snapshot: Snapshot, context: AlertContext): Snapshot {
  const seeded = addAlerts({ ...snapshot, alerts: snapshot.alerts ?? [] }, roomAlerts(snapshot, new Date(context.now)), context);
  return markAlertsRead(seeded, 'all', context.now);
}

/* ---------------------------------------------------------- a caixa */

export interface AlertSection {
  group: AlertGroup;
  alerts: Alert[];
  unread: number;
  muted: boolean;
}

export type AlertFilter = 'all' | 'unread';

/** A caixa por grupo, na ordem dos grupos; um grupo sem aviso fica de fora. */
export function alertSections(snapshot: Pick<Snapshot, 'alerts' | 'settings'>, filter: AlertFilter = 'all'): AlertSection[] {
  const alerts = snapshot.alerts ?? [];
  return ALERT_GROUPS.flatMap((group) => {
    const all = alerts.filter((alert) => alert.group === group);
    const muted = isMuted(snapshot.settings, group);
    const shown = filter === 'unread' ? all.filter((alert) => !alert.readAt) : all;
    if (shown.length === 0) return [];
    return [{ group, alerts: shown, unread: muted ? 0 : all.filter((alert) => !alert.readAt).length, muted }];
  });
}
