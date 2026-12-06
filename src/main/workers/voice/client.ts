import { WorkerClient } from '../worker-client';
import type { ForkWorker } from '../worker-client';
import type { VoiceHello, VoiceProblem, VoiceRequest, VoiceResultOf } from './protocol';

/**
 * Conversa com o processo à parte da voz (worker.ts), pelo cliente de processos
 * do app: ele inicia no primeiro pedido e é parado quando a conversa acaba,
 * quando demora demais e quando a pessoa cancela.
 */

/** Quanto tempo cada tipo de pedido pode levar antes de o processo ser parado. */
export interface VoiceTimings {
  helloMs: number;
  loadMs: number;
  transcribeMs: number;
  unloadMs: number;
}

const TIMINGS: VoiceTimings = {
  // A primeira partida carrega o motor, e o antivírus pode querer olhar o arquivo dele antes.
  helloMs: 60_000,
  loadMs: 60_000,
  // Um minuto de fala num processador lento, com folga.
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

  /** O arquivo de modelo carregado, enquanto o processo vive. */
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
