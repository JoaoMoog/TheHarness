import type { Snapshot } from '../snapshot';
import type { ReleaseStatus, TaskStage } from '../model';
import { forApproval } from './room';
import { toLocalDateString } from '../../kernel/time';

/**
 * A máquina do tempo da Sala (ideia 7, 15/12): de tempos em tempos o app guarda
 * um retrato pequeno da Sala (pipelines, Subidas, erros em produção, o que está
 * em andamento e quanto espera por você), só quando algo mudou, e mantém 90
 * dias. A régua do modal leva a "ontem 15h" e mostra a Sala como estava. Só
 * leitura do passado: nada é refeito nem enviado.
 */

/** Por quanto tempo os retratos ficam guardados. */
export const TIMELINE_DAYS = 90;
/** De quanto em quanto tempo o app confere se a Sala mudou. */
export const TIMELINE_EVERY_MS = 5 * 60_000;

/** Quantos itens de cada tipo entram num retrato: o que cabe na Sala. */
const KEEP = { pipelines: 12, releases: 6, errors: 8, incidents: 5, doing: 8 } as const;

export type FramePipelineStatus = 'ok' | 'failed' | 'running';

export interface RoomFrame {
  at: string;
  /** A última execução de cada pipeline. */
  pipelines: Array<{ name: string; status: FramePipelineStatus }>;
  /** As Subidas que estavam andando ou mudaram nas últimas 24 horas. */
  releases: Array<{ name: string; status: ReleaseStatus; scheduledFor?: string }>;
  /** Os serviços com erro nos logs ou monitor em alerta (Datadog). */
  errors: Array<{ service: string; count: number; alert: boolean }>;
  /** Os erros em produção abertos (alarmes do CloudWatch ou monitores do Datadog). */
  incidents: Array<{ alarm: string }>;
  /** O que estava em andamento. */
  doing: Array<{ title: string; card?: number; stage: TaskStage }>;
  /** Quanto esperava por você: aprovações e pull requests para revisar. */
  waiting: number;
  /** Quantos agentes trabalhavam. */
  agents: number;
}

const RELEASE_ACTIVE: ReadonlySet<ReleaseStatus> = new Set(['scheduled', 'preparing', 'armed', 'conflict', 'pr-open', 'waiting-pipeline', 'pipeline-running', 'pipeline-failed', 'missed']);

/** O retrato da Sala agora. */
export function frameOf(snapshot: Snapshot, now: Date): RoomFrame {
  const at = now.toISOString();
  const latestRun = new Map<string, { status: FramePipelineStatus; startedAt: string }>();
  for (const run of snapshot.runs) {
    const known = latestRun.get(run.pipelineId);
    if (known && known.startedAt >= run.startedAt) continue;
    latestRun.set(run.pipelineId, { status: run.status === 'succeeded' ? 'ok' : run.status === 'failed' ? 'failed' : 'running', startedAt: run.startedAt });
  }
  const pipelines = [...latestRun.entries()]
    .map(([id, run]) => ({ name: snapshot.pipelines.find((pipeline) => pipeline.id === id)?.name ?? id, status: run.status }))
    .sort((a, b) => order(a.status) - order(b.status) || a.name.localeCompare(b.name, 'pt-BR'))
    .slice(0, KEEP.pipelines);
  const dayAgo = now.getTime() - 86_400_000;
  const releases = (snapshot.releases ?? [])
    .filter((release) => RELEASE_ACTIVE.has(release.status) || Date.parse(release.updatedAt ?? release.createdAt) >= dayAgo)
    .slice(0, KEEP.releases)
    .map((release) => ({ name: release.name, status: release.status, ...(release.scheduledFor ? { scheduledFor: release.scheduledFor } : {}) }));
  const errors = (snapshot.datadog?.services ?? [])
    .filter((service) => (service.errors ?? 0) > 0 || service.state === 'alert')
    .sort((a, b) => Number(b.state === 'alert') - Number(a.state === 'alert') || (b.errors ?? 0) - (a.errors ?? 0))
    .slice(0, KEEP.errors)
    .map((service) => ({ service: service.name, count: service.errors ?? 0, alert: service.state === 'alert' }));
  const incidents = (snapshot.incidents ?? [])
    .filter((incident) => !incident.clearedAt && incident.status !== 'ignored' && !incident.war?.closedAt)
    .slice(0, KEEP.incidents)
    .map((incident) => ({ alarm: incident.alarm }));
  const doing = snapshot.tasks
    .filter((task) => task.stage === 'doing' || task.stage === 'homologation' || task.stage === 'ready')
    .slice(0, KEEP.doing)
    .map((task) => ({ title: task.title, ...(task.cardId ? { card: task.cardId } : {}), stage: task.stage }));
  const waiting = forApproval(snapshot, now, null).length + (snapshot.reviewRequests ?? []).length;
  const agents = snapshot.agentQueue?.running.length ?? 0;
  return { at, pipelines, releases, errors, incidents, doing, waiting, agents };
}

const order = (status: FramePipelineStatus): number => (status === 'failed' ? 0 : status === 'running' ? 1 : 2);

/** O que diz se a Sala mudou: o retrato sem a hora. A contagem de erros conta em faixas, para não guardar a cada erro a mais. */
export function frameKey(frame: RoomFrame): string {
  const band = (count: number): number => (count === 0 ? 0 : count < 10 ? 1 : count < 50 ? 2 : count < 200 ? 3 : 4);
  const { at: _at, errors, ...rest } = frame;
  return JSON.stringify({ ...rest, errors: errors.map((error) => ({ ...error, count: band(error.count) })) });
}

/** O retrato que vale para um momento: o último guardado até ele. */
export function frameAt(frames: readonly RoomFrame[], at: string): RoomFrame | undefined {
  let found: RoomFrame | undefined;
  for (const frame of frames) {
    if (frame.at <= at && (!found || frame.at > found.at)) found = frame;
  }
  return found;
}

/** O dia local de um momento ("2026-12-14"). */
export const dayOf = (iso: string): string => toLocalDateString(new Date(iso));

/** O que aconteceu entre um retrato e o seguinte: os pontinhos da régua. */
export type TimeMarkKind = 'release' | 'error' | 'pipeline' | 'task';

export interface TimeMark {
  at: string;
  kind: TimeMarkKind;
  /** O nome do que mudou (a Subida, o serviço, a pipeline, a tarefa). */
  name: string;
  /** O que aconteceu com ele. */
  what: 'live' | 'release-failed' | 'release-started' | 'errors-started' | 'alarm' | 'pipeline-failed' | 'pipeline-fixed' | 'task-moved';
}

/** Os acontecimentos entre retratos seguidos, na ordem do tempo. */
export function marksOf(frames: readonly RoomFrame[]): TimeMark[] {
  const sorted = [...frames].sort((a, b) => a.at.localeCompare(b.at));
  const marks: TimeMark[] = [];
  for (let index = 1; index < sorted.length; index += 1) {
    const before = sorted[index - 1]!;
    const now = sorted[index]!;
    for (const release of now.releases) {
      const was = before.releases.find((each) => each.name === release.name);
      if (was?.status === release.status) continue;
      if (release.status === 'live') marks.push({ at: now.at, kind: 'release', name: release.name, what: 'live' });
      else if (release.status === 'failed' || release.status === 'pipeline-failed') marks.push({ at: now.at, kind: 'release', name: release.name, what: 'release-failed' });
      else if (!was) marks.push({ at: now.at, kind: 'release', name: release.name, what: 'release-started' });
    }
    for (const error of now.errors) {
      const was = before.errors.find((each) => each.service === error.service);
      if (!was) marks.push({ at: now.at, kind: 'error', name: error.service, what: error.alert ? 'alarm' : 'errors-started' });
      else if (error.alert && !was.alert) marks.push({ at: now.at, kind: 'error', name: error.service, what: 'alarm' });
    }
    for (const incident of now.incidents) {
      if (!before.incidents.some((each) => each.alarm === incident.alarm)) marks.push({ at: now.at, kind: 'error', name: incident.alarm, what: 'alarm' });
    }
    for (const pipeline of now.pipelines) {
      const was = before.pipelines.find((each) => each.name === pipeline.name);
      if (pipeline.status === 'failed' && was?.status !== 'failed') marks.push({ at: now.at, kind: 'pipeline', name: pipeline.name, what: 'pipeline-failed' });
      else if (pipeline.status === 'ok' && was?.status === 'failed') marks.push({ at: now.at, kind: 'pipeline', name: pipeline.name, what: 'pipeline-fixed' });
    }
    for (const task of now.doing) {
      const was = before.doing.find((each) => each.title === task.title);
      if (was && was.stage !== task.stage) marks.push({ at: now.at, kind: 'task', name: task.title, what: 'task-moved' });
    }
  }
  return marks;
}

/** Um retrato guardado, conferido: o que não tem a forma certa fica de fora. */
export function readFrame(value: unknown): RoomFrame | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw['at'] !== 'string' || Number.isNaN(Date.parse(raw['at']))) return null;
  const list = (key: string): Array<Record<string, unknown>> => (Array.isArray(raw[key]) ? (raw[key] as unknown[]).filter((each): each is Record<string, unknown> => typeof each === 'object' && each !== null) : []);
  const text = (value: unknown): string => (typeof value === 'string' ? value : '');
  return {
    at: raw['at'],
    pipelines: list('pipelines').flatMap((each) => (text(each['name']) && (each['status'] === 'ok' || each['status'] === 'failed' || each['status'] === 'running') ? [{ name: text(each['name']), status: each['status'] }] : [])),
    releases: list('releases').flatMap((each) => (text(each['name']) && text(each['status']) ? [{ name: text(each['name']), status: each['status'] as ReleaseStatus, ...(text(each['scheduledFor']) ? { scheduledFor: text(each['scheduledFor']) } : {}) }] : [])),
    errors: list('errors').flatMap((each) => (text(each['service']) ? [{ service: text(each['service']), count: Number(each['count']) || 0, alert: each['alert'] === true }] : [])),
    incidents: list('incidents').flatMap((each) => (text(each['alarm']) ? [{ alarm: text(each['alarm']) }] : [])),
    doing: list('doing').flatMap((each) =>
      text(each['title']) ? [{ title: text(each['title']), ...(typeof each['card'] === 'number' ? { card: each['card'] } : {}), stage: (['todo', 'doing', 'homologation', 'ready', 'done'].includes(text(each['stage'])) ? text(each['stage']) : 'doing') as TaskStage }] : [],
    ),
    waiting: Number(raw['waiting']) || 0,
    agents: Number(raw['agents']) || 0,
  };
}

/** Os dias que ainda valem: os dos últimos 90 dias, contando de hoje. */
export function keptDay(day: string, now: Date): boolean {
  const limit = new Date(now.getTime() - TIMELINE_DAYS * 86_400_000);
  return day >= toLocalDateString(limit);
}

/** O que o modal recebe: os dias com retrato, os retratos do dia escolhido e os acontecimentos dele. */
export interface TimelineDay {
  /** Os dias com algum retrato, do mais novo ao mais velho. */
  days: string[];
  day: string;
  frames: RoomFrame[];
  marks: TimeMark[];
}

/** Monta a resposta do modal a partir dos retratos de um dia (e do último do dia anterior, para o começo do dia). */
export function timelineDay(days: readonly string[], day: string, frames: readonly RoomFrame[], before?: RoomFrame): TimelineDay {
  const sorted = [...frames].sort((a, b) => a.at.localeCompare(b.at));
  const marks = marksOf(before ? [before, ...sorted] : sorted).filter((mark) => dayOf(mark.at) === day);
  return { days: [...days].sort().reverse(), day, frames: before ? [before, ...sorted] : sorted, marks };
}
