import type { AgentId, AiProviderId, Connection, Settings, Variable } from '../model';
import { variableValue } from '../connections/variables';
import { agentModelOf, modelSpec } from './agent-models';

/**
 * Qual IA o app usa agora. São duas possíveis, o GitHub Copilot e o Claude no
 * AWS Bedrock, e a pessoa pode usar só uma delas ou as duas. Tudo o que o app
 * faz com IA (organizar um pedido, pré-validar, a Conversa) vai para uma só:
 *
 * - a escolhida em Administração (IA_PROVEDOR), quando ela está conectada;
 * - senão, a que estiver conectada, o Copilot primeiro;
 * - sem nenhuma conectada, nenhuma.
 */

/** O que decide a IA: as conexões (sem elas, nenhuma está conectada) e Administração. */
export interface AiChoiceInput {
  connections?: readonly Pick<Connection, 'id' | 'status'>[];
  variables: readonly Variable[];
}

export const AI_PROVIDERS: readonly AiProviderId[] = ['copilot', 'bedrock'];

export const isAiProvider = (id: string): id is AiProviderId => (AI_PROVIDERS as readonly string[]).includes(id);

export function activeAi(
  snapshot: AiChoiceInput,
): AiProviderId | null {
  const connected = (id: AiProviderId): boolean =>
    (snapshot.connections ?? []).some((connection) => connection.id === id && connection.status === 'connected');
  const chosen = variableValue(snapshot.variables, 'IA_PROVEDOR');
  if (chosen && isAiProvider(chosen) && connected(chosen)) return chosen;
  return AI_PROVIDERS.find(connected) ?? null;
}

/**
 * A IA a que um pedido vai, mesmo sem nenhuma conectada ainda: a escolhida, a
 * conectada, ou o Copilot (o caminho de sempre, que diz o que falta).
 */
export function aiTarget(
  snapshot: AiChoiceInput,
): AiProviderId {
  const chosen = variableValue(snapshot.variables, 'IA_PROVEDOR');
  return activeAi(snapshot) ?? (chosen && isAiProvider(chosen) ? chosen : 'copilot');
}

/**
 * O modelo de um pedido à IA. Com o agente que faz o trabalho: o modelo dele
 * (o que a pessoa escolheu na tela Agentes, ou o sugerido pela lista do
 * provedor, `domain/ai/agent-models`), já com o nível e o raciocínio. Sem
 * agente, ou sem lista ainda: o de Administração (COPILOT_MODELO ou
 * BEDROCK_MODELO), ou "auto", para o próprio serviço escolher.
 */
export function modelFor(snapshot: AiChoiceInput & { settings?: Pick<Settings, 'agentModels' | 'modelCatalogs'> }, agent?: AgentId): string {
  const target = aiTarget(snapshot);
  const chosen = agent ? agentModelOf(snapshot.settings, target, agent) : undefined;
  if (chosen) return modelSpec(chosen.choice);
  return variableValue(snapshot.variables, target === 'bedrock' ? 'BEDROCK_MODELO' : 'COPILOT_MODELO') ?? 'auto';
}

/** Só o nome do modelo, sem o nível e o raciocínio que `modelFor` junta. */
export const plainModel = (spec: string): string => spec.split('#', 1)[0] ?? spec;
