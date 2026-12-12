import type { Settings } from '../model';

/**
 * Vários agentes ao mesmo tempo: os trabalhos longos da IA (seguir um bug,
 * ajustar uma revisão, resolver um conflito, escrever o roteiro) andam juntos,
 * até um limite que a pessoa escolhe. Cada um trabalha na sua cópia do
 * repositório (um worktree do Git), então um não pisa no outro, e nunca há
 * dois trabalhos longos na mesma tarefa ao mesmo tempo.
 *
 * O que passa do limite espera na fila, na ordem do que mais segura o dev:
 * a revisão do pull request, a branch com conflito, o bug, o roteiro.
 */

/** O que um agente automático faz num trabalho longo. */
export type AgentJobKind = 'review' | 'branch' | 'bug' | 'testPlan';

/** A ordem da fila: o que mais segura o dev vai primeiro. */
export const AGENT_JOB_ORDER: readonly AgentJobKind[] = ['review', 'branch', 'bug', 'testPlan'];

/** Quantos agentes ao mesmo tempo quando a pessoa não escolheu. */
export const PARALLEL_DEFAULT = 3;
/** O máximo que a tela oferece: mais que isso pesa no computador e nos créditos. */
export const PARALLEL_MAX = 6;

export interface AgentJob {
  /** `tipo:tarefa`. */
  id: string;
  kind: AgentJobKind;
  taskId: string;
  /** ISO: quando começou (rodando) ou entrou na fila (esperando). */
  since: string;
}

/** A fila dos agentes como a tela mostra: quem está trabalhando e quem espera uma vaga. Só na memória. */
export interface AgentQueue {
  limit: number;
  running: AgentJob[];
  waiting: AgentJob[];
}

/** O limite escolhido, sempre entre 1 e o máximo. */
export function parallelLimitOf(settings: Pick<Settings, 'parallelAgents'> | undefined): number {
  const chosen = settings?.parallelAgents;
  if (typeof chosen !== 'number' || !Number.isFinite(chosen)) return PARALLEL_DEFAULT;
  return Math.min(PARALLEL_MAX, Math.max(1, Math.round(chosen)));
}

/** Lê o limite de um arquivo de dados: fora de 1 a 6, ou não número, fica de fora (vale o padrão). */
export function readParallelAgents(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > PARALLEL_MAX) return undefined;
  return value;
}

export const jobIdOf = (kind: AgentJobKind, taskId: string): string => `${kind}:${taskId}`;

/** A fila em ordem: primeiro pelo tipo (o que mais segura o dev), depois por quem chegou antes. */
export function sortWaiting(jobs: readonly AgentJob[]): AgentJob[] {
  return [...jobs].sort((a, b) => AGENT_JOB_ORDER.indexOf(a.kind) - AGENT_JOB_ORDER.indexOf(b.kind) || a.since.localeCompare(b.since));
}

/** Quantas vagas sobram. */
export const freeSlots = (queue: Pick<AgentQueue, 'limit' | 'running'>): number => Math.max(0, queue.limit - queue.running.length);

/** As mesmas pessoas na mesma ordem: a tela não precisa redesenhar. */
export function sameQueue(a: AgentQueue | undefined, b: AgentQueue): boolean {
  if (!a || a.limit !== b.limit || a.running.length !== b.running.length || a.waiting.length !== b.waiting.length) return false;
  return a.running.every((job, index) => job.id === b.running[index]?.id) && a.waiting.every((job, index) => job.id === b.waiting[index]?.id);
}
