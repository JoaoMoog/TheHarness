/**
 * Talks to one of the app's own processes: the local AI's, the voice's. The
 * process is started on the first request and stopped by `stop()`: when the
 * work is done, when it takes too long, and when the work is cancelled.
 * Stopping the process is the only way to cut a native engine short
 * mid-work, and the way its memory comes back.
 *
 * Requests go one at a time, in the order they came, each with its own time
 * limit. How the process is started is given from outside: an Electron
 * utility process in the app, a plain Node child in the tests.
 */

/** A started process, seen from here. */
export interface WorkerHandle {
  /** A request, with the number its reply will carry. */
  post(message: object): void;
  onMessage(listener: (message: unknown) => void): void;
  onExit(listener: (code: number | null) => void): void;
  kill(): void;
}

export type ForkWorker = () => WorkerHandle;

/** The three ways the client itself ends a request, in the process's own words. */
export interface ClientProblems<P extends string> {
  /** The app stopped it: the work was cancelled. */
  stopped: P;
  /** The process stopped on its own. */
  crashed: P;
  /** It took too long and was stopped. */
  timeout: P;
}

export interface WorkerClientOptions<Req extends { kind: string }, P extends string> {
  fork: ForkWorker;
  /** The request that opens the talk with a new process. */
  hello: Req;
  timeoutOf(request: Req): number;
  problems: ClientProblems<P>;
  /** What every failure becomes, so callers see one kind of error. */
  error(problem: P, detail?: string): Error;
  /** How the process is named in the diagnostics: "the local AI's process". */
  name: string;
}

type Reply<P> = { id: number; ok: true; result: unknown } | { id: number; ok: false; problem: P; detail?: string };

function isReply<P>(message: unknown): message is Reply<P> {
  if (typeof message !== 'object' || message === null) return false;
  const reply = message as Record<string, unknown>;
  return typeof reply['id'] === 'number' && typeof reply['ok'] === 'boolean';
}

interface Pending {
  resolve(value: unknown): void;
  reject(error: Error): void;
}

export class WorkerClient<Req extends { kind: string }, P extends string> {
  private worker: WorkerHandle | null = null;
  private greeting: Promise<unknown> | null = null;
  private readonly pending = new Map<number, Pending>();
  private sequence = 0;
  private line: Promise<unknown> = Promise.resolve();
  private lastProblem = '';

  constructor(private readonly options: WorkerClientOptions<Req, P>) {}

  /** True while the process is running. */
  get running(): boolean {
    return this.worker !== null;
  }

  /** What went wrong last, for the diagnostics. */
  get problem(): string {
    return this.lastProblem;
  }

  /** Starts the process if it is not running, and waits for it to say hello. */
  start(): Promise<unknown> {
    if (this.greeting) return this.greeting;
    const worker = this.spawn();
    const greeting = this.send(worker, this.options.hello, this.options.timeoutOf(this.options.hello));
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
  request(request: Req, signal?: AbortSignal): Promise<unknown> {
    const run = async (): Promise<unknown> => {
      if (signal?.aborted) throw this.options.error(this.options.problems.stopped);
      await this.start();
      const worker = this.worker;
      if (!worker) throw this.options.error(this.options.problems.crashed, this.lastProblem);
      const result = await this.send(worker, request, this.options.timeoutOf(request), signal);
      this.answered(request, result);
      return result;
    };
    const next = this.line.then(run, run);
    this.line = next.catch(() => undefined);
    return next;
  }

  /** Stops the process. Whatever was waiting for it fails with `problem`. */
  stop(problem: P = this.options.problems.stopped): void {
    const worker = this.worker;
    this.worker = null;
    this.greeting = null;
    this.stopped();
    for (const waiting of this.pending.values()) waiting.reject(this.options.error(problem, this.lastProblem));
    this.pending.clear();
    worker?.kill();
  }

  /** A request came back well: what the process now holds can be noted down. */
  protected answered(_request: Req, _result: unknown): void {}

  /** The process is gone, and whatever it held with it. */
  protected stopped(): void {}

  private spawn(): WorkerHandle {
    const worker = this.options.fork();
    this.worker = worker;
    worker.onMessage((message) => {
      if (!isReply<P>(message)) return;
      const waiting = this.pending.get(message.id);
      if (!waiting) return;
      this.pending.delete(message.id);
      if (message.ok) {
        waiting.resolve(message.result);
      } else {
        this.lastProblem = message.detail ?? message.problem;
        waiting.reject(this.options.error(message.problem, message.detail));
      }
    });
    worker.onExit((code) => {
      if (this.worker !== worker) return;
      this.lastProblem = `${this.options.name} stopped by itself (${String(code)})`;
      this.stop(this.options.problems.crashed);
    });
    return worker;
  }

  private send(worker: WorkerHandle, request: Req, timeoutMs: number, signal?: AbortSignal): Promise<unknown> {
    const id = ++this.sequence;
    const { problems, error } = this.options;
    return new Promise((resolve, reject) => {
      const settled = (): void => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancelled);
        this.pending.delete(id);
      };
      const timer = setTimeout(() => {
        settled();
        this.lastProblem = `"${request.kind}" took longer than ${Math.round(timeoutMs / 1000)} s`;
        reject(error(problems.timeout, this.lastProblem));
        this.stop(problems.timeout);
      }, timeoutMs);
      const cancelled = (): void => {
        settled();
        reject(error(problems.stopped));
        this.stop(problems.stopped);
      };
      signal?.addEventListener('abort', cancelled, { once: true });
      this.pending.set(id, {
        resolve: (value) => {
          settled();
          resolve(value);
        },
        reject: (failure) => {
          settled();
          reject(failure);
        },
      });
      try {
        worker.post({ id, ...request });
      } catch (failure) {
        settled();
        reject(error(problems.crashed, String((failure as Error)?.message ?? failure)));
      }
    });
  }
}
