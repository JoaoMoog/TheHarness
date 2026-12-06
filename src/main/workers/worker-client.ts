/**
 * Conversa com um dos processos à parte do app: o da IA local, o da voz. O
 * processo é iniciado no primeiro pedido e parado por `stop()`: quando o
 * trabalho termina, quando demora demais e quando o trabalho é cancelado.
 * Parar o processo é o único jeito de interromper um motor nativo no meio do
 * trabalho, e é assim que a memória dele volta.
 *
 * Os pedidos vão um por vez, na ordem em que chegaram, cada um com o seu limite
 * de tempo. Como o processo é iniciado vem de fora: um utility process do
 * Electron no app, um processo filho simples do Node nos testes.
 */

/** Um processo iniciado, visto daqui. */
export interface WorkerHandle {
  /** Um pedido, com o número que a resposta dele vai levar. */
  post(message: object): void;
  onMessage(listener: (message: unknown) => void): void;
  onExit(listener: (code: number | null) => void): void;
  kill(): void;
}

export type ForkWorker = () => WorkerHandle;

/** Os três jeitos de o próprio cliente encerrar um pedido, nas palavras do próprio processo. */
export interface ClientProblems<P extends string> {
  /** O app o parou: o trabalho foi cancelado. */
  stopped: P;
  /** O processo parou sozinho. */
  crashed: P;
  /** Demorou demais e foi parado. */
  timeout: P;
}

export interface WorkerClientOptions<Req extends { kind: string }, P extends string> {
  fork: ForkWorker;
  /** O pedido que abre a conversa com um processo novo. */
  hello: Req;
  timeoutOf(request: Req): number;
  problems: ClientProblems<P>;
  /** O que toda falha vira, para que quem chama veja um só tipo de erro. */
  error(problem: P, detail?: string): Error;
  /** Como o processo é chamado no diagnóstico: "the local AI's process". */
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

  /** Verdadeiro enquanto o processo está rodando. */
  get running(): boolean {
    return this.worker !== null;
  }

  /** O que deu errado por último, para o diagnóstico. */
  get problem(): string {
    return this.lastProblem;
  }

  /** Inicia o processo se ele não estiver rodando, e espera ele dizer olá. */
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
   * Um pedido por vez, na ordem em que chegaram. Cancelar um pedido que está
   * rodando para o processo; um que ainda espera a vez só sai da fila.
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

  /** Para o processo. O que estava esperando por ele falha com `problem`. */
  stop(problem: P = this.options.problems.stopped): void {
    const worker = this.worker;
    this.worker = null;
    this.greeting = null;
    this.stopped();
    for (const waiting of this.pending.values()) waiting.reject(this.options.error(problem, this.lastProblem));
    this.pending.clear();
    worker?.kill();
  }

  /** Um pedido voltou bem: dá para registrar o que o processo agora guarda. */
  protected answered(_request: Req, _result: unknown): void {}

  /** O processo se foi, e tudo o que ele guardava foi junto. */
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
