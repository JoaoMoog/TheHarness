import type { Variable } from '../model';
import { variableValue } from '../connections/variables';

/**
 * O grupo do time no Teams (0.50.0): onde o resumo da daily, a retrospectiva,
 * as notas da Subida e o cartão de entrega são postados, sempre depois do
 * "Aprovar". Escolhido em Ajustes › Conexões › Teams, como o de homologação.
 */
export interface TeamGroup {
  chatId: string;
  chatName: string;
}

export function teamGroupOf(variables: readonly Variable[]): TeamGroup | null {
  const chatId = variableValue(variables, 'TEAMS_TIME_GRUPO')?.trim();
  if (!chatId) return null;
  return { chatId, chatName: variableValue(variables, 'TEAMS_TIME_NOME')?.trim() || 'Grupo do time' };
}
