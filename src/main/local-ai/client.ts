import { WorkerClient } from '../worker-client';
import type { ForkWorker } from '../worker-client';
import type { LocalAiHello, LocalAiProblem, LlamaPurpose, LocalAiRequest, ResultOf } from './protocol';

/**
 * Talks to the local AI's own process (worker.ts), through the app's
 * process client (../worker-client.ts): started on the first request, and
 * stopped when the work is done, when it takes too long, and when the work is
 * cancelled (the person came back). Stopping the process is the only way to
 * cut a model short mid-answer, and the way its memory comes back.
 */

export type { ForkWorker, WorkerHandle } from '../worker-client';

/** How long each kind of request may take before the process is stopped. */
export interface LocalAiTimings {
  helloMs: number;
  loadMs: number;
  unloadMs: number;
  embedMs: number;
  askMs: number;
}

const TIMINGS: LocalAiTimings = {
  // The first start loads the engine, and the antivirus may want to look at its files first.
  helloMs: 60_000,
  // A model of a few GB read from a slow disk.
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

  /** The model file loaded for this purpose, while the process lives. */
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
