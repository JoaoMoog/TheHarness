import type { Snapshot } from '../../domain/snapshot';
import type { NewsItem } from '../../domain/tasks/news';
import { t } from '../textos';

/**
 * Uma novidade numa linha: de quem é (a tarefa, o pull request, a pipeline) e
 * o que aconteceu. A tela Hoje mostra assim, e é assim que ela vai para a IA
 * resumir. `null` quando o que ela cita não existe mais.
 */
export function newsLine(item: NewsItem, snapshot: Pick<Snapshot, 'tasks' | 'reviewRequests' | 'runs' | 'pipelines' | 'releases'>): { title: string; reason: string } | null {
  const l = t.news.line;
  switch (item.kind) {
    case 'review-waiting': {
      const request = snapshot.reviewRequests?.find((candidate) => candidate.id === item.requestId);
      return request ? { title: request.title, reason: l.reviewWaiting(request.author) } : null;
    }
    case 'build-broke': {
      const run = snapshot.runs.find((candidate) => candidate.id === item.runId);
      if (!run) return null;
      const pipeline = snapshot.pipelines.find((candidate) => candidate.id === run.pipelineId);
      const task = item.taskId ? snapshot.tasks.find((candidate) => candidate.id === item.taskId) : undefined;
      const summary = run.failure?.status === 'done' ? run.failure.summary : undefined;
      return {
        title: task?.title ?? pipeline?.name ?? l.aPipeline,
        reason: summary ? l.buildBrokeBecause(summary) : l.buildBroke(pipeline?.name ?? l.aPipeline, run.branch),
      };
    }
    case 'release-live':
    case 'release-failed': {
      const release = snapshot.releases.find((candidate) => candidate.id === item.releaseId);
      return release ? { title: release.name, reason: item.kind === 'release-live' ? l.releaseLive : l.releaseFailed } : null;
    }
    default: {
      const task = snapshot.tasks.find((candidate) => candidate.id === item.taskId);
      if (!task) return null;
      const title = task.cardId === undefined ? task.title : `${task.cardId} · ${task.title}`;
      switch (item.kind) {
        case 'card-arrived':
          return { title, reason: task.priority === 1 ? l.cardArrivedUrgent : l.cardArrived };
        case 'card-changed':
          return { title, reason: l.cardChanged(item.fields.map((field) => t.news.fields[field]).join(', ')) };
        case 'fix-ready':
          return { title, reason: l.fixReady };
        case 'fix-failed':
          return { title, reason: l.fixFailed };
        case 'questions':
          return { title, reason: l.questions(item.count, task.requestedBy) };
        case 'promoted':
          return { title, reason: l.promoted(t.environment[item.environment]) };
        case 'promotion-failed':
          return { title, reason: l.promotionFailed(t.environment[item.environment]) };
      }
    }
  }
}
