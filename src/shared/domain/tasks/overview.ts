import type { Snapshot } from '../snapshot';
import { ENVIRONMENT_ORDER } from '../model';
import type { EnvironmentId, PendingItem, PipelineRun, Promotion, Task } from '../model';
import { autoPromoteModeOf, readyForHomologation } from '../delivery/auto-promote';
import { driftOf, needsBringBack } from '../delivery/drift';
import { openPending } from './pending';
import { workTasks } from './card-tree';
import { calendarDaysBetween, isSameDay, parseLocalDate } from '../../kernel/time';

/**
 * A primeira tela responde, num relance: o que precisa de mim agora, o que
 * ainda está pendente, e o que estou no meio de fazer. Este arquivo decide as
 * respostas.
 */

export const STALLED_AFTER_DAYS = 3;
export const CLIENT_WAITING_AFTER_DAYS = 2;
export const DUE_SOON_DAYS = 1;
/** A partir de quantos commits atrás da branch de desenvolvimento a tarefa avisa. Menos que isso é o dia a dia. */
export const BEHIND_AFTER_COMMITS = 5;

export type AttentionItem =
  | { kind: 'pipeline-failed'; severity: 'danger'; pipelineId: string; runId: string }
  | { kind: 'overdue'; severity: 'danger'; taskId: string; days: number }
  | { kind: 'client-rejected'; severity: 'danger'; taskId: string }
  | { kind: 'mixed-changes'; severity: 'danger'; taskId: string; count: number }
  | { kind: 'promotion-today'; severity: 'today'; taskId: string; environment: EnvironmentId; at: string }
  | { kind: 'due-soon'; severity: 'warning'; taskId: string; days: number }
  | { kind: 'stalled'; severity: 'warning'; taskId: string; days: number }
  | { kind: 'client-waiting'; severity: 'warning'; taskId: string; days: number }
  | { kind: 'review-outdated'; severity: 'warning'; taskId: string }
  | { kind: 'new-card'; severity: 'today'; taskId: string }
  | { kind: 'prevalidation-questions'; severity: 'warning'; taskId: string; count: number }
  /** A IA terminou a correção e abriu o pull request: falta a pessoa revisar. */
  | { kind: 'fix-ready'; severity: 'today'; taskId: string; url?: string }
  /** A correção da IA não terminou. */
  | { kind: 'fix-failed'; severity: 'warning'; taskId: string }
  /** A IA seguiu o cenário e não conseguiu dizer se ele acontece. */
  | { kind: 'reproduction-unclear'; severity: 'warning'; taskId: string }
  /** A revisão da IA do pull request de uma subida achou algo: bloqueia (danger) ou pede atenção (warning). */
  | { kind: 'ai-review'; severity: 'danger' | 'warning'; taskId: string; environment: EnvironmentId }
  /** No ar em dev com o build verde: pronta para subir para homologação, com um clique. */
  | { kind: 'homologation-ready'; severity: 'today'; taskId: string }
  /** A branch da tarefa ficou para trás da de desenvolvimento; `conflicts` diz se juntar as duas daria conflito. */
  | { kind: 'branch-behind'; severity: 'warning'; taskId: string; repository: string; base: string; behind: number; conflicts: string[] }
  /** Commits em homologação ou produção que não voltaram para a dev (um hotfix, por exemplo). */
  | { kind: 'environment-drift'; severity: 'warning'; repositoryId: string; repository: string; count: number };

export interface UpcomingPromotion {
  taskId: string;
  environment: EnvironmentId;
  at: string;
}

/** Uma tarefa em mãos, com a nota deixada para retomá-la. */
export interface DoingItem {
  taskId: string;
  note?: string;
  /** Quando a nota foi escrita, ou quando a tarefa foi mexida pela última vez. */
  at: string;
}

export interface Overview {
  attention: AttentionItem[];
  /** Pendências ainda abertas, as mais novas primeiro. */
  pending: PendingItem[];
  /** Tarefas em andamento, as mexidas mais recentemente primeiro. */
  doing: DoingItem[];
  /** True quando há mais tarefas em mãos do que o limite que a pessoa definiu. */
  overLimit: boolean;
  /** Pedidos ainda na Caixa de entrada. */
  newRequests: number;
  /** Tarefas ainda não começadas. */
  toStart: number;
}

function taskAttention(task: Task, now: Date, repositoryNames: ReadonlyMap<string, string>, proposeHomologation: boolean): AttentionItem[] {
  if (task.stage === 'done') return [];
  const items: AttentionItem[] = [];
  const taskId = task.id;

  if (task.dueOn) {
    const days = calendarDaysBetween(now, parseLocalDate(task.dueOn));
    if (days < 0) items.push({ kind: 'overdue', severity: 'danger', taskId, days: -days });
    else if (days <= DUE_SOON_DAYS) items.push({ kind: 'due-soon', severity: 'warning', taskId, days });
  }
  if (task.mixedChanges) {
    items.push({ kind: 'mixed-changes', severity: 'danger', taskId, count: task.mixedChanges.count });
  }
  if (task.clientValidation === 'rejected') items.push({ kind: 'client-rejected', severity: 'danger', taskId });
  if (task.clientValidation === 'waiting' && task.clientValidationSince) {
    const days = calendarDaysBetween(new Date(task.clientValidationSince), now);
    if (days >= CLIENT_WAITING_AFTER_DAYS) items.push({ kind: 'client-waiting', severity: 'warning', taskId, days });
  }
  if (task.stage === 'doing') {
    const days = calendarDaysBetween(new Date(task.lastActivityAt), now);
    if (days >= STALLED_AFTER_DAYS) items.push({ kind: 'stalled', severity: 'warning', taskId, days });
  }
  if (task.review.status === 'outdated') items.push({ kind: 'review-outdated', severity: 'warning', taskId });
  if (task.card?.arrivedAt) items.push({ kind: 'new-card', severity: 'today', taskId });
  const run = task.prevalidation;
  if (run && (run.status === 'done' || run.status === 'stale')) {
    const count = run.findings.filter((finding) => finding.section === 'questions' && !finding.verdict).length;
    if (count > 0) items.push({ kind: 'prevalidation-questions', severity: 'warning', taskId, count });
  }
  if (proposeHomologation && readyForHomologation(task)) items.push({ kind: 'homologation-ready', severity: 'today', taskId });
  return [...items, ...agentAttention(task), ...branchAttention(task, repositoryNames)];
}

/** A branch atrasada: com conflito sempre avisa; sem conflito, só depois de alguns commits. */
function branchAttention(task: Task, repositoryNames: ReadonlyMap<string, string>): AttentionItem[] {
  if (task.stage !== 'doing') return [];
  return task.repositories.flatMap((entry): AttentionItem[] => {
    const fresh = entry.freshness;
    if (!fresh || (fresh.conflicts.length === 0 && fresh.behind < BEHIND_AFTER_COMMITS)) return [];
    return [
      {
        kind: 'branch-behind',
        severity: 'warning',
        taskId: task.id,
        repository: repositoryNames.get(entry.repositoryId) ?? entry.repositoryId,
        base: fresh.base,
        behind: fresh.behind,
        conflicts: fresh.conflicts,
      },
    ];
  });
}

/**
 * O que os agentes deixaram para a pessoa. A correção pronta pede revisão até
 * a tarefa subir de novo depois dela: daí em diante, quem cuida é a subida.
 */
function agentAttention(task: Task): AttentionItem[] {
  const items: AttentionItem[] = [];
  const taskId = task.id;
  const fix = task.fix;
  const finished = fix?.finishedAt;
  const climbedSince = finished !== undefined && Object.values(task.promotions).some((promotion) => promotion.updatedAt !== undefined && promotion.updatedAt > finished);
  if (fix?.status === 'done' && !climbedSince) {
    const url = fix.branches.find((branch) => branch.pullRequest)?.pullRequest?.url;
    items.push(url ? { kind: 'fix-ready', severity: 'today', taskId, url } : { kind: 'fix-ready', severity: 'today', taskId });
  }
  if (fix?.status === 'failed') items.push({ kind: 'fix-failed', severity: 'warning', taskId });
  if (task.reproduction?.status === 'done' && task.reproduction.verdict === 'unclear') {
    items.push({ kind: 'reproduction-unclear', severity: 'warning', taskId });
  }
  for (const [environment, promotion] of Object.entries(task.promotions) as Array<[EnvironmentId, Promotion]>) {
    const review = promotion.aiReview;
    if (review?.status !== 'done' || review.overriddenAt || promotion.status === 'live') continue;
    if (review.verdict === 'blocking') items.push({ kind: 'ai-review', severity: 'danger', taskId, environment });
    else if (review.verdict === 'attention') items.push({ kind: 'ai-review', severity: 'warning', taskId, environment });
  }
  return items;
}

/** Só a última execução de cada pipeline conta: uma falha antiga que foi corrigida não é novidade. */
function failedPipelines(runs: readonly PipelineRun[]): AttentionItem[] {
  const latest = new Map<string, PipelineRun>();
  for (const run of runs) {
    const known = latest.get(run.pipelineId);
    if (!known || run.startedAt > known.startedAt) latest.set(run.pipelineId, run);
  }
  return [...latest.values()]
    .filter((run) => run.status === 'failed')
    .map((run) => ({ kind: 'pipeline-failed', severity: 'danger', pipelineId: run.pipelineId, runId: run.id }));
}

/** Um aviso por repositório com commits adiante que não voltaram para a dev e ainda sem pull request de volta. */
function driftAttention(snapshot: Snapshot, systemId: string | null): AttentionItem[] {
  return driftOf(snapshot, systemId).flatMap((drift): AttentionItem[] => {
    const open = drift.commits.filter((commit) => needsBringBack(commit) && (drift.bringBack?.[commit.sha]?.status ?? 'failed') === 'failed');
    return open.length > 0 ? [{ kind: 'environment-drift', severity: 'warning', repositoryId: drift.repositoryId, repository: drift.repository.name, count: open.length }] : [];
  });
}

/** O que bloqueia uma entrega vem primeiro, depois o que está marcado para hoje, depois o que só está atrasado. */
function attentionWeight(item: AttentionItem): number {
  const days = 'days' in item ? item.days : 0;
  if (item.severity === 'danger') return 2000 + days;
  if (item.severity === 'today') return 1000;
  return days;
}

/** Subidas que a pessoa marcou, as mais próximas primeiro. */
export function upcomingPromotions(snapshot: Pick<Snapshot, 'tasks'>, systemId: string | null): UpcomingPromotion[] {
  return snapshot.tasks
    .filter((task) => systemId === null || task.systemId === systemId)
    .flatMap((task) =>
      ENVIRONMENT_ORDER.flatMap((environment): UpcomingPromotion[] => {
        const promotion = task.promotions[environment];
        return promotion.status === 'scheduled' && promotion.scheduledFor
          ? [{ taskId: task.id, environment, at: promotion.scheduledFor }]
          : [];
      }),
    )
    .sort((a, b) => a.at.localeCompare(b.at));
}

export function buildOverview(snapshot: Snapshot, now: Date, systemId: string | null): Overview {
  const inSystem = (id: string | undefined): boolean => systemId === null || id === systemId;
  const tasks = snapshot.tasks.filter((task) => inSystem(task.systemId));
  const pipelineIds = new Set(snapshot.pipelines.filter((p) => inSystem(p.systemId)).map((p) => p.id));
  const runs = snapshot.runs.filter((run) => pipelineIds.has(run.pipelineId));

  const today = upcomingPromotions(snapshot, systemId)
    .filter((promotion) => isSameDay(new Date(promotion.at), now))
    .map((promotion): AttentionItem => ({ kind: 'promotion-today', severity: 'today', ...promotion }));

  const propose = snapshot.features.promote && autoPromoteModeOf(snapshot) === 'propor';
  const repositoryNames = new Map(snapshot.repositories.map((repository) => [repository.id, repository.name]));
  const attention = [...failedPipelines(runs), ...driftAttention(snapshot, systemId), ...today, ...tasks.flatMap((task) => taskAttention(task, now, repositoryNames, propose))].sort(
    (a, b) => attentionWeight(b) - attentionWeight(a),
  );

  // Um card que só agrupa outros da pessoa (a Feature com as histórias dela) não é mais uma tarefa em mãos.
  const doing = workTasks(tasks)
    .filter((task) => task.stage === 'doing')
    .map((task): DoingItem => ({ taskId: task.id, note: task.stoppedAt?.note, at: task.stoppedAt?.at ?? task.lastActivityAt }))
    .sort((a, b) => b.at.localeCompare(a.at));

  return {
    attention,
    pending: openPending(snapshot, systemId),
    doing,
    overLimit: doing.length > snapshot.settings.maxTasksInProgress,
    // Um pedido que ninguém pôs ainda num sistema pertence a todas as visões.
    newRequests: snapshot.inbox.filter((item) => item.systemId === undefined || inSystem(item.systemId)).length,
    toStart: tasks.filter((task) => task.stage === 'todo').length,
  };
}
