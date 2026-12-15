import type { Snapshot } from '../snapshot';
import { incidentGroups } from '../delivery/incident';
import { buildRoute, currentStop } from '../tasks/route';
import { waitingReviews } from '../review/review-requests';
import { openTasks, upcomingReleases } from './room';

/**
 * "Mapa do caminho" (0.47.0): o caminho inteiro do trabalho, de ponta a ponta,
 * em sete passos, cada um com quantas coisas estão nele agora. Uma figura que
 * explica o app em dez segundos: de onde vem o trabalho, por onde ele passa e
 * onde cada passo fica no Maestro.
 *
 * Cada tarefa conta uma vez, no passo em que está (a primeira parada do
 * caminho dela que não terminou). Pedidos, Subidas e erros em produção contam
 * à parte, porque não são tarefas.
 */

export type MapStepId = 'request' | 'card' | 'code' | 'review' | 'environments' | 'release' | 'production';

export const MAP_STEPS: readonly MapStepId[] = ['request', 'card', 'code', 'review', 'environments', 'release', 'production'];

export interface MapStep {
  id: MapStepId;
  /** Quantas coisas estão neste passo agora. */
  count: number;
  /** Algo neste passo pede a pessoa (um erro em produção, uma revisão pedida, uma tarefa com problema). */
  attention: boolean;
  /** Um número a mais, quando ajuda: os PRs de colegas para você revisar, quando a próxima Subida sai. */
  extra?: { kind: 'reviews'; count: number } | { kind: 'next-release'; at: string };
}

export function workMap(snapshot: Snapshot, now: Date, systemId: string | null): MapStep[] {
  const inSystem = (candidate: string | undefined): boolean => systemId === null || candidate === undefined || candidate === systemId;
  const counts: Record<MapStepId, number> = { request: 0, card: 0, code: 0, review: 0, environments: 0, release: 0, production: 0 };
  const attention = new Set<MapStepId>();

  counts.request = snapshot.inbox.filter((item) => inSystem(item.systemId)).length;

  for (const task of openTasks(snapshot, systemId)) {
    if (task.stage === 'todo') {
      counts.card += 1;
      continue;
    }
    const stop = currentStop(buildRoute(task));
    const step: MapStepId = !stop ? 'release' : stop.id === 'code' ? 'code' : stop.id === 'review' ? 'review' : stop.id === 'prod' ? 'release' : 'environments';
    counts[step] += 1;
    if (stop?.state === 'problem') attention.add(step);
  }

  const reviews = waitingReviews(snapshot, systemId).length;
  if (reviews > 0) attention.add('review');

  const next = upcomingReleases(snapshot, now).find(
    (release) => systemId === null || release.taskIds.some((id) => snapshot.tasks.find((task) => task.id === id)?.systemId === systemId),
  );

  counts.production = incidentGroups((snapshot.incidents ?? []).filter((incident) => inSystem(incident.systemId))).filter((group) => group.active).length;
  if (counts.production > 0) attention.add('production');

  return MAP_STEPS.map((id) => {
    const extra: MapStep['extra'] =
      id === 'review' && reviews > 0 ? { kind: 'reviews', count: reviews } : id === 'release' && next?.scheduledFor ? { kind: 'next-release', at: next.scheduledFor } : undefined;
    return { id, count: counts[id], attention: attention.has(id), ...(extra ? { extra } : {}) };
  });
}
