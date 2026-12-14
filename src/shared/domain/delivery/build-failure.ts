import type { FailureCause, PipelineFailure, PipelineRun, Task } from '../model';
import type { Snapshot } from '../snapshot';
import { variableValue } from '../connections/variables';
import { cleanText, isRecord, jsonIn } from '../checkin/answers';
import { redactSecrets } from '../../kernel/redact';

/**
 * "Por que o build quebrou": o que vai para a IA (só o fim do log, sem
 * segredos) e como a resposta dela é conferida antes de aparecer.
 */

/** Quantas linhas do fim do log vão para a IA e ficam guardadas: o erro quase sempre está ali. */
export const LOG_TAIL_LINES = 120;
const MAX_LINE = 400;
const MAX_SUMMARY = 300;
const MAX_SUGGESTION = 600;

const CAUSES: readonly FailureCause[] = ['code', 'test', 'config', 'infra', 'flaky', 'unknown'];

/** O fim do log, linha a linha: sem as marcas de hora do Azure, sem linhas vazias e sem nada que pareça um segredo. */
export function logTail(text: string, max = LOG_TAIL_LINES): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^﻿?\d{4}-\d{2}-\d{2}T[\d:.]+Z\s?/, '').trimEnd())
    .filter((line) => line.trim().length > 0)
    .slice(-max)
    .map((line) => redactSecrets(line.length > MAX_LINE ? `${line.slice(0, MAX_LINE)}…` : line));
}

/** A resposta da IA, conferida: uma frase do que quebrou, de onde veio e o que fazer. */
export function readFailureAnswer(raw: unknown): Pick<PipelineFailure, 'summary' | 'cause' | 'suggestion'> | null {
  const answer = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (!isRecord(answer)) return null;
  const summary = redactSecrets(cleanText(answer['summary'], MAX_SUMMARY));
  if (!summary) return null;
  const cause = CAUSES.find((each) => each === answer['cause']) ?? 'unknown';
  const suggestion = redactSecrets(cleanText(answer['suggestion'], MAX_SUGGESTION));
  return suggestion ? { summary, cause, suggestion } : { summary, cause };
}

/** Se vale oferecer "Corrigir com a IA": a falha veio do código ou de um teste, e a execução é de uma tarefa. */
export function fixableFailure(run: Pick<PipelineRun, 'status' | 'taskId' | 'failure'>): boolean {
  return run.status === 'failed' && run.taskId !== undefined && run.failure?.status === 'done' && (run.failure.cause === 'code' || run.failure.cause === 'test');
}

/** A execução mais recente de uma tarefa, se ela falhou e a IA já explicou: é o que a correção leva junto. */
export function latestFailureOf(runs: readonly PipelineRun[], taskId: string): PipelineRun | undefined {
  const latest = runs.filter((run) => run.taskId === taskId).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
  return latest?.status === 'failed' && latest.failure?.status === 'done' ? latest : undefined;
}

/**
 * Quando a pipeline de uma tarefa quebra por código ou teste, o que o agente
 * faz: corrige e abre o pull request sozinho (fazer), só oferece o botão
 * (propor) ou nada. Variável BUILD_CORRECAO_IA; propor é o padrão desde a
 * 0.44.0 (nada sai do app sem a pessoa aprovar, `domain/control/consent`).
 */
export type BuildFixMode = 'fazer' | 'propor' | 'desligada';

export function buildFixModeOf(snapshot: Pick<Snapshot, 'variables'>): BuildFixMode {
  const value = variableValue(snapshot.variables, 'BUILD_CORRECAO_IA')?.trim().toLowerCase();
  return value === 'fazer' || value === 'desligada' ? value : 'propor';
}

/** Quantas vezes o agente tenta sozinho numa mesma tarefa: se a correção também quebrar, a pessoa assume. */
export const MAX_AUTO_FIXES = 2;

/**
 * A tarefa que o agente deve corrigir sozinho por causa desta execução, ou
 * nada: só com "fazer", só uma falha de código ou teste já explicada, nunca
 * duas vezes para a mesma execução, nunca com uma correção já rodando e no
 * máximo MAX_AUTO_FIXES vezes por tarefa.
 */
export function autoFixTarget(snapshot: Pick<Snapshot, 'variables' | 'runs' | 'tasks'>, runId: string): Task | undefined {
  if (buildFixModeOf(snapshot) !== 'fazer') return undefined;
  const run = snapshot.runs.find((candidate) => candidate.id === runId);
  if (!run || !run.taskId || run.autoFixAt || !fixableFailure(run)) return undefined;
  const task = snapshot.tasks.find((candidate) => candidate.id === run.taskId);
  if (!task || task.stage === 'done' || task.fix?.status === 'running' || task.fix?.fromRunId === run.id) return undefined;
  // Só a execução mais nova da tarefa: uma falha antiga já foi superada por outra execução.
  if (latestFailureOf(snapshot.runs, task.id)?.id !== run.id) return undefined;
  const tries = snapshot.runs.filter((candidate) => candidate.taskId === task.id && candidate.autoFixAt).length;
  return tries < MAX_AUTO_FIXES ? task : undefined;
}
