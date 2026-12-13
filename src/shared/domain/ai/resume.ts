import type { Snapshot } from '../snapshot';
import type { FlowAgentId, ResumeKind, Settings, Task } from '../model';
import { autoModeOf, needsTestPlan, nextBugStep } from './autopilot';

/**
 * O trabalho de agente que parou porque o app fechou (ou o computador
 * reiniciou) no meio. Antes, ficava "interrompido" para sempre: o Automático
 * não refazia e ninguém avisava.
 *
 * Agora, ao abrir, cada trabalho interrompido tem um destino:
 * - o que é do Automático (a reprodução e a correção do agente de bug, o
 *   roteiro em homologação) volta para a fila dele sozinho, uma vez só, com o
 *   mesmo teto de gasto de sempre (`nextBugStep`, `needsTestPlan`);
 * - o resto (o que a pessoa pediu: um fluxo, a pré-validação, o
 *   CloudFormation, a análise no banco) vira uma linha no Agora, "N trabalhos
 *   pararam quando o app fechou", com Retomar e Deixar assim.
 *
 * Um fluxo interrompido leva junto os trabalhos dos agentes dele: retomar o
 * fluxo refaz o passo em que ele parou, então o passo não aparece duas vezes.
 */

export const RESUME_KINDS: readonly ResumeKind[] = ['flow', 'prevalidation', 'reproduction', 'fix', 'testPlan', 'cloudCheck', 'dataAnalysis'];

/** Que trabalho cada agente de um fluxo faz na tarefa. */
const KIND_OF_AGENT: Readonly<Record<FlowAgentId, ResumeKind>> = {
  prevalidator: 'prevalidation',
  reproducer: 'reproduction',
  fixer: 'fix',
  'code-reviewer': 'fix',
  cloudformation: 'cloudCheck',
  tester: 'testPlan',
};

/** Um trabalho que parou quando o app fechou. */
export interface Interrupted {
  taskId: string;
  kind: ResumeKind;
  /** A execução que parou: retomar começa outra, e esta some. */
  runId: string;
  /** Quando parou (quando o app abriu de novo e viu). */
  at: string;
}

/** O fluxo da tarefa parou porque o app fechou, e ainda não andou de novo. */
export function flowInterrupted(task: Pick<Task, 'flowRun'>): boolean {
  return task.flowRun?.status === 'failed' && task.flowRun.interruptedAt !== undefined;
}

function interruptedRun(task: Task, kind: ResumeKind): { runId: string; at: string } | undefined {
  if (kind === 'flow') {
    const run = task.flowRun;
    return run && flowInterrupted(task) ? { runId: run.runId, at: run.interruptedAt! } : undefined;
  }
  const run = task[kind];
  return run?.status === 'interrupted' ? { runId: run.runId, at: run.finishedAt ?? run.startedAt } : undefined;
}

/** Os trabalhos interrompidos de uma tarefa, menos os que a pessoa deixou de lado. Uma tarefa concluída não tem. */
export function interruptedOf(task: Task): Interrupted[] {
  if (task.stage === 'done') return [];
  const left = new Set(task.resume?.left ?? []);
  // O fluxo interrompido cobre os trabalhos dos agentes dele.
  const inFlow = flowInterrupted(task) ? new Set(task.flowRun!.steps.map((step) => KIND_OF_AGENT[step.agent])) : new Set<ResumeKind>();
  return RESUME_KINDS.flatMap((kind) => {
    if (kind !== 'flow' && inFlow.has(kind)) return [];
    const run = interruptedRun(task, kind);
    return run && !left.has(run.runId) ? [{ taskId: task.id, kind, ...run }] : [];
  });
}

/**
 * O Automático vai retomar este trabalho sozinho: ele é do agente de bug ou do
 * especialista em teste, o modo deles está ligado, e ele ainda não voltou uma
 * vez. As mesmas regras que decidem o que o Automático começa.
 */
export function autoResumes(task: Task, kind: ResumeKind, settings: Pick<Settings, 'agents'> | undefined): boolean {
  switch (kind) {
    case 'reproduction':
      return task.reproduction?.status === 'interrupted' && nextBugStep(task, autoModeOf(settings, 'bug')) === 'reproduce';
    case 'fix':
      return task.fix?.status === 'interrupted' && nextBugStep(task, autoModeOf(settings, 'bug')) === 'fix';
    case 'testPlan':
      return task.testPlan?.status === 'interrupted' && needsTestPlan(task, autoModeOf(settings, 'testPlan'));
    default:
      return false;
  }
}

/** O que espera a pessoa dizer "Retomar": os interrompidos que o Automático não vai pegar sozinho. */
export function interruptedWork(snapshot: Pick<Snapshot, 'tasks' | 'settings'>): Interrupted[] {
  return snapshot.tasks.flatMap((task) => interruptedOf(task).filter((each) => !autoResumes(task, each.kind, snapshot.settings)));
}

/** "Deixar assim": as execuções interrompidas da tarefa saem do Agora. O resultado parcial, quando há, continua na tarefa. */
export function leaveInterrupted(task: Task, runIds: readonly string[]): Task {
  if (runIds.length === 0) return task;
  const left = [...new Set([...(task.resume?.left ?? []), ...runIds])].slice(-20);
  return { ...task, resume: { ...task.resume, left } };
}

/** O Automático retomou este trabalho: ele não volta sozinho outra vez. */
export function resumedByAutomatic(task: Task, kind: ResumeKind, at: string): Task {
  return { ...task, resume: { ...task.resume, auto: { ...task.resume?.auto, [kind]: at } } };
}
