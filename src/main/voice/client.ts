import { WorkerClient } from '../worker-client';
import type { ForkWorker } from '../worker-client';
import type { VoiceHello, VoiceProblem, VoiceRequest, VoiceResultOf } from './protocol';

/**
 * Talks to the voice's own process (worker.ts), through the app's process
 * client: started on the first request, stopped when the conversation is
 * over, when it takes too long, and when the person cancels.
 */

/** How long each kind of request may take before the process is stopped. */
export interface VoiceTimings {
  helloMs: number;
  loadMs: number;
  transcribeMs: number;
  unloadMs: number;
}

const TIMINGS: VoiceTimings = {
  // The first start loads the engine, and the antivirus may want to look at its file first.
  helloMs: 60_000,
  loadMs: 60_000,
  // A minute of speech on a slow processor, with room to spare.
  transcribeMs: 120_000,
  unloadMs: 10_000,
};

export class VoiceError extends Error {
  constructor(
    readonly problem: VoiceProblem,
    readonly detail = '',
  ) {
    super(detail ? `${problem}: ${detail}` : problem);
    this.name = 'VoiceError';
  }
}

function timeoutOf(timings: VoiceTimings, request: VoiceRequest): number {
  switch (request.kind) {
    case 'hello':
      return timings.helloMs;
    case 'load':
      return timings.loadMs;
    case 'transcribe':
      return timings.transcribeMs;
    case 'unload':
      return timings.unloadMs;
  }
}

export class VoiceClient extends WorkerClient<VoiceRequest, VoiceProblem> {
  private model: string | undefined;

  constructor(fork: ForkWorker, timings: Partial<VoiceTimings> = {}) {
    const all = { ...TIMINGS, ...timings };
    super({
      fork,
      hello: { kind: 'hello' },
      timeoutOf: (request) => timeoutOf(all, request),
      problems: { stopped: 'stopped', crashed: 'crashed', timeout: 'timeout' },
      error: (problem, detail) => new VoiceError(problem, detail),
      name: "the voice's process",
    });
  }

  /** The model file loaded, while the process lives. */
  get loadedModel(): string | undefined {
    return this.model;
  }

  override start(): Promise<VoiceHello> {
    return super.start() as Promise<VoiceHello>;
  }

  override request<R extends VoiceRequest>(request: R, signal?: AbortSignal): Promise<VoiceResultOf<R>> {
    return super.request(request, signal) as Promise<VoiceResultOf<R>>;
  }

  protected override answered(request: VoiceRequest): void {
    if (request.kind === 'load') this.model = request.modelPath;
    if (request.kind === 'unload') this.model = undefined;
  }

  protected override stopped(): void {
    this.model = undefined;
  }
}
