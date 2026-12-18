import type { Pipeline, PipelineStage } from './model';
import type { Task } from '../model';
import type { ScheduleTarget } from './schedule-slots';
import { isoToZoned } from './release';
import { stageForEnvironment, stagesSkipped, stagesToSkipFor } from './pipeline';

/**
 * Gestão de release (18/12, pedido do João): subir com liberdade. A pessoa
 * escolhe a branch, a pipeline e as etapas; homologação já vem até a etapa
 * que publica em homologação (o "H") e sobe na hora; produção sobe a partir
 * das 18 h, e antes disso fica marcada como subida emergencial, com motivo.
 */

/** A escolha da pessoa para uma pipeline: quais etapas ficam de fora (pelos ids). */
export interface PipelinePick {
  pipelineId: string;
  skipStageIds: string[];
}

/** A subida emergencial: produção fora da janela das 18 h, com o motivo de quem marcou. */
export interface EmergencyRelease {
  reason: string;
  at: string;
}

/** Produção sobe a partir desta hora (Brasília). Antes disso é emergencial. */
export const PROD_WINDOW_HOUR = 18;

/** A hora (0–23) de um instante no relógio de Brasília. */
export function hourInZone(at: string): number {
  return Number(isoToZoned(new Date(at)).slice(11, 13));
}

/** Produção antes das 18 h: subida emergencial. */
export function isEmergency(at: string): boolean {
  return hourInZone(at) < PROD_WINDOW_HOUR;
}

/** As etapas que já vêm marcadas: homologação até a etapa que publica nela; produção sem os deploys dos outros ambientes. */
export function defaultPick(pipeline: Pipeline, target: ScheduleTarget): PipelinePick {
  if (target === 'hml') {
    const deploy = stageForEnvironment(pipeline, 'hml');
    return { pipelineId: pipeline.id, skipStageIds: deploy ? stagesSkipped(pipeline, deploy.id).map((stage) => stage.id) : [] };
  }
  const names = new Set(stagesToSkipFor(pipeline, 'prod', { skipOtherDeploys: true }) ?? []);
  return { pipelineId: pipeline.id, skipStageIds: pipeline.stages.filter((stage) => names.has(stage.technicalName)).map((stage) => stage.id) };
}

/** As etapas que rodam, na ordem da pipeline. */
export function chosenStages(pipeline: Pipeline, pick: PipelinePick): PipelineStage[] {
  const skip = new Set(pick.skipStageIds);
  return pipeline.stages.filter((stage) => !skip.has(stage.id));
}

/** Os nomes técnicos das etapas puladas: o que vai para o Azure. */
export function skipNamesOf(pipeline: Pipeline, pick: PipelinePick): string[] {
  const skip = new Set(pick.skipStageIds);
  return pipeline.stages.filter((stage) => skip.has(stage.id)).map((stage) => stage.technicalName);
}

/** A última etapa que roda: o "até" da execução. */
export function lastChosenStage(pipeline: Pipeline, pick: PipelinePick): PipelineStage | undefined {
  return chosenStages(pipeline, pick).at(-1);
}

/** A escolha da pessoa para esta pipeline, quando houver. */
export function pickFor(picks: readonly PipelinePick[] | undefined, pipeline: Pipeline): PipelinePick | undefined {
  return picks?.find((pick) => pick.pipelineId === pipeline.id);
}

/** A pipeline escolhida para um repositório, ou a primeira dele. */
export function pipelineFor(pipelines: readonly Pipeline[], repositoryId: string, picks?: readonly PipelinePick[]): Pipeline | undefined {
  const own = pipelines.filter((pipeline) => pipeline.repositoryId === repositoryId);
  return own.find((pipeline) => picks?.some((pick) => pick.pipelineId === pipeline.id)) ?? own[0];
}

/** Uma etapa escolhida não deixa um "buraco": tirar uma etapa do meio é liberdade da pessoa, mas o publicar do destino precisa ficar. */
export function pickProblem(pipeline: Pipeline, pick: PipelinePick, target: ScheduleTarget): 'empty' | 'no-deploy' | null {
  const chosen = chosenStages(pipeline, pick);
  if (chosen.length === 0) return 'empty';
  if (!chosen.some((stage) => stage.environment === target)) return 'no-deploy';
  return null;
}

/** Lê do arquivo uma lista de escolhas de pipeline. */
export function readPipelinePicks(value: unknown): PipelinePick[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out = value.flatMap((each): PipelinePick[] => {
    if (typeof each !== 'object' || each === null) return [];
    const { pipelineId, skipStageIds } = each as Record<string, unknown>;
    if (typeof pipelineId !== 'string' || !Array.isArray(skipStageIds)) return [];
    return [{ pipelineId, skipStageIds: skipStageIds.filter((id): id is string => typeof id === 'string') }];
  });
  return out.length > 0 ? out : undefined;
}

/** Uma branch que pode subir: a de uma tarefa (com o caminho de sempre) ou uma solta, só pela pipeline. */
export interface BranchChoice {
  key: string;
  branch: string;
  repositoryIds: string[];
  task?: Task;
}

/** As branches das tarefas abertas, uma por tarefa, de quem tem branch. */
export function branchChoices(tasks: readonly Task[], systemId: string | null): BranchChoice[] {
  return tasks
    .filter((task) => task.stage !== 'done' && (systemId === null || task.systemId === systemId))
    .flatMap((task): BranchChoice[] => {
      const entries = task.repositories.filter((entry) => entry.branch);
      if (entries.length === 0) return [];
      return [{ key: `task:${task.id}`, branch: entries[0]!.branch, repositoryIds: entries.map((entry) => entry.repositoryId), task }];
    });
}

/** O número do card no nome da branch ("feature/1234-nome", "bug/4521"), quando há. */
export function cardInBranch(branch: string): number | undefined {
  const found = /(?:^|[/_-])(\d{3,7})(?=$|[/_-])/.exec(branch);
  return found ? Number(found[1]) : undefined;
}

/**
 * A que a branch escolhida está ligada (Gestão de release, 18/12, pedido do
 * João: "primeiro o repositório, depois a branch, e confere se já tem card"):
 * a tarefa que usa essa branch nesse repositório; senão a tarefa do card que
 * aparece no nome; senão só o número do card; senão nada.
 */
export type BranchLink = { kind: 'task'; task: Task } | { kind: 'card'; cardId: number; task?: Task; otherBranch?: string } | { kind: 'none' };

export function linkOfBranch(tasks: readonly Task[], repositoryId: string, branch: string): BranchLink {
  const name = branch.trim();
  if (!name) return { kind: 'none' };
  const exact = tasks.find((task) => task.repositories.some((entry) => entry.repositoryId === repositoryId && entry.branch === name));
  if (exact) return { kind: 'task', task: exact };
  const cardId = cardInBranch(name);
  if (cardId === undefined) return { kind: 'none' };
  const byCard = tasks.find((task) => task.cardId === cardId && task.stage !== 'done');
  if (!byCard) return { kind: 'card', cardId };
  // A tarefa do card já usa outra branch neste repositório: subir esta seria subir outra coisa.
  const other = byCard.repositories.find((entry) => entry.repositoryId === repositoryId && entry.branch)?.branch;
  return other ? { kind: 'card', cardId, task: byCard, otherBranch: other } : { kind: 'task', task: byCard };
}

/** As branches para escolher num repositório: primeiro as das tarefas, depois as do servidor; sem as de ambiente. */
export function branchOptions(tasks: readonly Task[], repository: { id: string; baseBranch?: string; environmentBranches: Partial<Record<string, string>> }, remote: readonly string[]): string[] {
  const env = new Set(Object.values(repository.environmentBranches).filter((each): each is string => Boolean(each)));
  if (repository.baseBranch) env.add(repository.baseBranch);
  env.add('main');
  env.add('master');
  const own = tasks.filter((task) => task.stage !== 'done').flatMap((task) => task.repositories.filter((entry) => entry.repositoryId === repository.id && entry.branch).map((entry) => entry.branch));
  return [...new Set([...own, ...remote])].filter((name) => !env.has(name));
}

/* ------------------------------------------------- a conferência do que vai */

/**
 * O que o agente acha ao comparar a release com produção (fase 2): um commit
 * que traz a homologação (ou outro ambiente) inteira junto, ou que fala de um
 * card que não está na Subida. Enquanto houver um, a Subida espera a pessoa.
 */
export type GuardFinding =
  | { kind: 'env-merge'; repository: string; sha: string; subject: string; taskId: string }
  | { kind: 'other-card'; repository: string; sha: string; subject: string; taskId: string; cardId: number }
  | { kind: 'no-consent'; taskId: string };

export interface ReleaseGuard {
  at: string;
  findings: GuardFinding[];
  /** A pessoa viu e mandou seguir, com o motivo. */
  accepted?: { at: string; reason: string };
}

/** Uma junção de um ambiente para dentro da branch da tarefa: leva junto o que os outros puseram lá. */
const ENV_MERGE = /\bmerge\b.*\b(?:origin\/)?(homolog\w*|hml|staging|develop|dev|qa|uat|oat)\b/i;
/** Um número de card no assunto do commit: "#4521", "AB#4521" ou "4521-" no começo. */
const CARD_IN_SUBJECT = /(?:#|\bAB#|^)(\d{3,6})\b/g;

type GuardState = { tasks: readonly Task[] };

/** O que segura a Subida: lido dos commits que ela levaria. */
export function releaseFindings(
  state: GuardState,
  release: { taskIds: readonly string[]; branches: ReadonlyArray<{ repository: string; picked: ReadonlyArray<{ taskId: string; commits: ReadonlyArray<{ sha: string; subject: string }> }> }> },
  hasConsentOf: (task: Task) => boolean,
): GuardFinding[] {
  const inRelease = new Set(release.taskIds);
  const cards = new Set(state.tasks.filter((task) => inRelease.has(task.id) && task.cardId !== undefined).map((task) => task.cardId!));
  const known = new Set(state.tasks.filter((task) => task.cardId !== undefined).map((task) => task.cardId!));
  const out: GuardFinding[] = [];
  for (const taskId of release.taskIds) {
    const task = state.tasks.find((each) => each.id === taskId);
    if (task && !hasConsentOf(task)) out.push({ kind: 'no-consent', taskId });
  }
  for (const branch of release.branches) {
    for (const entry of branch.picked) {
      for (const commit of entry.commits) {
        if (ENV_MERGE.test(commit.subject)) {
          out.push({ kind: 'env-merge', repository: branch.repository, sha: commit.sha, subject: commit.subject, taskId: entry.taskId });
          continue;
        }
        for (const match of commit.subject.matchAll(CARD_IN_SUBJECT)) {
          const cardId = Number(match[1]);
          // Só conta um card que o app conhece e que não está nesta Subida: número solto não é card.
          if (known.has(cardId) && !cards.has(cardId)) {
            out.push({ kind: 'other-card', repository: branch.repository, sha: commit.sha, subject: commit.subject, taskId: entry.taskId, cardId });
            break;
          }
        }
      }
    }
  }
  return out;
}

/** A Subida está segura pela conferência: achou algo e a pessoa ainda não mandou seguir. */
export function guardHolds(guard: ReleaseGuard | undefined): boolean {
  return Boolean(guard && guard.findings.length > 0 && !guard.accepted);
}

/** Lê do arquivo a conferência guardada na Subida. */
export function readReleaseGuard(value: unknown): ReleaseGuard | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { at, findings, accepted } = value as Record<string, unknown>;
  if (typeof at !== 'string' || !Array.isArray(findings)) return undefined;
  const ok = (accepted && typeof accepted === 'object' && typeof (accepted as Record<string, unknown>).reason === 'string') ? (accepted as { at: string; reason: string }) : undefined;
  return { at, findings: findings.filter((each): each is GuardFinding => typeof each === 'object' && each !== null && typeof (each as { kind?: unknown }).kind === 'string'), ...(ok ? { accepted: ok } : {}) };
}

/* ------------------------------------------------------- o bater de olho */

export interface DeskGuardLine {
  /** Na homologação sem de acordo: não vão na próxima Subida. */
  waiting: number;
  /** Sem card ligado: nunca vão numa Subida. */
  noCard: number;
}

/** A linha vermelha do alto do quadro. */
export function deskGuardLine(items: ReadonlyArray<{ column: string; cardId?: number; releaseId?: string; gates: ReadonlyArray<{ id: string; state: string }> }>): DeskGuardLine {
  const inHml = items.filter((item) => item.column === 'testing' && !item.releaseId);
  return {
    waiting: inHml.filter((item) => item.cardId !== undefined && !item.gates.some((gate) => gate.id === 'consent' && gate.state === 'ok')).length,
    noCard: inHml.filter((item) => item.cardId === undefined).length,
  };
}
