import { isReply } from './protocol';
import type { Envelope, LocalAiHello, LocalAiProblem, LocalAiPurpose, LocalAiRequest, ResultOf } from './protocol';

/**
 * Talks to the local AI's own process (worker.ts). The process is started on
 * the first request and stopped by `stop()`: when the work is done, when it
 * takes too long, and when the work is cancelled (the person came back).
 * Stopping the process is the only way to cut a model short mid-answer, and
 * the way its memory comes back.
 *
 * How the process is started is given from outside: an Electron utility
 * process in the app (utility.ts), a plain Node child in the tests.
 */

/** A started process, seen from here. */
export interface WorkerHandle {
  post(message: Envelope): void;
  onMessage(listener: (message: unknown) => void): void;
  onExit(listener: (code: number | null) => void): void;
  kill(): void;
}

export type ForkWorker = () => WorkerHandle;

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

interface Pending {
  resolve(value: unknown): void;
  reject(error: LocalAiError): void;
}

export class LocalAiClient {
  private worker: WorkerHandle | null = null;
  private greeting: Promise<LocalAiHello> | null = null;
  private readonly pending = new Map<number, Pending>();
  private readonly models = new Map<LocalAiPurpose, string>();
  private sequence = 0;
  private line: Promise<unknown> = Promise.resolve();
  private lastProblem = '';
  private readonly timings: LocalAiTimings;

  constructor(
    private readonly fork: ForkWorker,
    timings: Partial<LocalAiTimings> = {},
  ) {
    this.timings = { ...TIMINGS, ...timings };
  }

  /** True while the process is running. */
  get running(): boolean {
    return this.worker !== null;
  }

  /** What went wrong last, for the diagnostics. */
  get problem(): string {
    return this.lastProblem;
  }

  /** The model file loaded for this purpose, while the process lives. */
  loaded(purpose: LocalAiPurpose): string | undefined {
    return this.models.get(purpose);
  }

  /** Starts the process if it is not running, and waits for it to say hello. */
  start(): Promise<LocalAiHello> {
    if (this.greeting) return this.greeting;
    const worker = this.spawn();
    const greeting = this.send(worker, { kind: 'hello' }, this.timings.helloMs) as Promise<LocalAiHello>;
    this.greeting = greeting;
    greeting.catch(() => {
      if (this.worker === worker) this.stop();
    });
    return greeting;
  }

  /**
   * One request at a time, in the order they came. Cancelling a request that
   * is running stops the process; one still waiting its turn just leaves.
   */
  request<R extends LocalAiRequest>(request: R, signal?: AbortSignal): Promise<ResultOf<R>> {
    const run = async (): Promise<unknown> => {
      if (signal?.aborted) throw new LocalAiError('stopped');
      await this.start();
      const worker = this.worker;
      if (!worker) throw new LocalAiError('crashed', this.lastProblem);
      const result = await this.send(worker, request, this.timeoutOf(request), signal);
      if (request.kind === 'load') this.models.set(request.purpose, request.modelPath);
      if (request.kind === 'unload') this.models.delete(request.purpose);
      return result;
    };
    const next = this.line.then(run, run);
    this.line = next.catch(() => undefined);
    return next as Promise<ResultOf<R>>;
  }

  /** Stops the process. Whatever was waiting for it fails with `problem`. */
  stop(problem: LocalAiProblem = 'stopped'): void {
    const worker = this.worker;
    this.worker = null;
    this.greeting = null;
    this.models.clear();
    for (const waiting of this.pending.values()) waiting.reject(new LocalAiError(problem, this.lastProblem));
    this.pending.clear();
    worker?.kill();
  }

  private timeoutOf(request: LocalAiRequest): number {
    switch (request.kind) {
      case 'hello':
        return this.timings.helloMs;
      case 'load':
        return this.timings.loadMs;
      case 'unload':
        return this.timings.unloadMs;
      case 'embed':
        return this.timings.embedMs;
      case 'ask':
        return this.timings.askMs;
    }
  }

  private spawn(): WorkerHandle {
    const worker = this.fork();
    this.worker = worker;
    worker.onMessage((message) => {
      if (!isReply(message)) return;
      const waiting = this.pending.get(message.id);
      if (!waiting) return;
      this.pending.delete(message.id);
      if (message.ok) {
        waiting.resolve(message.result);
      } else {
        this.lastProblem = message.detail ?? message.problem;
        waiting.reject(new LocalAiError(message.problem, message.detail));
      }
    });
    worker.onExit((code) => {
      if (this.worker !== worker) return;
      this.lastProblem = `the local AI's process stopped by itself (${String(code)})`;
      this.stop('crashed');
    });
    return worker;
  }

  private send(worker: WorkerHandle, request: LocalAiRequest, timeoutMs: number, signal?: AbortSignal): Promise<unknown> {
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const settled = (): void => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancelled);
        this.pending.delete(id);
      };
      const timer = setTimeout(() => {
        settled();
        this.lastProblem = `"${request.kind}" took longer than ${Math.round(timeoutMs / 1000)} s`;
        reject(new LocalAiError('timeout', this.lastProblem));
        this.stop('timeout');
      }, timeoutMs);
      const cancelled = (): void => {
        settled();
        reject(new LocalAiError('stopped'));
        this.stop('stopped');
      };
      signal?.addEventListener('abort', cancelled, { once: true });
      this.pending.set(id, {
        resolve: (value) => {
          settled();
          resolve(value);
        },
        reject: (error) => {
          settled();
          reject(error);
        },
      });
      try {
        worker.post({ id, ...request } as Envelope);
      } catch (error) {
        settled();
        reject(new LocalAiError('crashed', String((error as Error)?.message ?? error)));
      }
    });
  }
}
