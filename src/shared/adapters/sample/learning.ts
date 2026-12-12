import type { AiReviewFinding, Task } from '../../domain/model';
import type { FlowMark, FlowStep } from '../../domain/tasks/flow-time';
import { flowStepOf } from '../../domain/tasks/flow-time';

/**
 * "Aprender" no exemplo: por onde as tarefas passaram (as marcas de etapa) e
 * os comentários de revisão que se repetem. Inventado, mas coerente com as
 * tarefas de exemplo: o maior gargalo é a homologação, e a revisão já viu
 * "valor nulo" e "log sem contexto" em várias tarefas.
 */

const HOUR = 3_600_000;

/** O caminho até cada etapa, do começo. */
const PATH: Record<FlowStep, FlowStep[]> = {
  queue: ['queue'],
  coding: ['queue', 'coding'],
  fixing: ['queue', 'coding', 'review', 'fixing'],
  blocked: ['queue', 'coding', 'blocked'],
  review: ['queue', 'coding', 'review'],
  pipeline: ['queue', 'coding', 'review', 'pipeline'],
  homolog: ['queue', 'coding', 'review', 'pipeline', 'homolog'],
  release: ['queue', 'coding', 'review', 'pipeline', 'release'],
  done: ['queue', 'coding', 'review', 'fixing', 'pipeline', 'homolog', 'release', 'done'],
};

/** Quanto cada etapa durou (horas corridas), antes da etapa de agora. */
const LASTED: Record<FlowStep, number> = {
  queue: 16,
  coding: 30,
  review: 22,
  fixing: 5,
  blocked: 20,
  pipeline: 1,
  homolog: 48,
  release: 20,
  done: 0,
};

/** Desde quando a tarefa está na etapa de agora, pelo que ela mesma diz. */
function sinceOf(task: Task, step: FlowStep, now: Date): number {
  const at = (iso?: string): number | undefined => (iso && Number.isFinite(Date.parse(iso)) ? Date.parse(iso) : undefined);
  const env = (['prod', 'hml', 'dev'] as const).map((id) => at(task.promotions[id].updatedAt)).find((value) => value !== undefined);
  const started = at(task.history[task.history.length - 1]?.at);
  const guess =
    step === 'blocked'
      ? at(task.waitingOn?.since)
      : step === 'done'
        ? (at(task.promotions.prod.updatedAt) ?? at(task.lastActivityAt))
        : step === 'coding'
          ? started
          : step === 'queue'
            ? at(task.lastActivityAt)
            : (env ?? at(task.lastActivityAt));
  return Math.min(guess ?? now.getTime() - 24 * HOUR, now.getTime() - HOUR);
}

/** As marcas de etapa das tarefas do exemplo. */
export function sampleFlowLog(tasks: readonly Task[], now: Date): FlowMark[] {
  const marks: FlowMark[] = [];
  for (const task of tasks) {
    const step = flowStepOf(task);
    const path = PATH[step];
    let at = sinceOf(task, step, now);
    const mine: FlowMark[] = [{ taskId: task.id, step, at: new Date(at).toISOString() }];
    for (const earlier of [...path].reverse().slice(1)) {
      at -= LASTED[earlier] * HOUR;
      mine.unshift({
        taskId: task.id,
        step: earlier,
        at: new Date(at).toISOString(),
      });
    }
    // O filtro por período foi reaberto uma vez: a contagem de páginas não considerava o filtro.
    if (task.id === 't-4389') {
      const done = Date.parse(mine[mine.length - 1]!.at);
      const back: Array<[FlowStep, number]> = [
        ['queue', 207],
        ['coding', 181],
        ['review', 151],
        ['pipeline', 129],
        ['homolog', 128],
        ['release', 80],
        ['done', 60],
        ['fixing', 28],
        ['pipeline', 21],
        ['release', 20],
        ['done', 0],
      ];
      mine.splice(
        0,
        mine.length,
        ...back.map(([each, hours]) => ({
          taskId: task.id,
          step: each,
          at: new Date(done - hours * HOUR).toISOString(),
        })),
      );
    }
    marks.push(...mine);
  }
  return marks.sort((a, b) => a.at.localeCompare(b.at));
}

/** O que a revisão (da IA) achou em algumas tarefas do exemplo: os temas que se repetem. */
const REVIEW_FINDINGS: Partial<Record<string, AiReviewFinding[]>> = {
  't-4412': [
    {
      severity: 'warning',
      text: 'A taxa de juros pode vir nula do cadastro do boleto e o cálculo quebra; trate o valor ausente.',
      repository: 'portal-api',
      path: 'src/Boletos/Juros.cs',
      line: 42,
    },
    {
      severity: 'warning',
      text: 'O log do cálculo fica sem contexto: não diz qual boleto estava sendo calculado.',
      repository: 'portal-api',
      path: 'src/Boletos/Juros.cs',
      line: 77,
    },
  ],
  't-4389': [
    {
      severity: 'warning',
      text: 'A data do filtro pode vir nula quando a pessoa limpa o campo; trate antes de montar a consulta.',
      repository: 'approver-api',
      path: 'src/Pedidos/PedidosController.cs',
      line: 31,
    },
  ],
  't-4540': [
    {
      severity: 'warning',
      text: 'O log da baixa fica sem contexto: não diz qual arquivo de retorno estava sendo lido.',
      repository: 'portal-conciliacao',
      path: 'src/Retorno/Processador.cs',
      line: 120,
    },
  ],
  't-4533': [
    {
      severity: 'warning',
      text: 'O motivo da recusa pode vir nulo do banco; trate antes de montar o aviso.',
      repository: 'portal-api',
      path: 'src/Pagamentos/AvisoRecusa.cs',
      line: 18,
    },
  ],
  't-4467': [
    {
      severity: 'warning',
      text: 'Falta log com o id do cliente quando a geração do PDF falha.',
      repository: 'portal-api',
      path: 'src/Extrato/ExtratoPdf.cs',
      line: 64,
    },
  ],
};

/** As tarefas do exemplo com o que a revisão achou nelas. */
export function withSampleReviewFindings(tasks: readonly Task[]): Task[] {
  return tasks.map((task) => {
    const findings = REVIEW_FINDINGS[task.id];
    return findings
      ? {
          ...task,
          review: {
            ...task.review,
            findings: [...(task.review.findings ?? []), ...findings],
          },
        }
      : task;
  });
}
