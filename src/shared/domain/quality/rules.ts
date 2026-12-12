import type { Settings, Task, Variable } from '../model';
import { variableValue } from '../connections/variables';
import type { DoneGate } from '../tasks/checks';
import { doneListsOf, doneModeOf, doneReport } from './done';
import { DEFAULT_HIGH_FROM, DEFAULT_LOW_UNTIL, DEFAULT_PR_LIMIT } from './size';
import type { ReviewRules } from './size';

/** As regras de qualidade que valem agora, pelas variáveis (Ajustes › Geral › Qualidade). */

const numberOf = (variables: readonly Variable[], name: string, fallback: number): number => {
  const value = Number(variableValue(variables, name));
  return Number.isFinite(value) && value > 0 ? Math.round(value) : fallback;
};

export function prLimitOf(variables: readonly Variable[]): number {
  return numberOf(variables, 'PR_LIMITE_LINHAS', DEFAULT_PR_LIMIT);
}

export function reviewRulesOf(variables: readonly Variable[]): ReviewRules {
  const lowUntil = numberOf(variables, 'REVISAO_RISCO_BAIXO_ATE', DEFAULT_LOW_UNTIL);
  const highFrom = numberOf(variables, 'REVISAO_RISCO_ALTO_DESDE', DEFAULT_HIGH_FROM);
  return {
    on: variableValue(variables, 'REVISAO_PELO_RISCO')?.trim().toLowerCase() !== 'desligada',
    lowUntil: Math.min(lowUntil, highFrom),
    highFrom: Math.max(lowUntil, highFrom),
    limit: prLimitOf(variables),
  };
}

/** A lista de pronto da tarefa para a subida a homologação, ou nada quando a pessoa desligou. */
export function doneGateOf(state: { settings: Pick<Settings, 'doneLists'>; variables: readonly Variable[] }, task: Task): DoneGate | undefined {
  const mode = doneModeOf(variableValue(state.variables, 'PRONTO_ANTES_HML'));
  if (mode === 'desligado') return undefined;
  return { mode, report: doneReport(task, doneListsOf(state.settings), prLimitOf(state.variables)) };
}

export interface ReadyRow {
  task: Task;
  gate: DoneGate;
}

/**
 * A lista de pronto de todas as tarefas abertas (a fazer ou fazendo), as que
 * mais faltam primeiro: a aba Qualidade de cada tarefa, vista de cima, na tela
 * Qualidade. `undefined` quando a pessoa desligou a lista de pronto.
 */
export function readyBoard(state: { tasks: readonly Task[]; settings: Pick<Settings, 'doneLists'>; variables: readonly Variable[] }, systemId: string | null = null): ReadyRow[] | undefined {
  if (doneModeOf(variableValue(state.variables, 'PRONTO_ANTES_HML')) === 'desligado') return undefined;
  return state.tasks
    .filter((task) => (task.stage === 'todo' || task.stage === 'doing') && (systemId === null || task.systemId === systemId))
    .flatMap((task) => {
      const gate = doneGateOf(state, task);
      return gate ? [{ task, gate }] : [];
    })
    .sort((a, b) => b.gate.report.missing.length - a.gate.report.missing.length || a.task.title.localeCompare(b.task.title));
}
