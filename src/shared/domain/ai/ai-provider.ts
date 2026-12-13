import type { AgentId, AiProviderId, Connection, Settings, Variable } from '../model';
import { variableValue } from '../connections/variables';
import { agentModelOf, modelSpec } from './agent-models';

/**
 * Qual IA o app usa: o GitHub Copilot do usuário, e só ele. Tudo o que o app
 * faz com IA (organizar um pedido, pré-validar, os agentes, a Conversa) passa
 * pela conta do Copilot de quem usa o app. A AWS continua conectável, mas para
 * outras coisas: a voz do Amazon Polly, a saúde de produção, os custos da AWS e
 * o especialista em CloudFormation. Até a 0.33 o Claude no Bedrock também
 * podia ser a IA; isso acabou em 13/12/2026, por decisão do João.
 */

/** O que decide a IA: as conexões (sem elas, nenhuma está conectada) e Administração. */
export interface AiChoiceInput {
  connections?: readonly Pick<Connection, 'id' | 'status'>[];
  variables: readonly Variable[];
}

export const AI_PROVIDERS: readonly AiProviderId[] = ['copilot'];

export const isAiProvider = (id: string): id is AiProviderId => (AI_PROVIDERS as readonly string[]).includes(id);

/** A IA conectada agora: o Copilot, quando está conectado; senão, nenhuma. */
export function activeAi(snapshot: AiChoiceInput): AiProviderId | null {
  return (snapshot.connections ?? []).some((connection) => connection.id === 'copilot' && connection.status === 'connected') ? 'copilot' : null;
}

/** A IA a que um pedido vai, mesmo sem ela conectada ainda: o Copilot (o caminho que diz o que falta). */
export function aiTarget(_snapshot: AiChoiceInput): AiProviderId {
  return 'copilot';
}

/**
 * O modelo de um pedido à IA. Com o agente que faz o trabalho: o modelo dele
 * (o que a pessoa escolheu na tela Agentes, ou o sugerido pela lista do
 * Copilot, `domain/ai/agent-models`), já com o nível e o raciocínio. Sem
 * agente, ou sem lista ainda: o de Administração (COPILOT_MODELO), ou "auto",
 * para o próprio Copilot escolher.
 */
export function modelFor(snapshot: AiChoiceInput & { settings?: Pick<Settings, 'agentModels' | 'modelCatalogs'> & Partial<Pick<Settings, 'agentLevels'>> }, agent?: AgentId): string {
  const chosen = agent ? agentModelOf(snapshot.settings, 'copilot', agent) : undefined;
  if (chosen) return modelSpec(chosen.choice);
  return variableValue(snapshot.variables, 'COPILOT_MODELO') ?? 'auto';
}

/** Só o nome do modelo, sem o nível e o raciocínio que `modelFor` junta. */
export const plainModel = (spec: string): string => spec.split('#', 1)[0] ?? spec;
