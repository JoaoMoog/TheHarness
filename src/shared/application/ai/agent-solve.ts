import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { ChatRequest } from '../../domain/chat/model';
import { keptChatRequests } from '../../domain/chat/requests';
import { cleanPending, withSolve } from '../../domain/ai/agent-solve';
import type { AgentSolve } from '../../domain/ai/agent-solve';
import { changeTask } from '../../domain/connections/connected-state';
import { clearWaitingOn, setWaitingOn } from '../../domain/tasks/follow-up';
import { learn } from '../../domain/brain/brain-state';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';

/**
 * "Resolver com o agente": guarda o que a pessoa respondeu antes de começar
 * (a branch e a pendência) e, sem pendência, põe o fluxo de agentes do tipo do
 * card para trabalhar. Com pendência, a tarefa espera: quem pode responder
 * entra em "Esperando alguém", e o estado de pendente no card do Azure vira um
 * pedido "Para aprovar" (nada muda no Azure sem o "Aprovar").
 */

export interface SolveHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  /** O fluxo de agentes da tarefa (`application/ai/flows`). */
  runAgentFlow(taskId: string, flowId?: string): Promise<void>;
}

export type SolveActions = Pick<MaestroApi, 'solveWithAgent' | 'startSolve' | 'dropSolve'>;

export function solveActions(host: SolveHost): SolveActions {
  const { read, write } = host;
  const r = t.resolver;
  const now = (): string => host.context().now;

  function taskOf(taskId: string) {
    const task = read().tasks.find((candidate) => candidate.id === taskId);
    if (!task) throw new Error(`Unknown task "${taskId}".`);
    return task;
  }

  function note(snapshot: Snapshot, taskId: string, text: string): Snapshot {
    return changeTask(snapshot, taskId, (task) => ({ ...task, lastActivityAt: now(), history: [{ at: now(), text }, ...task.history] }));
  }

  /** O fluxo começa a partir da branch guardada; a pendência que havia sai de "Esperando alguém". */
  async function begin(taskId: string): Promise<void> {
    const task = taskOf(taskId);
    const solve = task.solve;
    if (!solve) return;
    let next = read();
    // Só tira a espera que nasceu daqui: uma espera de outro jeito (outro time, outro card) continua.
    if (solve.pending?.who && task.waitingOn?.who === solve.pending.who && !task.waitingOn.card) next = clearWaitingOn(next, taskId, host.context());
    const { pending: _answered, ...rest } = solve;
    next = changeTask(next, taskId, (current) => withSolve(current, { ...rest, status: 'started', startedAt: now() }));
    write(next);
    await host.runAgentFlow(taskId, solve.flowId);
  }

  return {
    async solveWithAgent(taskId, input) {
      const task = taskOf(taskId);
      const pending = cleanPending(input.pending);
      const at = now();
      let snapshot = read();
      let card: AgentSolve['card'];
      if (pending && input.cardState && task.cardId !== undefined && input.cardState.to !== input.cardState.from) {
        // O card no Azure só muda com o "Aprovar": o pedido entra na caixa "Para aprovar".
        const request: ChatRequest = {
          kind: 'card-state',
          cardId: task.cardId,
          title: task.title,
          from: input.cardState.from,
          to: input.cardState.to,
          id: globalThis.crypto.randomUUID(),
          at,
          asked: r.request(pending.who),
          status: 'waiting',
          origin: 'agent-solve',
        };
        snapshot = { ...snapshot, chatRequests: keptChatRequests([request, ...(snapshot.chatRequests ?? [])]) };
        card = { from: input.cardState.from, to: input.cardState.to, requestId: request.id };
      }
      const solve: AgentSolve = { from: input.from, at, status: pending ? 'waiting' : 'started', ...(input.flowId ? { flowId: input.flowId } : {}), ...(pending ? { pending } : {}), ...(card ? { card } : {}) };
      snapshot = changeTask(snapshot, taskId, (current) => withSolve(current, solve));
      if (pending?.who) snapshot = setWaitingOn(snapshot, taskId, { who: pending.who, ...(pending.what ? { what: pending.what } : {}) }, host.context());
      snapshot = note(snapshot, taskId, pending ? r.history.waiting(pending.who) : r.history.asked);
      write(snapshot);
      if (pending) return { started: false, ...(card ? { requestId: card.requestId } : {}) };
      await begin(taskId);
      return { started: true };
    },

    async startSolve(taskId, answer) {
      const task = taskOf(taskId);
      if (task.solve?.status !== 'waiting') return;
      const said = answer?.trim().slice(0, 600);
      let next = note(read(), taskId, said ? r.history.answeredWith(said) : r.history.answered);
      // A resposta que destravou a tarefa vira memória do Maestro, se o juiz do Cérebro achar que vale.
      if (said) {
        next = learn(
          next,
          {
            kind: 'how-it-works',
            text: said,
            systemId: task.systemId,
            repositoryIds: [],
            paths: [],
            source: { kind: 'answer', taskId, ...(task.solve.pending?.what ? { said: task.solve.pending.what.slice(0, 300) } : {}) },
          },
          host.context(),
        ).snapshot;
      }
      write(next);
      await begin(taskId);
    },

    async dropSolve(taskId) {
      const task = taskOf(taskId);
      const solve = task.solve;
      if (!solve) return;
      let next = read();
      if (solve.pending?.who && task.waitingOn?.who === solve.pending.who && !task.waitingOn.card) next = clearWaitingOn(next, taskId, host.context());
      // O pedido do card que ainda espera sai junto: a pessoa desistiu de esperar.
      if (solve.card) next = { ...next, chatRequests: (next.chatRequests ?? []).map((each) => (each.id === solve.card!.requestId && each.status === 'waiting' ? { ...each, status: 'refused' as const, decidedAt: now() } : each)) };
      next = changeTask(next, taskId, ({ solve: _dropped, ...rest }) => rest);
      write(note(next, taskId, r.history.dropped));
    },
  };
}
