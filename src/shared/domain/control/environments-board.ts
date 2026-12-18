import type { Snapshot } from '../snapshot';
import type { EnvironmentId } from '../model';
import { ENVIRONMENT_ORDER } from '../model';
import type { PromotionStatus, Task } from '../tasks/model';
import { workTasks } from '../tasks/card-tree';

/**
 * O painel dos ambientes no alto da Sala (0.115.0, pedido do João: "a Sala de
 * controle pode ter um controle sobre tudo que está acontecendo nos ambientes...
 * como se fosse um dashboard"). Para cada ambiente, o que está lá agora, o que
 * está subindo e o que falhou, pelo caminho de cada tarefa (`promotions`).
 *
 * "Está lá" é o lugar mais adiantado aonde a tarefa chegou: uma tarefa em
 * produção não conta também em homologação e em desenvolvimento. Em produção,
 * só o que subiu nos últimos dias, para o número não crescer para sempre.
 */

/** Os estados de uma subida que ainda está a caminho do ambiente. */
const MOVING: ReadonlySet<PromotionStatus> = new Set(['scheduled', 'reviewing', 'pr-open', 'waiting-pipeline', 'pipeline-running']);
/** Os estados que pedem alguém: a pipeline falhou ou a revisão da IA segurou. */
const STUCK: ReadonlySet<PromotionStatus> = new Set(['pipeline-failed', 'review-blocked']);
/** Quantos dias uma tarefa que chegou a produção aparece no painel. */
export const PROD_DAYS = 7;

export type EnvironmentTone = 'bad' | 'moving' | 'ok' | 'empty';

export interface EnvironmentSummary {
  environment: EnvironmentId;
  /** O que está neste ambiente agora (e não foi adiante), o mais recente primeiro. */
  here: Task[];
  /** O que está subindo para cá. */
  moving: Task[];
  /** O que tentou subir para cá e parou (pipeline falhou, revisão segurou). */
  stuck: Task[];
  tone: EnvironmentTone;
}

const stamp = (task: Task, environment: EnvironmentId): string => task.promotions[environment].updatedAt ?? task.lastActivityAt;

/** O ambiente mais adiantado aonde a tarefa chegou, ou nenhum. */
export function furthestLive(task: Task): EnvironmentId | undefined {
  return [...ENVIRONMENT_ORDER].reverse().find((environment) => task.promotions[environment].status === 'live');
}

export function environmentsBoard(snapshot: Pick<Snapshot, 'tasks'>, now: Date, systemId: string | null): EnvironmentSummary[] {
  const tasks = workTasks(snapshot.tasks.filter((task) => !task.archivedAt && (systemId === null || task.systemId === systemId)));
  const since = now.getTime() - PROD_DAYS * 86_400_000;
  return ENVIRONMENT_ORDER.map((environment) => {
    const here = tasks
      .filter((task) => furthestLive(task) === environment)
      .filter((task) => environment !== 'prod' || Date.parse(stamp(task, 'prod')) >= since)
      // Em desenvolvimento e homologação, o que já foi concluído no board não está mais "lá" esperando.
      .filter((task) => environment === 'prod' || task.stage !== 'done')
      .sort((a, b) => stamp(b, environment).localeCompare(stamp(a, environment)));
    const moving = tasks.filter((task) => MOVING.has(task.promotions[environment].status));
    const stuck = tasks.filter((task) => STUCK.has(task.promotions[environment].status));
    const tone: EnvironmentTone = stuck.length > 0 ? 'bad' : moving.length > 0 ? 'moving' : here.length > 0 ? 'ok' : 'empty';
    return { environment, here, moving, stuck, tone };
  });
}
