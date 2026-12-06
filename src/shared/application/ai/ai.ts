import type { AiProviderId } from '../../domain/model';
import { aiTarget } from '../../domain/ai/ai-provider';
import type { AiService, Services } from '../ports';

/**
 * A IA a que um pedido vai agora (`domain/ai/ai-provider`), com o serviço que a
 * faz: o GitHub Copilot em `services.ai`, o Claude no Bedrock em
 * `services.bedrock`. Sem o serviço dela, não há IA.
 */
export function aiOf(
  services: Services,
  snapshot: Parameters<typeof aiTarget>[0],
): { id: AiProviderId; service: AiService } | null {
  const id = aiTarget(snapshot);
  const service = serviceOf(services, id);
  return service ? { id, service } : null;
}

export const serviceOf = (services: Services, id: AiProviderId): AiService | undefined =>
  id === 'bedrock' ? services.bedrock : services.ai;
