import type { Snapshot } from '../snapshot';
import { incidentGroups } from '../delivery/incident';
import { isSameDay, startOfDay } from '../../kernel/time';
import { needsMe } from './needs-me';
import { openTasks, upcomingReleases } from './room';

/**
 * "Uma frase no alto da Sala" (0.47.0): o dia resumido numa linha, feita por
 * regra (sem IA, sem custo). Primeiro o que está mal (produção, pipeline que
 * falhou hoje), depois o que é da pessoa (o que espera por ela) e por fim o que
 * vem (a Subida de hoje ou de amanhã). Sem nada disso, diz que está tudo calmo.
 *
 * As telas escrevem a frase e decidem para onde cada pedaço leva; aqui só se
 * decide o que entra e em que ordem.
 */

export type DayPart =
  | { kind: 'production'; count: number }
  | { kind: 'failed'; count: number }
  | { kind: 'waiting'; count: number; urgent: number }
  | { kind: 'release'; releaseId: string; at: string; when: 'today' | 'tomorrow' }
  | { kind: 'tasks'; count: number };

export type DayTone = 'bad' | 'warn' | 'calm';

export interface DaySentence {
  /** A cor do ponto que abre a frase: vermelho quando algo está mal, âmbar quando algo espera a pessoa. */
  tone: DayTone;
  /** Na ordem em que entram na frase; vazia quando nada merece ser dito (o dia calmo). */
  parts: DayPart[];
}

/** No máximo três pedaços: mais que isso deixa de ser uma frase. */
export const DAY_PARTS = 3;

const inSystemOf =
  (systemId: string | null) =>
  (candidate: string | undefined): boolean =>
    systemId === null || candidate === undefined || candidate === systemId;

/** Os erros em produção ativos (agrupados como na caixa), do sistema escolhido. */
export function productionErrors(snapshot: Pick<Snapshot, 'incidents'>, systemId: string | null): number {
  const inSystem = inSystemOf(systemId);
  return incidentGroups((snapshot.incidents ?? []).filter((incident) => inSystem(incident.systemId))).filter((group) => group.active).length;
}

/** As pipelines cuja última execução de hoje falhou: se ela já passou de novo, não conta. */
export function failedToday(snapshot: Pick<Snapshot, 'pipelines' | 'runs'>, now: Date, systemId: string | null): number {
  const inSystem = inSystemOf(systemId);
  const pipelineSystem = new Map(snapshot.pipelines.map((pipeline) => [pipeline.id, pipeline.systemId]));
  const lastToday = new Map<string, (typeof snapshot.runs)[number]>();
  for (const run of snapshot.runs) {
    if (!isSameDay(new Date(run.startedAt), now) || !inSystem(pipelineSystem.get(run.pipelineId))) continue;
    const seen = lastToday.get(run.pipelineId);
    if (!seen || seen.startedAt < run.startedAt) lastToday.set(run.pipelineId, run);
  }
  return [...lastToday.values()].filter((run) => run.status === 'failed').length;
}

export function daySentence(snapshot: Snapshot, now: Date, systemId: string | null): DaySentence {
  const parts: DayPart[] = [];

  const production = productionErrors(snapshot, systemId);
  if (production > 0) parts.push({ kind: 'production', count: production });

  const failed = failedToday(snapshot, now, systemId);
  if (failed > 0) parts.push({ kind: 'failed', count: failed });

  const waiting = needsMe(snapshot, now, systemId);
  if (waiting.length > 0) parts.push({ kind: 'waiting', count: waiting.length, urgent: waiting.filter((item) => item.tone === 'danger').length });

  const tomorrow = new Date(startOfDay(now).getTime() + 36 * 3_600_000);
  const next = upcomingReleases(snapshot, now).find(
    (release) => systemId === null || release.taskIds.some((id) => snapshot.tasks.find((task) => task.id === id)?.systemId === systemId),
  );
  if (next?.scheduledFor) {
    const at = new Date(next.scheduledFor);
    if (isSameDay(at, now)) parts.push({ kind: 'release', releaseId: next.id, at: next.scheduledFor, when: 'today' });
    else if (isSameDay(at, tomorrow)) parts.push({ kind: 'release', releaseId: next.id, at: next.scheduledFor, when: 'tomorrow' });
  }

  // Nada mal e nada esperando: a frase diz o tamanho do trabalho, para não ficar vazia.
  if (parts.length === 0 || (parts.length === 1 && parts[0]!.kind === 'release')) {
    const tasks = openTasks(snapshot, systemId).length;
    if (tasks > 0) parts.push({ kind: 'tasks', count: tasks });
  }

  const tone: DayTone = production > 0 || failed > 0 ? 'bad' : waiting.length > 0 ? 'warn' : 'calm';
  return { tone, parts: parts.slice(0, DAY_PARTS) };
}
