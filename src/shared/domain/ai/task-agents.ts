import type { AiSpendKind } from '../tasks/cost';
import type { AgentFlow, Settings, Task } from '../model';
import { flowFor } from './flows';
import { mentionsCloud } from '../cloudformation/model';

/**
 * A aba Agentes da tarefa numa lista só (ideia 6, 13/12): um agente por linha,
 * na ordem do fluxo da tarefa, com em que pé está e quanto gastou. Antes eram
 * até cinco painéis, e o fluxo mostrava os mesmos agentes de novo, com outros
 * botões. A revisão do pull request fica dentro da linha de quem corrige: ela
 * acontece junto da correção.
 */

export type TaskAgent = 'prevalidator' | 'reproducer' | 'fixer' | 'tester' | 'cloudformation' | 'analyst';

/** A ordem quando o fluxo não diz: o caminho de uma tarefa. */
export const TASK_AGENTS: readonly TaskAgent[] = ['prevalidator', 'reproducer', 'fixer', 'tester', 'cloudformation', 'analyst'];

export type AgentRowState = 'idle' | 'queued' | 'running' | 'done' | 'stale' | 'failed' | 'cancelled' | 'interrupted';

const isTaskAgent = (agent: string): agent is TaskAgent => (TASK_AGENTS as readonly string[]).includes(agent);

/** Só o que fala do banco de dados mesmo: "o banco cobra" (o banco financeiro) não conta. */
const DATA_WORDS = /\b(banco de dados|na base de dados|tabelas?|registros? (duplicados?|errados?|faltando|sumi\w*)|consulta sql|query|sql|select|dados (duplicados|errados|inconsistentes|faltando))\b/i;

/** O card fala de dados no banco: o analista sobe para o alto (quando há um banco liberado aos agentes). */
export function mentionsData(task: Pick<Task, 'title' | 'summary' | 'acceptance'>): boolean {
  return DATA_WORDS.test([task.title, task.summary, ...(task.acceptance ?? [])].join('\n'));
}

export interface AgentOrderOptions {
  /** "Pode iniciar" está ligado nas Funções. */
  fix: boolean;
  /** Há banco que os agentes podem ler. */
  databases: boolean;
}

/** Por que uma linha subiu para o alto. */
export type FirstReason = 'cloud' | 'data';

/**
 * As linhas da lista, na ordem: os agentes do fluxo da tarefa (o que está
 * rodando, ou o que rodaria), depois os outros. O CloudFormation sobe para o
 * alto quando o card fala de AWS, e o analista quando fala de dados.
 */
export function taskAgentOrder(task: Task, settings: Pick<Settings, 'agentFlows'> | undefined, options: AgentOrderOptions): Array<{ agent: TaskAgent; first?: FirstReason }> {
  const flow: Pick<AgentFlow, 'steps'> = task.flowRun ?? flowFor(settings, task);
  const fromFlow: TaskAgent[] = flow.steps.flatMap((step): TaskAgent[] => (isTaskAgent(step.agent) ? [step.agent] : []));
  const ordered = [...new Set<TaskAgent>([...fromFlow, ...TASK_AGENTS])].filter((agent) => agent !== 'fixer' || options.fix);
  // Sobe quando o card fala disso (e a linha diz por quê), ou quando já tem um resultado dele.
  const cloudSaid = mentionsCloud(task);
  const dataSaid = options.databases && mentionsData(task);
  const lift = (agent: TaskAgent, said: boolean, has: boolean, reason: FirstReason): Array<{ agent: TaskAgent; first?: FirstReason }> =>
    said ? [{ agent, first: reason }] : has ? [{ agent }] : [];
  const first = [...lift('cloudformation', cloudSaid, Boolean(task.cloudCheck), 'cloud'), ...lift('analyst', dataSaid, Boolean(task.dataAnalysis), 'data')];
  const lifted = new Set(first.map((each) => each.agent));
  return [...first, ...ordered.filter((agent) => !lifted.has(agent)).map((agent) => ({ agent }))];
}

/** Em que pé está o agente nesta tarefa. A revisão do pull request rodando conta como a correção trabalhando. */
export function agentRowState(task: Task, agent: TaskAgent): AgentRowState {
  const run =
    agent === 'prevalidator'
      ? task.prevalidation
      : agent === 'reproducer'
        ? task.reproduction
        : agent === 'fixer'
          ? task.fix
          : agent === 'tester'
            ? task.testPlan
            : agent === 'cloudformation'
              ? task.cloudCheck
              : task.dataAnalysis;
  if (!run) return 'idle';
  if (agent === 'fixer' && task.fix?.review?.status === 'running') return 'running';
  return run.status;
}

/** O que cada agente gasta, no "em quê gastou" da tarefa. */
const SPEND_KINDS: Readonly<Record<TaskAgent, readonly AiSpendKind[]>> = {
  prevalidator: ['prevalidation'],
  reproducer: ['reproduction'],
  fixer: ['fix'],
  tester: ['test-plan'],
  cloudformation: ['cloud-check'],
  analyst: ['analysis'],
};

/** Quanto o agente já gastou nesta tarefa, em créditos (centavos de dólar), somando todas as vezes. */
export function agentSpent(task: Pick<Task, 'aiSpend'>, agent: TaskAgent): number {
  const byKind = task.aiSpend?.byKind ?? {};
  return SPEND_KINDS[agent].reduce((sum, kind) => sum + (byKind[kind]?.credits ?? 0), 0);
}
