import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { CloudAsk, ResumeKind, Task } from '../../domain/model';
import { changeTask } from '../../domain/connections/connected-state';
import { interruptedWork, leaveInterrupted } from '../../domain/ai/resume';
import type { Interrupted } from '../../domain/ai/resume';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';

/**
 * "Retomar" e "Deixar assim" do trabalho que parou quando o app fechou
 * (`domain/ai/resume`). Retomar usa o mesmo botão de cada agente, com o que a
 * pessoa tinha pedido (a pilha do CloudFormation, a pergunta ao banco): o gasto
 * segue os mesmos limites de sempre.
 */

export interface ResumeHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  /** Começa de novo cada trabalho; o que ele devolve é ignorado (o trabalho mostra em que pé está na tarefa). */
  begin: {
    flow(taskId: string): Promise<void>;
    prevalidation(taskId: string): unknown;
    reproduction(taskId: string): unknown;
    fix(taskId: string, options: { draft?: boolean }): unknown;
    testPlan(taskId: string): unknown;
    cloudCheck(taskId: string, ask: CloudAsk): unknown;
    dataAnalysis(taskId: string, ask: { question: string; databaseIds: readonly string[] }): unknown;
  };
}

export type ResumeActions = Pick<MaestroApi, 'resumeInterrupted' | 'leaveInterrupted'>;

export function resumeActions(host: ResumeHost): ResumeActions {
  const { read, write } = host;

  function pick(taskId: string | undefined): Interrupted[] {
    return interruptedWork(read()).filter((each) => taskId === undefined || each.taskId === taskId);
  }

  async function start(task: Task, kind: ResumeKind): Promise<void> {
    switch (kind) {
      case 'flow':
        return host.begin.flow(task.id);
      case 'prevalidation':
        host.begin.prevalidation(task.id);
        return;
      case 'reproduction':
        host.begin.reproduction(task.id);
        return;
      case 'fix':
        host.begin.fix(task.id, task.fix?.draft ? { draft: true } : {});
        return;
      case 'testPlan':
        host.begin.testPlan(task.id);
        return;
      case 'cloudCheck':
        host.begin.cloudCheck(task.id, task.cloudCheck?.ask ?? {});
        return;
      case 'dataAnalysis': {
        const asked = task.dataAnalysis;
        if (!asked) return;
        host.begin.dataAnalysis(task.id, { question: asked.question, databaseIds: asked.databaseIds });
        return;
      }
    }
  }

  return {
    async resumeInterrupted(taskId) {
      let resumed = 0;
      for (const each of pick(taskId)) {
        const task = read().tasks.find((candidate) => candidate.id === each.taskId);
        if (!task) continue;
        try {
          await start(task, each.kind);
        } catch {
          // Sem IA, sem acesso ao código, sem banco: o trabalho continua "parou quando o app fechou", com o botão dele na tarefa.
          continue;
        }
        resumed += 1;
        const at = host.context().now;
        write(changeTask(read(), each.taskId, (current) => ({ ...current, history: [{ at, text: t.resume.history(t.resume.kind[each.kind]) }, ...current.history] })));
      }
      return resumed;
    },

    async leaveInterrupted(taskId) {
      const byTask = new Map<string, string[]>();
      for (const each of pick(taskId)) byTask.set(each.taskId, [...(byTask.get(each.taskId) ?? []), each.runId]);
      let next = read();
      for (const [id, runIds] of byTask) next = changeTask(next, id, (task) => leaveInterrupted(task, runIds));
      if (byTask.size > 0) write(next);
    },
  };
}
