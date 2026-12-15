import { pendingOf } from '../vscode/agents';
import type { VsCodePending, VsCodeSession } from '../vscode/agents';
import type { Snapshot } from '../snapshot';
import { waitingSecurityFix } from '../quality/security-alerts';
import { screenTestOfRun } from '../quality/screen-test';
import { buildFixModeOf, latestFailureOf } from '../delivery/build-failure';
import { dossierOf, dossierState } from '../tasks/dossier';
import type { EnvironmentId, PipelineRun, Release, RepositoryDef, SystemDef, Task } from '../model';
import { ENVIRONMENT_ORDER } from '../model';
import { buildOverview, STALLED_AFTER_DAYS } from '../tasks/overview';
import { workTasks } from '../tasks/card-tree';
import { waitingReviews } from '../review/review-requests';
import { RELEASE_ACTIVE } from '../delivery/release';
import { planRelease } from '../delivery/release-plan';
import { personStepWaiting, stepAt } from '../delivery/runbook';
import { calendarDaysBetween, isSameDay, parseLocalDate, startOfDay } from '../../kernel/time';
import { matches } from '../../kernel/page';
import { deliveredToTell, liveAtOf } from '../delivery/tell-requester';
import { wikiCandidates } from '../brain/wiki';
import { proposals } from './proposals';
import type { Proposal } from './proposals';
import type { ChatRequest } from '../chat/model';
import { waitingChatRequests } from '../chat/requests';
import { withoutCard } from '../tasks/card-required';

/**
 * A Sala de controle: tudo o que o app sabe, numa tela só. Daqui saem os
 * números do alto, a linha do tempo do dia, o fluxo ao vivo, o que a IA deixou
 * pronto para aprovar, a saúde de cada repositório por ambiente e a previsão
 * de prazo de cada sistema. Só leitura: nada aqui muda o retrato.
 */

/** Para onde um item leva quando a pessoa clica: a tela que trata dele ou uma janela com o detalhe. */
export type RoomTarget =
  | { kind: 'task'; taskId: string }
  | { kind: 'run'; pipelineId: string; runId: string }
  | { kind: 'release'; releaseId: string }
  | { kind: 'inbox'; inboxId: string }
  | { kind: 'review'; reviewId: string; url: string }
  | { kind: 'drift'; repositoryId: string; sha: string }
  | { kind: 'team-branch'; branchId: string }
  | { kind: 'notice'; noticeId: string };

const isOpen = (task: Task): boolean => task.stage !== 'done';
const inSystem = (systemId: string | null) => (candidate: string | undefined): boolean => systemId === null || candidate === systemId;

/** As tarefas abertas da pessoa, sem os cards que só agrupam outros dela. */
export function openTasks(snapshot: Pick<Snapshot, 'tasks'>, systemId: string | null): Task[] {
  return workTasks(snapshot.tasks.filter((task) => isOpen(task) && inSystem(systemId)(task.systemId)));
}

/** Os dias até o prazo da tarefa: negativo quando já passou; ausente sem prazo. */
export function daysToDue(task: Pick<Task, 'dueOn'>, now: Date): number | undefined {
  if (!task.dueOn) return undefined;
  const due = parseLocalDate(task.dueOn);
  return due.getTime() >= startOfDay(now).getTime() ? calendarDaysBetween(now, due) : -calendarDaysBetween(due, now);
}

const pipelineSystem = (snapshot: Pick<Snapshot, 'pipelines'>, run: Pick<PipelineRun, 'pipelineId'>): string | undefined =>
  snapshot.pipelines.find((pipeline) => pipeline.id === run.pipelineId)?.systemId;

/** Um agente está trabalhando numa tarefa: corrigindo, reproduzindo, escrevendo o roteiro, respondendo à revisão ou lendo o card. */
export function agentBusy(task: Task): boolean {
  return (
    task.fix?.status === 'running' ||
    task.reproduction?.status === 'running' ||
    task.testPlan?.status === 'running' ||
    task.prReplies?.status === 'running' ||
    task.prevalidation?.status === 'running'
  );
}

/* --------------------------------------------------------------- os números */

export interface RoomStats {
  attention: { count: number; urgent: number };
  tasks: { count: number; dueSoon: number };
  pipelines: { running: number; failedToday: number };
  /** A próxima Subida marcada para produção. */
  nextRelease?: { releaseId: string; at: string; tasks: number };
  reviews: { count: number; oldest?: string };
  agents: { busy: number; creditsToday: number };
}

/** Os Subidas que ainda vão acontecer, a mais próxima primeiro. */
export function upcomingReleases(snapshot: Pick<Snapshot, 'releases'>, now: Date): Release[] {
  return (snapshot.releases ?? [])
    .filter((release) => release.scheduledFor && RELEASE_ACTIVE.includes(release.status) && new Date(release.scheduledFor).getTime() >= now.getTime())
    .sort((a, b) => (a.scheduledFor ?? '').localeCompare(b.scheduledFor ?? ''));
}

export function roomStats(snapshot: Snapshot, now: Date, systemId: string | null): RoomStats {
  const attention = buildOverview(snapshot, now, systemId).attention;
  const tasks = openTasks(snapshot, systemId);
  const runs = snapshot.runs.filter((run) => inSystem(systemId)(pipelineSystem(snapshot, run)));
  const next = upcomingReleases(snapshot, now).find((release) => systemId === null || release.taskIds.some((id) => snapshot.tasks.find((task) => task.id === id)?.systemId === systemId));
  const reviews = waitingReviews(snapshot, systemId);
  const oldest = reviews.map((review) => review.createdAt).sort()[0];
  const today = now.toISOString().slice(0, 10);
  const automatic = snapshot.aiUsage.automatic;
  return {
    attention: { count: attention.length, urgent: attention.filter((item) => item.severity === 'danger').length },
    tasks: { count: tasks.length, dueSoon: tasks.filter((task) => (daysToDue(task, now) ?? 99) <= 1).length },
    pipelines: {
      running: runs.filter((run) => run.status === 'running').length,
      failedToday: runs.filter((run) => run.status === 'failed' && isSameDay(new Date(run.startedAt), now)).length,
    },
    ...(next?.scheduledFor ? { nextRelease: { releaseId: next.id, at: next.scheduledFor, tasks: next.taskIds.length } } : {}),
    reviews: { count: reviews.length, ...(oldest ? { oldest } : {}) },
    agents: {
      busy: snapshot.tasks.filter((task) => inSystem(systemId)(task.systemId) && agentBusy(task)).length,
      creditsToday: automatic && automatic.day === today ? automatic.used : 0,
    },
  };
}

/* ------------------------------------------------------- a linha do tempo */

export type LaneId = 'notices' | 'pipelines' | 'releases' | 'pullRequests' | 'cards' | 'requests' | 'agents';
export const LANES: readonly LaneId[] = ['notices', 'pipelines', 'releases', 'pullRequests', 'cards', 'requests', 'agents'];

export type MarkState = 'ok' | 'failed' | 'running' | 'scheduled' | 'waiting' | 'info';

export interface TimelineMark {
  id: string;
  lane: LaneId;
  /** ISO. */
  start: string;
  /** ISO; ausente num marco de um instante. */
  end?: string;
  /** Curto: "#4521", "boletos", "22:00". */
  label: string;
  state: MarkState;
  target?: RoomTarget;
}

/** O pedaço de tempo que a linha do tempo mostra: um dia ou uma semana (segunda a domingo). */
export type TimelinePeriod = 'day' | 'week';

export interface Timeline {
  period: TimelinePeriod;
  /** Começo e fim da régua (ISO). Num dia, a régua começa às 7h, ou antes, se algo começou antes. */
  from: string;
  to: string;
  /** Se o "agora" cai dentro da régua. */
  hasNow: boolean;
  marks: TimelineMark[];
}

/** O começo de um período: o dia, ou a segunda-feira da semana, andando `offset` dias ou semanas. */
export function periodStart(now: Date, period: TimelinePeriod, offset = 0): Date {
  const day = startOfDay(now);
  if (period === 'day') return new Date(day.getFullYear(), day.getMonth(), day.getDate() + offset);
  const sinceMonday = (day.getDay() + 6) % 7;
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() - sinceMonday + offset * 7);
}

/** O fim (exclusivo) do período que começa em `start`. */
export function periodEnd(start: Date, period: TimelinePeriod): Date {
  return new Date(start.getFullYear(), start.getMonth(), start.getDate() + (period === 'day' ? 1 : 7));
}

const RUN_MINUTES = 25;
/** A régua começa às 7h, ou antes, se algo de hoje começou antes. */
const FIRST_HOUR = 7;
const cardLabel = (task: Pick<Task, 'cardId' | 'title'>): string => (task.cardId === undefined ? task.title.slice(0, 18) : `#${task.cardId}`);

/**
 * O que rodou, o que está rodando e o que vai rodar, por raia: hoje, por
 * padrão, ou num outro dia ou semana (`offset` anda para trás ou para a frente).
 */
export function buildTimeline(snapshot: Snapshot, now: Date, systemId: string | null, period: TimelinePeriod = 'day', offset = 0): Timeline {
  const start = periodStart(now, period, offset);
  const end = periodEnd(start, period);
  const hasNow = now >= start && now < end;
  // O que começou antes da régua (um PR aberto ontem) aparece desde o começo dela.
  const rangeStart = (period === 'day' ? new Date(start.getFullYear(), start.getMonth(), start.getDate(), FIRST_HOUR) : start).toISOString();
  const inRange = (iso: string | undefined): iso is string => Boolean(iso) && new Date(iso!) >= start && new Date(iso!) < end;
  const openStart = (iso: string | undefined): string => (iso && inRange(iso) && iso > rangeStart ? iso : rangeStart);
  const shown = inSystem(systemId);
  const marks: TimelineMark[] = [];
  const taskOf = (id: string | undefined): Task | undefined => snapshot.tasks.find((task) => task.id === id);

  for (const run of snapshot.runs) {
    if (!inRange(run.startedAt) || !shown(pipelineSystem(snapshot, run))) continue;
    const pipeline = snapshot.pipelines.find((each) => each.id === run.pipelineId);
    const end = run.status === 'running' ? now.toISOString() : new Date(new Date(run.startedAt).getTime() + RUN_MINUTES * 60_000).toISOString();
    marks.push({
      id: `run-${run.id}`,
      lane: 'pipelines',
      start: run.startedAt,
      end,
      label: pipeline?.name ?? run.pipelineId,
      state: run.status === 'succeeded' ? 'ok' : run.status === 'failed' ? 'failed' : 'running',
      target: { kind: 'run', pipelineId: run.pipelineId, runId: run.id },
    });
  }

  for (const release of snapshot.releases ?? []) {
    const at = release.scheduledFor ?? release.createdAt;
    if (!inRange(at)) continue;
    if (systemId !== null && !release.taskIds.some((id) => taskOf(id)?.systemId === systemId)) continue;
    const state: MarkState = release.status === 'live' ? 'ok' : release.status === 'failed' || release.status === 'pipeline-failed' || release.status === 'conflict' ? 'failed' : release.status === 'scheduled' || release.status === 'armed' ? 'scheduled' : release.status === 'canceled' ? 'info' : 'running';
    marks.push({ id: `release-${release.id}`, lane: 'releases', start: at, label: hourLabel(at), state, target: { kind: 'release', releaseId: release.id } });
  }

  for (const task of snapshot.tasks) {
    if (!shown(task.systemId)) continue;
    for (const environment of ENVIRONMENT_ORDER) {
      const promotion = task.promotions[environment];
      if (promotion.status === 'scheduled' && inRange(promotion.scheduledFor)) {
        marks.push({ id: `promotion-${task.id}-${environment}`, lane: 'releases', start: promotion.scheduledFor, label: `${cardLabel(task)} ${environment}`, state: 'scheduled', target: { kind: 'task', taskId: task.id } });
      }
      if (hasNow && (promotion.status === 'pr-open' || promotion.status === 'reviewing' || promotion.status === 'review-blocked') && promotion.updatedAt) {
        marks.push({ id: `pr-${task.id}-${environment}`, lane: 'pullRequests', start: openStart(promotion.updatedAt), end: now.toISOString(), label: cardLabel(task), state: promotion.status === 'review-blocked' ? 'failed' : 'waiting', target: { kind: 'task', taskId: task.id } });
      }
    }
    const dueDay = task.dueOn ? parseLocalDate(task.dueOn) : undefined;
    if (isOpen(task) && dueDay && dueDay >= start && dueDay < end) {
      const due = new Date(dueDay.getFullYear(), dueDay.getMonth(), dueDay.getDate(), 18).toISOString();
      marks.push({ id: `due-${task.id}`, lane: 'cards', start: due, label: cardLabel(task), state: 'waiting', target: { kind: 'task', taskId: task.id } });
    }
    if (task.card?.arrivedAt && inRange(task.card.arrivedAt)) {
      marks.push({ id: `card-${task.id}`, lane: 'cards', start: task.card.arrivedAt, label: cardLabel(task), state: 'info', target: { kind: 'task', taskId: task.id } });
    }
    const work = [task.fix, task.reproduction, task.testPlan, task.prReplies].find((each) => each?.status === 'running');
    if (work && inRange(work.startedAt)) {
      marks.push({ id: `agent-${task.id}`, lane: 'agents', start: work.startedAt, end: now.toISOString(), label: cardLabel(task), state: 'running', target: { kind: 'task', taskId: task.id } });
    }
  }

  // Os avisos de homologação do time: a faixa em que ninguém sobe para homologação (na semana, um pedaço por dia).
  for (const notice of snapshot.homologNotices ?? []) {
    if (notice.ended) continue;
    const from = new Date(Math.max(new Date(notice.start).getTime(), new Date(period === 'day' ? rangeStart : start.toISOString()).getTime()));
    const until = new Date(Math.min(new Date(notice.end).getTime(), end.getTime()));
    if (from >= until) continue;
    const state: MarkState = new Date(notice.start) <= now && now < new Date(notice.end) ? 'failed' : 'scheduled';
    const pieces: Array<[Date, Date]> = [];
    if (period === 'week') {
      for (let day = startOfDay(from); day < until; day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1)) {
        const next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
        pieces.push([day < from ? from : day, next > until ? until : next]);
      }
    } else {
      pieces.push([from, until]);
    }
    for (const [index, [a, b]] of pieces.entries()) {
      marks.push({ id: `notice-${notice.id}-${index}`, lane: 'notices', start: a.toISOString(), end: b.toISOString(), label: notice.reason || notice.by, state, target: { kind: 'notice', noticeId: notice.id } });
    }
  }

  for (const review of hasNow ? waitingReviews(snapshot, systemId) : []) {
    marks.push({ id: `review-${review.id}`, lane: 'pullRequests', start: openStart(review.createdAt), end: now.toISOString(), label: `#${review.pullRequestId}`, state: 'waiting', target: { kind: 'review', reviewId: review.id, url: review.url } });
  }

  for (const item of snapshot.inbox) {
    if (!inRange(item.receivedAt) || (item.systemId !== undefined && !shown(item.systemId))) continue;
    marks.push({ id: `inbox-${item.id}`, lane: 'requests', start: item.receivedAt, label: item.from ?? '', state: 'info', target: { kind: 'inbox', inboxId: item.id } });
  }

  for (const activity of snapshot.agentActivity) {
    if (!inRange(activity.at)) continue;
    const task = taskOf(activity.taskId);
    if (task && !shown(task.systemId)) continue;
    marks.push({
      id: `activity-${activity.id}`,
      lane: 'agents',
      start: activity.at,
      label: task ? cardLabel(task) : '',
      state: activity.outcome === 'ok' ? 'ok' : 'failed',
      ...(task ? { target: { kind: 'task', taskId: task.id } as const } : {}),
    });
  }

  const sorted = marks.sort((a, b) => a.start.localeCompare(b.start));
  const earliest = sorted[0]?.start;
  const from = period === 'day' && earliest && earliest < rangeStart ? new Date(start.getFullYear(), start.getMonth(), start.getDate(), new Date(earliest).getHours()).toISOString() : rangeStart;
  return { period, from, to: end.toISOString(), hasNow, marks: sorted };
}

/** Marcas de uma raia num mesmo dia, juntas: numa semana, cada dia mostra quantas houve, e a pior situação. */
export interface DayBundle {
  id: string;
  lane: LaneId;
  /** O começo do dia (ISO). */
  day: string;
  marks: TimelineMark[];
  state: MarkState;
}

const STATE_WEIGHT: Record<MarkState, number> = { failed: 5, running: 4, waiting: 3, scheduled: 2, ok: 1, info: 0 };

/** Junta as marcas da semana por raia e por dia. */
export function bundleByDay(marks: readonly TimelineMark[]): DayBundle[] {
  const bundles = new Map<string, DayBundle>();
  for (const mark of marks) {
    const day = startOfDay(new Date(mark.start)).toISOString();
    const key = `${mark.lane}-${day}`;
    const bundle = bundles.get(key) ?? { id: key, lane: mark.lane, day, marks: [], state: 'info' as MarkState };
    bundle.marks.push(mark);
    if (STATE_WEIGHT[mark.state] > STATE_WEIGHT[bundle.state]) bundle.state = mark.state;
    bundles.set(key, bundle);
  }
  return [...bundles.values()];
}

function hourLabel(iso: string): string {
  const at = new Date(iso);
  return `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
}

/* ------------------------------------------------------------- fluxo ao vivo */

export type FeedEvent =
  | { kind: 'run-failed'; at: string; run: PipelineRun; pipeline: string; target: RoomTarget }
  | { kind: 'run-ok'; at: string; run: PipelineRun; pipeline: string; target: RoomTarget }
  | { kind: 'run-started'; at: string; run: PipelineRun; pipeline: string; target: RoomTarget }
  | { kind: 'request'; at: string; from?: string; text: string; target: RoomTarget }
  | { kind: 'review'; at: string; title: string; author: string; repository: string; pullRequestId: number; target: RoomTarget }
  | { kind: 'agent'; at: string; summary: string; outcome: 'ok' | 'attention'; target?: RoomTarget }
  | { kind: 'release'; at: string; release: Release; target: RoomTarget }
  | { kind: 'drift'; at: string; repository: string; subject: string; author: string; foundIn: EnvironmentId; canBringBack: boolean; target: RoomTarget }
  | { kind: 'card'; at: string; task: Task; target: RoomTarget };

const FEED_HOURS = 36;

/** O que aconteceu por último, de tudo o que o app acompanha, o mais novo primeiro. */
export function liveFeed(snapshot: Snapshot, now: Date, systemId: string | null, limit = 8): FeedEvent[] {
  const since = now.getTime() - FEED_HOURS * 3600_000;
  const recent = (iso: string | undefined): boolean => Boolean(iso) && new Date(iso!).getTime() >= since && new Date(iso!).getTime() <= now.getTime() + 60_000;
  const shown = inSystem(systemId);
  const events: FeedEvent[] = [];

  for (const run of snapshot.runs) {
    if (!recent(run.startedAt) || !shown(pipelineSystem(snapshot, run))) continue;
    const pipeline = snapshot.pipelines.find((each) => each.id === run.pipelineId)?.name ?? run.pipelineId;
    const target: RoomTarget = { kind: 'run', pipelineId: run.pipelineId, runId: run.id };
    const kind = run.status === 'failed' ? 'run-failed' : run.status === 'succeeded' ? 'run-ok' : 'run-started';
    events.push({ kind, at: run.failure?.at ?? run.startedAt, run, pipeline, target });
  }
  for (const item of snapshot.inbox) {
    if (!recent(item.receivedAt) || (item.systemId !== undefined && !shown(item.systemId))) continue;
    events.push({ kind: 'request', at: item.receivedAt, ...(item.from ? { from: item.from } : {}), text: item.text, target: { kind: 'inbox', inboxId: item.id } });
  }
  for (const review of waitingReviews(snapshot, systemId)) {
    if (!recent(review.createdAt)) continue;
    events.push({ kind: 'review', at: review.createdAt, title: review.title, author: review.author, repository: review.repository, pullRequestId: review.pullRequestId, target: { kind: 'review', reviewId: review.id, url: review.url } });
  }
  for (const activity of snapshot.agentActivity) {
    if (!recent(activity.at)) continue;
    const task = snapshot.tasks.find((each) => each.id === activity.taskId);
    if (task && !shown(task.systemId)) continue;
    events.push({ kind: 'agent', at: activity.at, summary: activity.summary, outcome: activity.outcome, ...(task ? { target: { kind: 'task', taskId: task.id } as const } : {}) });
  }
  for (const release of snapshot.releases ?? []) {
    const at = release.updatedAt ?? release.createdAt;
    if (!recent(at)) continue;
    events.push({ kind: 'release', at, release, target: { kind: 'release', releaseId: release.id } });
  }
  for (const drift of snapshot.drift ?? []) {
    const repository = snapshot.repositories.find((each) => each.id === drift.repositoryId);
    if (!repository || !reposOf(snapshot, systemId).some((each) => each.id === repository.id)) continue;
    for (const commit of drift.commits.slice(0, 2)) {
      if (!recent(commit.at)) continue;
      events.push({
        kind: 'drift',
        at: commit.at,
        repository: repository.name,
        subject: commit.subject,
        author: commit.author,
        foundIn: commit.foundIn[0] ?? 'prod',
        canBringBack: commit.missingIn.includes('dev'),
        target: { kind: 'drift', repositoryId: repository.id, sha: commit.sha },
      });
    }
  }
  for (const task of snapshot.tasks) {
    if (task.card?.arrivedAt && recent(task.card.arrivedAt) && shown(task.systemId)) events.push({ kind: 'card', at: task.card.arrivedAt, task, target: { kind: 'task', taskId: task.id } });
  }
  return events.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}

/* --------------------------------------------------- para aprovar, feito pela IA */

export type Approval =
  /** O agente corrigiu e abriu o pull request: a pessoa confere e aprova. */
  | { kind: 'fix'; at: string; task: Task; url?: string }
  /** As respostas aos comentários da revisão estão prontas para ir ao pull request. */
  | { kind: 'pr-replies'; at: string; task: Task; count: number }
  /** Um recado no card com o que fazer já escrito (resposta, critério ou pendência). */
  | { kind: 'card-message'; at: string; task: Task; messageId: number; by: string; summary: string; action: 'apply' | 'reply' }
  /** O roteiro de teste está escrito e ainda não foi anexado ao card. */
  | { kind: 'test-plan'; at: string; task: Task }
  /** Uma tarefa que chegou pelo Teams e ainda não tem card no board: um clique e ele é criado, com o tipo que a IA escolheu. */
  | { kind: 'teams-card'; at: string; task: Task }
  /** Uma tarefa que existe só no Maestro, com o Azure ligado: abre o rascunho do card dela (`domain/tasks/card-required`). */
  | { kind: 'task-card'; at: string; task: Task }
  /** Um pedido que a IA já escreveu como card: um clique e vira tarefa. */
  | { kind: 'request'; at: string; inboxId: string; from?: string; title: string }
  /** A Subida sugerida: as tarefas aprovadas, numa boa hora. */
  | { kind: 'release-plan'; at: string; taskIds: string[]; scheduledFor?: string }
  /** A Subida está esperando um passo da pessoa no passo a passo (o script de banco, um passo que ela escreveu). */
  | { kind: 'runbook-step'; at: string; releaseId: string; release: string; stepId: string; title: string }
  /** Chegou em produção e quem pediu ainda não sabe: a mensagem já está pronta para copiar. */
  | { kind: 'tell-requester'; at: string; task: Task; who: string }
  /** A wiki do sistema pode ganhar esta entrega: `ready` quando a proposta da IA já está escrita. */
  | { kind: 'wiki'; at: string; task: Task; ready: boolean }
  /** Um pedido da conversa com o Maestro para escrever fora do app (`domain/chat/requests`). */
  | { kind: 'chat-request'; at: string; request: ChatRequest }
  /** O dossiê já foi para o card e mudou depois: a versão nova espera o ok (`domain/tasks/dossier`). */
  | { kind: 'dossier'; at: string; task: Task; version: number }
  /** A pessoa pediu para corrigir um alerta de segurança do Azure: o agente espera o ok (`domain/quality/security-alerts`). */
  | { kind: 'security-fix'; at: string; task: Task; alertId: number; title: string }
  /** Um teste de tela do Playwright quebrou na pipeline: o conserto pelo agente espera o ok (`domain/quality/screen-test`). */
  | { kind: 'screen-heal'; at: string; task: Task; runId: string; file: string }
  /** Um agente do VS Code espera o ok para seguir (rodar um comando, mexer num arquivo): aprovar aqui é aprovar lá. */
  | { kind: 'vscode'; at: string; session: VsCodeSession; pending: VsCodePending }
  /** O que o Maestro faria sozinho e espera o ok (`domain/control/proposals`). */
  | Proposal;

/** Uma chave estável para cada coisa para aprovar: a mesma enquanto ela não muda. */
export function approvalKeyOf(item: Approval): string {
  switch (item.kind) {
    case 'request':
      return `request:${item.inboxId}`;
    case 'release-plan':
      return `release-plan:${item.taskIds.join(',')}`;
    case 'runbook-step':
      return `runbook-step:${item.releaseId}:${item.stepId}`;
    case 'card-message':
      return `card-message:${item.task.id}:${item.messageId}`;
    case 'build-fix':
    case 'flaky':
    case 'screen-heal':
      return `${item.kind}:${item.runId}`;
    case 'security-fix':
      return `security-fix:${item.task.id}:${item.alertId}`;
    case 'branch-resolution':
      return `branch-resolution:${item.task.id}:${item.repositoryId}`;
    case 'drift-back':
      return `drift-back:${item.repositoryId}:${item.sha}`;
    case 'hotfix-back':
      return `hotfix-back:${item.releaseId}`;
    case 'pr-env-off':
      return `pr-env-off:${item.envId}`;
    case 'incident':
      return `incident:${item.incidentId}`;
    case 'chat-request':
      return `chat-request:${item.request.id}`;
    case 'vscode':
      return `vscode:${item.pending.id}`;
    default:
      return `${item.kind}:${item.task.id}`;
  }
}

/** A chave guardada ao recusar: com o momento, para a mesma coisa voltar quando mudar. */
export const dismissKeyOf = (item: Approval): string => `${approvalKeyOf(item)}@${item.at}`;

/** Quantas recusas ficam guardadas (as mais novas). */
export const DISMISSED_KEPT = 300;

/** O que os agentes deixaram pronto e só espera o clique da pessoa. */
export function forApproval(snapshot: Snapshot, now: Date, systemId: string | null): Approval[] {
  const shown = inSystem(systemId);
  const items: Approval[] = [];
  for (const task of snapshot.tasks) {
    if (!isOpen(task) || !shown(task.systemId)) continue;
    if (task.fix?.status === 'done' && task.fix.branches.length > 0) {
      const url = task.fix.branches.find((branch) => branch.pullRequest?.url)?.pullRequest?.url;
      items.push({ kind: 'fix', at: task.fix.finishedAt ?? task.fix.startedAt, task, ...(url ? { url } : {}) });
    }
    if (task.prReplies?.status === 'ready') items.push({ kind: 'pr-replies', at: task.prReplies.finishedAt ?? task.prReplies.startedAt, task, count: task.prReplies.replies.length });
    for (const message of task.cardMessages?.items ?? []) {
      if (message.status !== 'new') continue;
      const action = message.reply ? 'reply' : message.acceptance?.length || message.pending ? 'apply' : null;
      if (action) items.push({ kind: 'card-message', at: message.at, task, messageId: message.id, by: message.by, summary: message.summary, action });
    }
    if (task.testPlan?.status === 'done' && !task.testPlan.attached) items.push({ kind: 'test-plan', at: task.testPlan.finishedAt ?? task.testPlan.startedAt, task });
    // Um alerta de segurança que a pessoa pediu para corrigir.
    const alert = snapshot.features.fix ? waitingSecurityFix(task) : undefined;
    if (alert && task.security?.ask) items.push({ kind: 'security-fix', at: task.security.ask.at, task, alertId: alert.id, title: alert.title });
    // O teste de tela que quebrou na pipeline da tarefa, sem conserto ainda.
    const failedRun = snapshot.features.fix && buildFixModeOf(snapshot) !== 'desligada' ? latestFailureOf(snapshot.runs, task.id) : undefined;
    const screen = failedRun ? screenTestOfRun(failedRun) : null;
    if (failedRun && screen && task.fix?.status !== 'running' && task.fix?.fromRunId !== failedRun.id && !(task.fix && task.fix.startedAt >= failedRun.startedAt)) {
      items.push({ kind: 'screen-heal', at: failedRun.startedAt, task, runId: failedRun.id, file: screen.file });
    }
    // O dossiê no card ficou para trás: só oferece atualizar o que a pessoa já anexou uma vez.
    if (task.dossier?.versions.length && task.cardId !== undefined && snapshot.features.azure) {
      const dossier = dossierOf(task, snapshot);
      const state = dossierState(task, dossier);
      if (state.outdated) items.push({ kind: 'dossier', at: task.lastActivityAt > state.attached!.at ? task.lastActivityAt : state.attached!.at, task, version: state.next });
    }
    if (task.origin?.request.source === 'teams' && task.cardId === undefined && !task.cardCreation && task.systemId !== undefined && snapshot.features.cardsCreate) {
      items.push({ kind: 'teams-card', at: task.origin.createdAt, task });
    } else if (snapshot.features.cardsCreate && withoutCard(task)) {
      // Toda tarefa fica no Azure: a que ficou só aqui (de antes, ou sem sistema) espera o card, ou ser excluída.
      items.push({ kind: 'task-card', at: task.origin?.createdAt ?? task.history.at(-1)?.at ?? task.lastActivityAt, task });
    }
  }
  for (const item of snapshot.inbox) {
    if (!item.suggestion || item.auto?.step === 'not-a-request' || (item.systemId !== undefined && !shown(item.systemId))) continue;
    items.push({ kind: 'request', at: item.receivedAt, inboxId: item.id, ...(item.from ? { from: item.from } : {}), title: item.suggestion.title });
  }
  for (const item of deliveredToTell(snapshot, now, systemId)) items.push({ kind: 'tell-requester', at: item.liveAt, task: item.task, who: item.who });
  for (const task of snapshot.tasks) {
    if (!shown(task.systemId)) continue;
    if (task.wikiDraft?.status === 'ready') items.push({ kind: 'wiki', at: task.wikiDraft.finishedAt ?? task.wikiDraft.startedAt, task, ready: true });
  }
  if (snapshot.features.azure) {
    for (const task of wikiCandidates(snapshot, now, systemId)) {
      const live = liveAtOf(snapshot, task);
      if (live) items.push({ kind: 'wiki', at: live.at, task, ready: false });
    }
  }
  const plan = planRelease(snapshot, now, systemId);
  if (plan && plan.taskIds.length > 0) {
    // A hora do de acordo mais novo: recusada, a sugestão só volta quando outra tarefa for aprovada.
    const at = plan.taskIds.map((id) => snapshot.tasks.find((task) => task.id === id)?.consent?.at ?? '').sort().at(-1) || now.toISOString();
    items.push({ kind: 'release-plan', at, taskIds: plan.taskIds, ...(plan.scheduledFor ? { scheduledFor: plan.scheduledFor } : {}) });
  }
  for (const release of snapshot.releases ?? []) {
    const step = personStepWaiting(release, now, snapshot.runs);
    if (!step) continue;
    const taskShown = release.taskIds.some((id) => shown(snapshot.tasks.find((task) => task.id === id)?.systemId));
    if (!taskShown) continue;
    items.push({ kind: 'runbook-step', at: stepAt(release.scheduledFor ?? release.createdAt, step), releaseId: release.id, release: release.name, stepId: step.id, title: step.title });
  }
  items.push(...proposals(snapshot, now, systemId));
  // O que a conversa com o Maestro pediu vale em qualquer sistema: foi a pessoa que pediu.
  for (const request of waitingChatRequests(snapshot.chatRequests)) items.push({ kind: 'chat-request', at: request.at, request });
  // O que os agentes do VS Code esperam: no sistema da tarefa ligada, ou em qualquer um quando não há tarefa.
  for (const { session, pending } of pendingOf(snapshot.vscodeAgents)) {
    const task = session.taskId ? snapshot.tasks.find((each) => each.id === session.taskId) : undefined;
    if (!task || shown(task.systemId)) items.push({ kind: 'vscode', at: pending.at, session, pending });
  }
  // O que a pessoa recusou não volta, até mudar (`dismissKeyOf`).
  const dismissed = new Set(snapshot.settings.dismissedApprovals ?? []);
  return items.filter((item) => !dismissed.has(dismissKeyOf(item))).sort((a, b) => b.at.localeCompare(a.at));
}

/* ------------------------------------------------------ saúde por ambiente */

export type CellState = 'ok' | 'running' | 'failed' | 'flaky' | 'diverged' | 'release' | 'unknown';

export interface HealthCell {
  environment: EnvironmentId;
  state: CellState;
  /** A branch desse ambiente no repositório. */
  branch: string;
  run?: PipelineRun;
  /** Tarefas subindo para cá agora. */
  moving: number;
  /** Tarefas no ar aqui. */
  live: number;
  /** Commits que estão aqui e faltam num ambiente de antes. */
  diverged: number;
  canBringBack?: { sha: string };
  /** Uma Subida marcada que leva este repositório para produção. */
  release?: { releaseId: string; at: string; tasks: number };
}

export interface HealthRow {
  repository: RepositoryDef;
  system?: SystemDef;
  cells: HealthCell[];
}

function reposOf(snapshot: Pick<Snapshot, 'systems' | 'repositories'>, systemId: string | null): RepositoryDef[] {
  const systems = snapshot.systems.filter((system) => systemId === null || system.id === systemId);
  const ids = new Set(systems.flatMap((system) => system.repositoryIds));
  return snapshot.repositories.filter((repository) => ids.has(repository.id));
}

/** Cada repositório dos sistemas mostrados, em Desenvolvimento, Homologação e Produção. */
export function healthGrid(snapshot: Snapshot, now: Date, systemId: string | null): HealthRow[] {
  const upcoming = upcomingReleases(snapshot, now);
  return reposOf(snapshot, systemId).map((repository) => {
    const system = snapshot.systems.find((each) => each.repositoryIds.includes(repository.id));
    const pipelines = snapshot.pipelines.filter((pipeline) => pipeline.repositoryId === repository.id).map((pipeline) => pipeline.id);
    const tasks = snapshot.tasks.filter((task) => task.repositories.some((entry) => entry.repositoryId === repository.id));
    const drift = (snapshot.drift ?? []).find((each) => each.repositoryId === repository.id);
    const cells = ENVIRONMENT_ORDER.map((environment): HealthCell => {
      const branch = repository.environmentBranches[environment] ?? '';
      const run = snapshot.runs
        .filter((each) => pipelines.includes(each.pipelineId) && branch && each.branch === branch)
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
      const here = (drift?.commits ?? []).filter((commit) => commit.foundIn.includes(environment) && commit.missingIn.length > 0 && environment !== 'dev');
      const back = here.find((commit) => commit.missingIn.includes('dev'));
      const moving = tasks.filter((task) => ['scheduled', 'reviewing', 'pr-open', 'waiting-pipeline', 'pipeline-running'].includes(task.promotions[environment].status)).length;
      const live = tasks.filter((task) => task.promotions[environment].status === 'live').length;
      const release = environment === 'prod' ? upcoming.find((each) => each.taskIds.some((id) => tasks.some((task) => task.id === id))) : undefined;
      const state: CellState =
        run?.status === 'failed'
          ? run.failure?.cause === 'flaky'
            ? 'flaky'
            : 'failed'
          : here.length > 0
            ? 'diverged'
            : run?.status === 'running'
              ? 'running'
              : release
                ? 'release'
                : run?.status === 'succeeded' || live > 0
                  ? 'ok'
                  : 'unknown';
      return {
        environment,
        state,
        branch,
        ...(run ? { run } : {}),
        moving,
        live,
        diverged: here.length,
        ...(back ? { canBringBack: { sha: back.sha } } : {}),
        ...(release?.scheduledFor ? { release: { releaseId: release.id, at: release.scheduledFor, tasks: release.taskIds.filter((id) => tasks.some((task) => task.id === id)).length } } : {}),
      };
    });
    return { repository, ...(system ? { system } : {}), cells };
  }).sort((a, b) => worstOf(b) - worstOf(a));
}

/** O que mais pede atenção vem primeiro: quebrado, instável, divergente, rodando, Subida marcada. */
const CELL_WEIGHT: Record<CellState, number> = { failed: 6, flaky: 5, diverged: 4, running: 3, release: 2, ok: 1, unknown: 0 };
const worstOf = (row: HealthRow): number => Math.max(...row.cells.map((cell) => CELL_WEIGHT[cell.state]));

/** Se a linha tem algo que pede atenção (quebrado, instável ou divergente). */
export function needsAttention(row: HealthRow): boolean {
  return worstOf(row) >= CELL_WEIGHT.diverged;
}

/** Os repositórios cujo nome (ou o do sistema) tem o texto procurado. */
export function filterRows(rows: readonly HealthRow[], query: string, onlyProblems = false): HealthRow[] {
  return rows.filter((row) => (!onlyProblems || needsAttention(row)) && matches(query, row.repository.name, row.system?.name));
}


/* ------------------------------------------------------ previsão de prazo */

export type ForecastStatus = 'on-track' | 'attention' | 'risk';

export type ForecastReason =
  | { kind: 'overdue'; task: Task; days: number }
  | { kind: 'broken'; pipeline: string }
  | { kind: 'stalled'; task: Task; days: number; dueOn: string }
  | { kind: 'due-soon-not-started'; task: Task; days: number }
  | { kind: 'fine'; doing: number; lastDue?: string };

export interface Forecast {
  system: SystemDef;
  /** De 0 a 100: quanto das tarefas do sistema já está pronto. */
  percent: number;
  open: number;
  status: ForecastStatus;
  reason: ForecastReason;
}

/**
 * A previsão de cada sistema, pelas regras simples que um líder usaria: um
 * prazo vencido ou o build quebrado é risco; uma tarefa com prazo parada há
 * dias, ou um prazo perto sem a tarefa ter começado, é atenção.
 */
export function forecasts(snapshot: Snapshot, now: Date, systemId: string | null): Forecast[] {
  return snapshot.systems
    .filter((system) => systemId === null || system.id === systemId)
    .flatMap((system): Forecast[] => {
      const all = workTasks(snapshot.tasks.filter((task) => task.systemId === system.id));
      if (all.length === 0) return [];
      const open = all.filter(isOpen);
      const done = all.length - open.length;
      // A meio caminho conta metade: em homologação ou pronta para produção.
      const progress = done + open.filter((task) => task.stage === 'homologation' || task.stage === 'ready').length * 0.5;
      const percent = Math.round((progress / all.length) * 100);
      const overdue = open
        .map((task) => ({ task, days: daysToDue(task, now) }))
        .filter((entry): entry is { task: Task; days: number } => entry.days !== undefined && entry.days < 0)
        .sort((a, b) => a.days - b.days)[0];
      const broken = system.pipelineIds
        .map((id) => snapshot.runs.filter((run) => run.pipelineId === id).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0])
        .find((run) => run?.status === 'failed');
      const stalled = open
        .filter((task) => task.dueOn && task.stage !== 'ready')
        .map((task) => ({ task, days: calendarDaysBetween(new Date(task.lastActivityAt), now) }))
        .filter((entry) => entry.days >= STALLED_AFTER_DAYS)
        .sort((a, b) => b.days - a.days)[0];
      const notStarted = open
        .filter((task) => task.stage === 'todo')
        .map((task) => ({ task, days: daysToDue(task, now) }))
        .filter((entry): entry is { task: Task; days: number } => entry.days !== undefined && entry.days >= 0 && entry.days <= 2)[0];
      const base = { system, percent, open: open.length };
      if (overdue) return [{ ...base, status: 'risk', reason: { kind: 'overdue', task: overdue.task, days: -overdue.days } }];
      if (broken) return [{ ...base, status: 'risk', reason: { kind: 'broken', pipeline: snapshot.pipelines.find((each) => each.id === broken.pipelineId)?.name ?? broken.pipelineId } }];
      if (stalled) return [{ ...base, status: 'attention', reason: { kind: 'stalled', task: stalled.task, days: stalled.days, dueOn: stalled.task.dueOn! } }];
      if (notStarted) return [{ ...base, status: 'attention', reason: { kind: 'due-soon-not-started', task: notStarted.task, days: notStarted.days } }];
      const lastDue = open.map((task) => task.dueOn).filter((due): due is string => Boolean(due)).sort().at(-1);
      return [{ ...base, status: 'on-track', reason: { kind: 'fine', doing: open.filter((task) => task.stage === 'doing').length, ...(lastDue ? { lastDue } : {}) } }];
    })
    .sort((a, b) => ORDER[b.status] - ORDER[a.status]);
}

const ORDER: Record<ForecastStatus, number> = { 'on-track': 0, attention: 1, risk: 2 };

/** Recusa coisas da caixa "Para aprovar": as chaves entram na frente, e as mais velhas saem depois de DISMISSED_KEPT. */
export function withDismissed(snapshot: Snapshot, keys: readonly string[]): Snapshot {
  const old = snapshot.settings.dismissedApprovals ?? [];
  const next = [...new Set([...keys, ...old])].slice(0, DISMISSED_KEPT);
  return { ...snapshot, settings: { ...snapshot.settings, dismissedApprovals: next } };
}
