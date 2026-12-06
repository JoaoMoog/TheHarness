import type { AiProviderId, Connection, Variable } from '../model';
import { variableValue } from '../connections/variables';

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

/** O modelo da IA em uso: o de Administração (COPILOT_MODELO ou BEDROCK_MODELO), ou "auto", para o próprio serviço escolher. */
export function modelFor(snapshot: Parameters<typeof aiTarget>[0]): string {
  return variableValue(snapshot.variables, aiTarget(snapshot) === 'bedrock' ? 'BEDROCK_MODELO' : 'COPILOT_MODELO') ?? 'auto';
}
