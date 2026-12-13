import { METHOD_FEATURES, writesOutside } from '../../domain/proof/catalog';
import type { ServiceKey } from '../../domain/proof/catalog';
import type { RealFeatureId, RehearsalTarget } from '../../domain/proof/model';
import type { UseOutcome } from '../../domain/proof/proof-state';
import { problemText } from '../../domain/proof/proof-state';
import type { Services } from '../ports';

/**
 * Os serviços de fora, vigiados: cada pedido conta para "o que já rodou de
 * verdade", e um pedido que escreveria lá fora, com o ensaio daquela conexão
 * ligado, é segurado (vira `RehearsalError`) em vez de enviado.
 *
 * Fica entre o motor e os adaptadores: nenhum caso de uso precisa saber disso.
 */

/** O ensaio segurou um pedido: nada foi enviado. `message` diz, em português, o que teria sido feito. */
export class RehearsalError extends Error {
  constructor(
    message: string,
    readonly target: RehearsalTarget,
    readonly feature: RealFeatureId,
  ) {
    super(message);
    this.name = 'RehearsalError';
  }
}

export interface WatchHooks {
  /** Se o ensaio desta conexão está ligado agora. */
  rehearsing(target: RehearsalTarget): boolean;
  /** Guarda o que seria escrito e devolve a frase que a tela mostra. */
  rehearse(input: { service: ServiceKey; method: string; args: readonly unknown[]; target: RehearsalTarget; feature: RealFeatureId }): string;
  /** Uma função rodou de verdade (ou falhou). */
  used(feature: RealFeatureId, outcome: UseOutcome): void;
}

/**
 * Recusas que provam que o serviço respondeu: o Azure disse não ao card ou ao
 * voto, o card mudou antes, o SQL não era só de leitura. A conexão funcionou.
 */
const ANSWERED = new Set(['CardRefusedError', 'VoteRefusedError', 'CardChangedError']);

function outcomeOf(error: unknown): UseOutcome | null {
  const name = String((error as Error)?.name ?? '');
  if (name === 'AbortError' || name === 'RehearsalError' || name === 'NotAvailableError') return null;
  if (ANSWERED.has(name)) return { ok: true };
  if (name === 'DatabaseError' && (error as { kind?: unknown }).kind === 'refused') return { ok: true };
  return { ok: false, problem: problemText(error) };
}

/**
 * Um serviço vigiado. `hooks` pode ser pedido na hora: o especialista em
 * CloudFormation é montado antes do motor que guarda o ensaio. Sem ganchos
 * ainda (o app abrindo), o pedido passa direto.
 */
export function watchService<T extends object>(service: ServiceKey, target: T, given: WatchHooks | (() => WatchHooks | undefined)): T {
  const features = METHOD_FEATURES[service];
  const hooksNow = (): WatchHooks | undefined => (typeof given === 'function' ? given() : given);
  return new Proxy(target, {
    get(object, property, receiver) {
      const value = Reflect.get(object, property, receiver) as unknown;
      if (typeof property !== 'string' || typeof value !== 'function') return value;
      const feature = features[property];
      if (!feature) return (value as (...args: unknown[]) => unknown).bind(object);
      return (...args: unknown[]): unknown => {
        const hooks = hooksNow();
        if (!hooks) return (value as (...given: unknown[]) => unknown).apply(object, args);
        const writes = writesOutside(service, property, args);
        if (writes && hooks.rehearsing(writes)) {
          const said = hooks.rehearse({ service, method: property, args, target: writes, feature });
          return Promise.reject(new RehearsalError(said, writes, feature));
        }
        let result: unknown;
        try {
          result = (value as (...given: unknown[]) => unknown).apply(object, args);
        } catch (error) {
          const outcome = outcomeOf(error);
          if (outcome) hooks.used(feature, outcome);
          throw error;
        }
        if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
          return (result as Promise<unknown>).then(
            (answer) => {
              hooks.used(feature, { ok: true });
              return answer;
            },
            (error: unknown) => {
              const outcome = outcomeOf(error);
              if (outcome) hooks.used(feature, outcome);
              throw error;
            },
          );
        }
        hooks.used(feature, { ok: true });
        return result;
      };
    },
  });
}

/** Os mesmos serviços, vigiados. Os que não falam com fora (a IA local, a voz) passam como estão. */
export function watchServices(services: Services, hooks: WatchHooks): Services {
  const watched: Services = { ...services };
  for (const key of Object.keys(METHOD_FEATURES) as ServiceKey[]) {
    const service = (services as Partial<Record<ServiceKey, unknown>>)[key];
    if (service) (watched as Record<string, unknown>)[key] = watchService(key, service as object, hooks);
  }
  return watched;
}
