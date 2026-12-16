import type { HandoffDraft, HandoffResult, HoursResult, MaestroApi, Snapshot } from '../../contracts/api';
import type { Task } from '../../domain/model';
import { projectOfCard } from '../../domain/tasks/cards';
import { variableValue } from '../../domain/connections/variables';
import { modelFor } from '../../domain/ai/ai-provider';
import { withTaskSpend } from '../../domain/tasks/cost';
import { handoffDraft, handoffFacts, handoffHtml, readHandoffAnswer } from '../../domain/tasks/handoff';
import { withHoursSent } from '../../domain/tasks/work-log';
import { redactSecrets } from '../../kernel/redact';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import { aiOf } from '../ai/ai';
import { aiTarget } from '../../domain/ai/ai-provider';
import { CardChangedError, CardRefusedError, ConnectError } from '../ports';
import type { Services } from '../ports';

/**
 * As horas no card e a passagem de bastão: as duas únicas coisas do "Meu dia"
 * que escrevem no Azure. A daily e a semana são só leitura do retrato
 * (`domain/checkin/daily`, `domain/tasks/week`), montadas na própria tela.
 *
 * Nada vai para o Azure sem o clique da pessoa, depois de ela conferir o que vai.
 */

export interface MyDayHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
}

export type MyDayActions = Pick<MaestroApi, 'sendHours' | 'draftHandoff' | 'handOff'>;

/** Quanto a IA pode levar para resumir uma tarefa. */
const HANDOFF_TIMEOUT_MS = 60_000;
/** O Azure guarda as horas com até duas casas. */
const round = (hours: number): number => Math.round(hours * 100) / 100;

/** O que o Azure disse, sem o código na frente. */
function saidOf(error: unknown): string {
  if (error instanceof CardRefusedError) return error.reason;
  if (error instanceof CardChangedError) return t.myDay.hours.changed;
  if (error instanceof ConnectError) return error.detail?.replace(/^\d{3}\s*/, '') || t.myDay.offline;
  return error instanceof Error ? error.message : String(error);
}

export function myDayActions(host: MyDayHost): MyDayActions {
  const { read, write, services } = host;
  const orgOf = (): string | undefined => variableValue(read().variables, 'AZURE_DEVOPS_ORG');
  const taskOf = (taskId: string): Task | undefined => read().tasks.find((task) => task.id === taskId);

  function changeTask(taskId: string, edit: (task: Task) => Task): void {
    const snapshot = read();
    write({ ...snapshot, tasks: snapshot.tasks.map((task) => (task.id === taskId ? edit(task) : task)) });
  }

  /** O card da tarefa no Azure, quando há como escrever nele. */
  function cardOf(task: Task): { org: string; project: string; cardId: number } | null {
    const org = orgOf();
    const project = task.card ? projectOfCard(task.card.url) : undefined;
    if (!services.azure || !org || !project || task.cardId === undefined) return null;
    return { org, project, cardId: task.cardId };
  }

  async function sendOne(taskId: string, day: string, hours: number, estimate?: number): Promise<HoursResult> {
    const task = taskOf(taskId);
    if (!task) return { taskId, ok: false, said: t.myDay.gone };
    const card = cardOf(task);
    if (!card) return { taskId, ok: false, said: task.cardId === undefined ? t.myDay.noCard : t.myDay.offline };
    const azure = services.azure!;
    const at = host.context().now;
    try {
      // Outra pessoa mexeu no card enquanto isso: lê de novo e tenta uma vez mais.
      for (let attempt = 0; ; attempt++) {
        const now = azure.completedWork ? await azure.completedWork(card.org, card.cardId) : { ...(await azure.cardNow(card.org, card.cardId)), completed: undefined };
        const total = round((now.completed ?? 0) + hours);
        try {
          await azure.changeCard(
            card.org,
            card.cardId,
            [
              { op: 'add', path: '/fields/Microsoft.VSTS.Scheduling.CompletedWork', value: total },
              // Com a estimativa: o que sobra dela vai no trabalho restante.
              ...(estimate ? [{ op: 'add' as const, path: '/fields/Microsoft.VSTS.Scheduling.RemainingWork', value: round(Math.max(0, estimate - total)) }] : []),
            ],
            now.rev,
          );
          changeTask(taskId, (latest) => {
            const { problem: _problem, ...kept } = withHoursSent(latest, day, hours, at).hours ?? { sent: [] };
            return { ...withHoursSent(latest, day, hours, at), hours: kept, history: [{ at, text: t.myDay.hours.history(hours, total) }, ...latest.history] };
          });
          return { taskId, ok: true, total };
        } catch (error) {
          if (error instanceof CardChangedError && attempt === 0) continue;
          throw error;
        }
      }
    } catch (error) {
      const said = redactSecrets(saidOf(error));
      changeTask(taskId, (latest) => ({ ...latest, hours: { sent: latest.hours?.sent ?? [], problem: { said, at } } }));
      return { taskId, ok: false, said };
    }
  }

  /** Um pedido à IA para o resumo de uma tarefa, contado na tarefa. `null` quando não deu: fica o das regras. */
  async function aiSummary(task: Task, to: string): Promise<string | null> {
    const snapshot = read();
    const system = snapshot.systems.find((candidate) => candidate.id === task.systemId);
    const ai = system?.aiAllowed && snapshot.features.ai ? aiOf(services, snapshot) : null;
    if (!ai?.service.assist) return null;
    try {
      const asked = await ai.service.assist(
        {
          kind: 'handoff',
          task: { title: task.title, summary: task.summary, ...(task.cardId !== undefined ? { cardId: task.cardId } : {}) },
          to,
          facts: handoffFacts(snapshot, task, new Date(host.context().now)),
          model: modelFor(snapshot, 'writer'),
        },
        AbortSignal.timeout(HANDOFF_TIMEOUT_MS),
      );
      if (asked.credits > 0) {
        const latest = read();
        const counted = { ...latest, aiUsage: { ...latest.aiUsage, used: latest.aiUsage.used + Math.ceil(asked.credits) } };
        write(withTaskSpend(counted, task.id, { kind: 'assist', provider: aiTarget(latest), credits: asked.credits, at: host.context().now }));
      }
      return readHandoffAnswer(asked.answer);
    } catch {
      return null;
    }
  }

  return {
    async sendHours(entries) {
      const results: HoursResult[] = [];
      // Um card de cada vez: o Azure conta as mudanças, e assim um erro não atrapalha os outros.
      for (const entry of entries) {
        const hours = round(entry.hours);
        if (!(hours > 0) || hours > 24) {
          results.push({ taskId: entry.taskId, ok: false, said: t.myDay.hours.invalid });
          continue;
        }
        results.push(await sendOne(entry.taskId, entry.day, hours, entry.estimate));
      }
      return results;
    },

    async draftHandoff(taskIds, to, options = {}) {
      const now = new Date(host.context().now);
      const drafts = await Promise.all(
        taskIds.map(async (taskId): Promise<HandoffDraft | null> => {
          const task = taskOf(taskId);
          if (!task) return null;
          const byAi = options.ai ? await aiSummary(task, to.trim()) : null;
          return byAi ? { taskId, summary: byAi, by: 'ai' } : { taskId, summary: handoffDraft(read(), task, now), by: 'rules' };
        }),
      );
      return drafts.filter((draft): draft is HandoffDraft => draft !== null);
    },

    async handOff(input) {
      const to = input.to.trim();
      if (!to) throw new Error('Nobody to hand off to.');
      const results: HandoffResult[] = [];
      for (const item of input.items) {
        const task = taskOf(item.taskId);
        if (!task) {
          results.push({ taskId: item.taskId, ok: false, said: t.myDay.gone });
          continue;
        }
        const card = cardOf(task);
        if (!card) {
          results.push({ taskId: item.taskId, ok: false, said: task.cardId === undefined ? t.myDay.noCard : t.myDay.offline });
          continue;
        }
        const azure = services.azure!;
        const summary = redactSecrets(item.summary.trim());
        try {
          await azure.saveComment(card.org, card.project, card.cardId, handoffHtml(to, summary));
          for (let attempt = 0; ; attempt++) {
            const { rev } = await azure.cardNow(card.org, card.cardId);
            try {
              await azure.changeCard(card.org, card.cardId, [{ op: 'add', path: '/fields/System.AssignedTo', value: to }], rev);
              break;
            } catch (error) {
              if (error instanceof CardChangedError && attempt === 0) continue;
              throw error;
            }
          }
        } catch (error) {
          results.push({ taskId: item.taskId, ok: false, said: redactSecrets(saidOf(error)) });
          continue;
        }
        const at = host.context().now;
        const snapshot = read();
        // Passada: sai da lista da pessoa (como feita), e deixa de ser a atual.
        write({
          ...snapshot,
          ...(snapshot.focus?.taskId === task.id ? { focus: undefined } : {}),
          tasks: snapshot.tasks.map((each) =>
            each.id === task.id
              ? { ...each, stage: 'done' as const, lastActivityAt: at, handoff: { to, at, summary }, history: [{ at, text: t.myDay.handoff.history(to) }, ...each.history] }
              : each,
          ),
        });
        results.push({ taskId: item.taskId, ok: true });
      }
      return results;
    },
  };
}
