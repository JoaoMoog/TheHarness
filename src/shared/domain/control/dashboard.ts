import type { Pipeline, PipelineRun, Release, Task } from '../model';
import type { Snapshot } from '../snapshot';
import type { BoardItem, ReleaseBoard } from '../delivery/release-board';
import type { BoardRow } from '../delivery/pipeline-board';
import type { TeamMember } from '../delivery/team-view';
import { rowOf } from '../delivery/pipeline-board';
import { hasConsent } from '../delivery/release';
import { followUps } from '../tasks/follow-up';

/**
 * O Dashboard (0.124.0, lista aprovada pelo João em 19/12): só o que responde a uma pergunta de quem abre o app,
 * na ordem de importância. O que espera você, se produção está bem, o que sobe hoje, a homologação, as pipelines
 * que quebraram, o time (com quem está travado), as tarefas paradas e as branches sem uso. Tudo aqui só lê.
 */

/* ------------------------------------------------------------ produção */

/** Quantas horas depois de subir a Subida ainda conta como "a última". */
const LAST_RELEASE_HOURS = 72;

/** A última Subida que foi para produção e deixou produção pior (pela conferida da saúde), se houver. */
export function worseAfterRelease(releases: readonly Release[], now: Date): Release | undefined {
  const live = releases
    .filter((release) => release.status === 'live' && release.health)
    .sort((a, b) => (b.health?.startedAt ?? '').localeCompare(a.health?.startedAt ?? ''));
  const last = live[0];
  if (!last?.health) return undefined;
  if (now.getTime() - new Date(last.health.startedAt).getTime() > LAST_RELEASE_HOURS * 3_600_000) return undefined;
  const { verdict, worst } = last.health;
  return verdict === 'bad' || verdict === 'attention' || worst === 'bad' ? last : undefined;
}

/* --------------------------------------------------------- o que sobe */

export type ReleaseIssue = 'consent' | 'conflict' | 'failing' | 'missed' | 'emergency' | 'guard';

export interface NextRelease {
  release: Release;
  /** O que falta ou pede cuidado; vazio quando está pronta. */
  issues: ReleaseIssue[];
  /** Tarefas da Subida sem o de acordo. */
  noConsent: number;
}

/** A próxima Subida e o que falta para ela: de acordo, conflito, execução que falhou, emergencial. */
export function nextRelease(board: Pick<ReleaseBoard, 'next'>, releases: readonly Release[], tasks: readonly Task[]): NextRelease | undefined {
  const release = board.next ? releases.find((each) => each.id === board.next?.releaseId) : undefined;
  if (!release) return undefined;
  const noConsent = release.taskIds.map((id) => tasks.find((task) => task.id === id)).filter((task): task is Task => Boolean(task) && !hasConsent(task!)).length;
  const issues: ReleaseIssue[] = [];
  if (release.status === 'conflict') issues.push('conflict');
  if (release.status === 'pipeline-failed' || release.status === 'failed') issues.push('failing');
  if (release.status === 'missed') issues.push('missed');
  if (release.guard && release.guard.findings.length > 0 && !release.guard.accepted) issues.push('guard');
  if (noConsent > 0) issues.push('consent');
  if (release.emergency || release.hotfix) issues.push('emergency');
  return { release, issues, noConsent };
}

/** Coisas que seguram a Subida (a emergencial só avisa). */
export const blocksRelease = (issue: ReleaseIssue): boolean => issue !== 'emergency';

/* --------------------------------------------------------- homologação */

export interface HomologLine {
  item: BoardItem;
  /** Dias desde que entrou em homologação. */
  days?: number;
  /** Sem o de acordo de quem pediu (só nas da pessoa, que o app sabe). */
  noConsent: boolean;
}

/** O que está em homologação, há quanto tempo e o que pede atenção: esquecida, sem de acordo, choque de arquivos. */
export function homologLines(board: Pick<ReleaseBoard, 'columns'>, tasks: readonly Task[], now: Date): HomologLine[] {
  return board.columns.testing
    .map((item): HomologLine => {
      const task = item.taskId ? tasks.find((each) => each.id === item.taskId) : undefined;
      const days = item.since ? Math.max(0, Math.floor((now.getTime() - new Date(item.since).getTime()) / 86_400_000)) : undefined;
      return { item, ...(days !== undefined ? { days } : {}), noConsent: Boolean(task) && !hasConsent(task!) };
    })
    .sort((a, b) => attention(b) - attention(a) || (b.days ?? 0) - (a.days ?? 0));
}

const attention = (line: HomologLine): number => Number(Boolean(line.item.stale)) * 4 + Number(Boolean(line.item.clash)) * 2 + Number(line.noConsent);

/* ----------------------------------------------------------- pipelines */

/** Só as pipelines cuja última execução falhou, a mais recente primeiro, com a etapa onde parou. */
export function failingPipelines(pipelines: readonly Pipeline[], runs: readonly PipelineRun[]): BoardRow[] {
  return pipelines
    .map((pipeline) => rowOf(pipeline, runs))
    .filter((row) => row.state === 'failed')
    .sort((a, b) => (b.run?.startedAt ?? '').localeCompare(a.run?.startedAt ?? ''));
}

/* ---------------------------------------------------------------- time */

/** Quem está travado: com pipeline quebrada, ou com trabalho aberto e sem mexer há dias. */
export function isStuck(member: Pick<TeamMember, 'counts' | 'pulse' | 'fronts' | 'loose'>): boolean {
  if (member.counts.failed > 0) return true;
  return member.pulse === 'quiet' && (member.fronts.length > 0 || member.loose.length > 0);
}

/** O time com quem está travado primeiro; depois, quem mexeu por último. */
export function teamOrder<T extends Pick<TeamMember, 'counts' | 'pulse' | 'fronts' | 'loose' | 'lastAt'>>(members: readonly T[]): T[] {
  return [...members].sort((a, b) => Number(isStuck(b)) - Number(isStuck(a)) || b.lastAt.localeCompare(a.lastAt));
}

/* ------------------------------------------------------- tarefas paradas */

export interface StalledTask {
  task: Task;
  days: number;
}

/** As tarefas da pessoa que não andam há dias (as mesmas que a caixa chama de "parada"), a mais parada primeiro. */
export function stalledTasks(snapshot: Pick<Snapshot, 'tasks'>, now: Date, systemId: string | null): StalledTask[] {
  return followUps(snapshot, now, systemId)
    .flatMap((item): StalledTask[] => {
      const stalled = item.reasons.find((reason) => reason.kind === 'stalled');
      return stalled && stalled.kind === 'stalled' ? [{ task: item.task, days: stalled.days }] : [];
    })
    .sort((a, b) => b.days - a.days);
}
