import type { AiProviderId } from '../../domain/model';
import { aiTarget } from '../../domain/ai/ai-provider';
import type { AiService, Services } from '../ports';

/**
 * A IA a que um pedido vai agora (`domain/ai/ai-provider`), com o serviço que a
 * faz: o GitHub Copilot do usuário, em `services.ai`. Sem ele, não há IA.
 */
export function aiOf(
  services: Services,
  snapshot: Parameters<typeof aiTarget>[0],
): { id: AiProviderId; service: AiService } | null {
  const id = aiTarget(snapshot);
  const service = serviceOf(services, id);
  return service ? { id, service } : null;
}

export const serviceOf = (services: Services, _id: AiProviderId): AiService | undefined => services.ai;
