import { WorkerClient } from '../worker-client';
import type { ForkWorker } from '../worker-client';
import type { LocalAiHello, LocalAiProblem, LlamaPurpose, LocalAiRequest, ResultOf } from './protocol';

/**
 * Conversa com o processo à parte da IA local (worker.ts), pelo cliente de
 * processos do app (../worker-client.ts): ele inicia no primeiro pedido e é
 * parado quando o trabalho termina, quando demora demais e quando o trabalho é
 * cancelado (a pessoa voltou). Parar o processo é o único jeito de interromper
 * um modelo no meio de uma resposta, e é assim que a memória dele volta.
 */

export type { ForkWorker, WorkerHandle } from '../worker-client';

/** Quanto tempo cada tipo de pedido pode levar antes de o processo ser parado. */
export interface LocalAiTimings {
  helloMs: number;
  loadMs: number;
  unloadMs: number;
  embedMs: number;
  askMs: number;
}

const TIMINGS: LocalAiTimings = {
  // A primeira partida carrega o motor, e o antivírus pode querer olhar os arquivos dele antes.
  helloMs: 60_000,
  // Um modelo de alguns GB lido de um disco lento.
  loadMs: 300_000,
  unloadMs: 30_000,
  embedMs: 120_000,
  askMs: 300_000,
};

export class LocalAiError extends Error {
  constructor(
    readonly problem: LocalAiProblem,
    readonly detail = '',
  ) {
    super(detail ? `${problem}: ${detail}` : problem);
    this.name = 'LocalAiError';
  }
}

function timeoutOf(timings: LocalAiTimings, request: LocalAiRequest): number {
  switch (request.kind) {
    case 'hello':
      return timings.helloMs;
    case 'load':
      return timings.loadMs;
    case 'unload':
      return timings.unloadMs;
    case 'embed':
      return timings.embedMs;
    case 'ask':
      return timings.askMs;
  }
}

export class LocalAiClient extends WorkerClient<LocalAiRequest, LocalAiProblem> {
  private readonly models = new Map<LlamaPurpose, string>();

  constructor(fork: ForkWorker, timings: Partial<LocalAiTimings> = {}) {
    const all = { ...TIMINGS, ...timings };
    super({
      fork,
      hello: { kind: 'hello' },
      timeoutOf: (request) => timeoutOf(all, request),
      problems: { stopped: 'stopped', crashed: 'crashed', timeout: 'timeout' },
      error: (problem, detail) => new LocalAiError(problem, detail),
      name: "the local AI's process",
    });
  }

  /** O arquivo de modelo carregado para este fim, enquanto o processo vive. */
  loaded(purpose: LlamaPurpose): string | undefined {
    return this.models.get(purpose);
  }

  override start(): Promise<LocalAiHello> {
    return super.start() as Promise<LocalAiHello>;
  }

  override request<R extends LocalAiRequest>(request: R, signal?: AbortSignal): Promise<ResultOf<R>> {
    return super.request(request, signal) as Promise<ResultOf<R>>;
  }

  protected override answered(request: LocalAiRequest): void {
    if (request.kind === 'load') this.models.set(request.purpose, request.modelPath);
    if (request.kind === 'unload') this.models.delete(request.purpose);
  }

  protected override stopped(): void {
    this.models.clear();
  }
}
