import type { SpendProviderId } from '../connections/model';
import type { Snapshot } from '../snapshot';
import type { Task } from './model';
import { toLocalDateString } from '../../kernel/time';
import { withSpendLog } from '../costs/spend-log';

/** Os gastos por dia ficam guardados por estes dias. */
const SPEND_DAYS = 60;

/**
 * Custo por tarefa: o que a IA gastou em cada tarefa, por trabalho (pré-validar,
 * corrigir, revisar...) e por IA, para ver o que vale a pena automatizar.
 *
 * Só entra aqui o que foi medido de verdade em cada pedido:
 * - GitHub Copilot: os créditos de IA que o próprio Copilot informa em cada
 *   resposta (1 crédito = US$ 0,01). No plano Free nada é cobrado.
 * - AWS Bedrock, só nos gastos de antes da 0.34 (hoje a IA é só o Copilot):
 *   os tokens que a AWS informou, vezes o preço de tabela do modelo.
 *
 * O resto da AWS (servidores, banco, CloudWatch) não tem como ser separado por
 * tarefa e fica de fora, em vez de ser estimado sem base. Organizar um pedido
 * e o Check-in também ficam de fora: acontecem antes de existir uma tarefa.
 */

/** O trabalho da IA que gerou o gasto. */
export type AiSpendKind =
  | 'prevalidation'
  | 'reproduction'
  | 'fix'
  | 'test-plan'
  | 'review'
  | 'pull-request'
  | 'promotion-review'
  | 'failure'
  | 'release-notes'
  | 'review-replies'
  | 'assist'
  | 'analysis'
  | 'cloud-check';

export const AI_SPEND_KINDS: readonly AiSpendKind[] = [
  'prevalidation',
  'reproduction',
  'fix',
  'test-plan',
  'review',
  'pull-request',
  'promotion-review',
  'failure',
  'release-notes',
  'review-replies',
  'assist',
  'analysis',
  'cloud-check',
];

export interface TaskSpendLine {
  /** Créditos (centavos de dólar), sem arredondar. */
  credits: number;
  /** Quantas vezes a IA fez esse trabalho nesta tarefa (gastando algo). */
  runs: number;
}

/** O que a IA já gastou numa tarefa, somado; nunca é substituído por uma execução mais nova. */
export interface TaskSpend {
  byProvider: Partial<Record<SpendProviderId, number>>;
  byKind: Partial<Record<AiSpendKind, TaskSpendLine>>;
  /** Por dia local ("2026-11-25"), das últimas semanas: para "Minha semana em números". Ausente nas contas de antes da 0.19. */
  byDay?: Record<string, TaskSpendLine>;
  firstAt: string;
  lastAt: string;
}

export interface SpendInput {
  provider: SpendProviderId;
  kind: AiSpendKind;
  credits: number;
  at: string;
}

const clean = (credits: number): number => (Number.isFinite(credits) && credits > 0 ? credits : 0);

/** A conta da tarefa com mais um gasto. `runs` diz quantas execuções esse gasto representa (uma fração quando é dividido). */
export function addSpend(spend: TaskSpend | undefined, input: SpendInput, runs = 1): TaskSpend | undefined {
  const credits = clean(input.credits);
  if (credits === 0) return spend;
  const line = spend?.byKind[input.kind];
  const day = toLocalDateString(new Date(input.at));
  const daily = spend?.byDay?.[day];
  const byDay = Object.fromEntries(
    Object.entries({ ...spend?.byDay, [day]: { credits: (daily?.credits ?? 0) + credits, runs: (daily?.runs ?? 0) + runs } })
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-SPEND_DAYS),
  );
  return {
    byProvider: { ...spend?.byProvider, [input.provider]: (spend?.byProvider[input.provider] ?? 0) + credits },
    byKind: { ...spend?.byKind, [input.kind]: { credits: (line?.credits ?? 0) + credits, runs: (line?.runs ?? 0) + runs } },
    byDay,
    firstAt: spend?.firstAt ?? input.at,
    lastAt: input.at,
  };
}

/** Anota o gasto numa tarefa. Sem a tarefa (foi apagada) ou sem gasto, nada muda. */
export function withTaskSpend(snapshot: Snapshot, taskId: string | undefined, input: SpendInput): Snapshot {
  return withSpendSplit(snapshot, taskId ? [taskId] : [], input);
}

/**
 * Um gasto que serve a várias tarefas (as notas de uma subida, a falha de um
 * pipeline com várias tarefas): dividido em partes iguais entre elas.
 */
export function withSpendSplit(snapshot: Snapshot, taskIds: readonly string[], input: SpendInput): Snapshot {
  const ids = new Set(taskIds.filter((id) => snapshot.tasks.some((task) => task.id === id)));
  if (clean(input.credits) === 0) return snapshot;
  // O livro do mês conta sempre, mesmo quando a tarefa já não existe: o gasto aconteceu.
  const logged = withSpendLog(snapshot, { credits: input.credits, provider: input.provider, area: input.kind, at: input.at, taskIds: [...ids] });
  if (ids.size === 0) return logged;
  const share = { ...input, credits: clean(input.credits) / ids.size };
  return {
    ...logged,
    tasks: logged.tasks.map((task) => (ids.has(task.id) ? { ...task, aiSpend: addSpend(task.aiSpend, share, 1 / ids.size) } : task)),
  };
}

/** Créditos em dólares (1 crédito = US$ 0,01). */
export const dollarsOf = (credits: number): number => clean(credits) / 100;

export const totalCredits = (spend: TaskSpend | undefined): number =>
  Object.values(spend?.byProvider ?? {}).reduce((sum, credits) => sum + (credits ?? 0), 0);

export interface CostLine {
  kind: AiSpendKind;
  credits: number;
  runs: number;
  /** Créditos por execução. */
  average: number;
}

/** As linhas de uma conta, do trabalho mais caro ao mais barato. */
export function costLines(byKind: TaskSpend['byKind']): CostLine[] {
  return AI_SPEND_KINDS.flatMap((kind) => {
    const line = byKind[kind];
    if (!line || line.credits <= 0) return [];
    const runs = Math.max(line.runs, 0);
    return [{ kind, credits: line.credits, runs, average: runs > 0 ? line.credits / runs : line.credits }];
  }).sort((a, b) => b.credits - a.credits);
}

export interface TaskCost {
  task: Task;
  credits: number;
}

export interface CostOverview {
  /** Todas as tarefas somadas. */
  credits: number;
  byProvider: Partial<Record<SpendProviderId, number>>;
  /** Cada trabalho somado em todas as tarefas, com a média por execução: é o que diz se vale automatizar. */
  lines: CostLine[];
  /** As tarefas que mais gastaram, da mais cara para a mais barata. */
  tasks: TaskCost[];
  /** Quantas tarefas têm algum gasto. */
  counted: number;
}

/** O resumo de custo de todas as tarefas, para a tela dos agentes. */
export function costOverview(tasks: readonly Task[], top = 5): CostOverview {
  const byProvider: Partial<Record<SpendProviderId, number>> = {};
  const byKind: TaskSpend['byKind'] = {};
  const counted: TaskCost[] = [];
  for (const task of tasks) {
    const spend = task.aiSpend;
    const credits = totalCredits(spend);
    if (!spend || credits <= 0) continue;
    counted.push({ task, credits });
    for (const [provider, value] of Object.entries(spend.byProvider) as Array<[SpendProviderId, number | undefined]>) {
      byProvider[provider] = (byProvider[provider] ?? 0) + (value ?? 0);
    }
    for (const kind of AI_SPEND_KINDS) {
      const line = spend.byKind[kind];
      if (!line) continue;
      const sum = byKind[kind];
      byKind[kind] = { credits: (sum?.credits ?? 0) + line.credits, runs: (sum?.runs ?? 0) + line.runs };
    }
  }
  counted.sort((a, b) => b.credits - a.credits);
  return {
    credits: counted.reduce((sum, each) => sum + each.credits, 0),
    byProvider,
    lines: costLines(byKind),
    tasks: counted.slice(0, top),
    counted: counted.length,
  };
}
