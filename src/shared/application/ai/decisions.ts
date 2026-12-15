import type { MaestroApi, Snapshot, WhoTakesCard } from '../../contracts/api';
import { agentQuestions } from '../../domain/ai/decisions';
import { flowsOf } from '../../domain/ai/flows';
import { t } from '../../presentation/textos';
import { isAbort } from '../ports';
import type { Services } from '../ports';
import { aiOf } from './ai';

/**
 * "Quem pega este card" (ideia 1 de dezembro): uma pergunta rápida de sim ou
 * não por fluxo de agentes, todas de uma vez, ao modelo de decisão do Copilot.
 * Nada é guardado e nada sai do app: a resposta volta para a tela, e só o
 * clique da pessoa em "Rodar" começa o fluxo.
 */

export interface DecisionsHost {
  read(): Snapshot;
  services: Services;
}

export type DecisionActions = Pick<MaestroApi, 'whoTakesCard'>;

const WHO_TIMEOUT_MS = 15_000;

export function decisionActions(host: DecisionsHost): DecisionActions {
  return {
    async whoTakesCard(taskId): Promise<WhoTakesCard> {
      const snapshot = host.read();
      const task = snapshot.tasks.find((each) => each.id === taskId);
      if (!task) return { kind: 'failed' };
      const ai = aiOf(host.services, snapshot);
      if (!ai) return { kind: 'no-ai' };
      if (!ai.service.decide) return { kind: 'unavailable' };
      const flows = flowsOf(snapshot.settings);
      const asked = agentQuestions(
        { title: task.title, text: task.summary, type: task.card?.type },
        flows.map((flow) => ({
          id: flow.id,
          name: flow.name,
          does: `${t.flows.kindLong[flow.kind]} Passos: ${flow.steps.map((step) => t.flows.stepDoes[step.agent]).join('; ')}.`,
        })),
      );
      try {
        const result = await ai.service.decide(asked.input, AbortSignal.timeout(WHO_TIMEOUT_MS));
        if (!result) return { kind: 'unavailable' };
        return { kind: 'answered', model: result.model, picks: asked.read(result).map((pick) => ({ flowId: pick.agentId, certainty: pick.certainty })) };
      } catch (error) {
        if (isAbort(error)) return { kind: 'failed' };
        return { kind: 'failed' };
      }
    },
  };
}
