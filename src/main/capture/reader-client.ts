import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { READ_DEFAULTS } from '@shared/capture/protocol';
import type { ErrorReply, ReaderHello, Reading } from '@shared/capture/protocol';

/**
 * Conversa com o leitor de tela: um programa pequeno e separado que olha o que
 * está sob o mouse em outra janela. Ele só existe para Windows. Quando ele
 * falta, está bloqueado ou lento, todos os métodos daqui ainda respondem, para
 * que uma captura sempre termine (com o print, e sem o texto).
 */

/** Quanto tempo cada passo pode levar antes de o app desistir do leitor. */
export interface ReaderTimings {
  helloMs: number;
  wakeMs: number;
  readMs: number;
}

/**
 * A primeira partida depois que o computador é ligado pode levar segundos (o sistema operacional
 * confere um programa que ainda não viu). Uma leitura pode usar todo o `READ_DEFAULTS.budgetMs` e
 * ainda precisa de tempo para dar a resposta.
 */
const TIMINGS: ReaderTimings = { helloMs: 8000, wakeMs: 3000, readMs: READ_DEFAULTS.budgetMs + 2500 };
/** Um leitor que não iniciou só é tentado de novo depois deste tempo, para um bloqueado não atrasar toda captura. */
const RETRY_START_MS = 30_000;
/** Um leitor que manda bobagem não ganha confiança para mais que isto. */
const MAX_LINE = 1_000_000;

export interface ReaderLaunch {
  command: string;
  args: string[];
}

type Pending = (reply: unknown) => void;

export class ScreenReader {
  private child: ChildProcessWithoutNullStreams | null = null;
  private starting: Promise<ReaderHello | null> | null = null;
  private readonly pending = new Map<number, Pending>();
  private sequence = 0;
  private lastError = '';
  private waking = false;
  /** Quando uma partida que falhou pode ser tentada de novo. */
  private notBefore = 0;

  private readonly timings: ReaderTimings;

  /** `launch` é o programa a rodar, ou `null` onde não há nenhum. */
  constructor(
    private readonly launch: ReaderLaunch | null,
    timings: Partial<ReaderTimings> = {},
  ) {
    this.timings = { ...TIMINGS, ...timings };
  }

  /** Verdadeiro quando há um leitor para tentar. Ele ainda pode se revelar bloqueado. */
  get installed(): boolean {
    return this.launch !== null;
  }

  /** Por que a última tentativa falhou, para o diagnóstico. */
  get problem(): string {
    return this.lastError;
  }

  /** Inicia o leitor se ele não estiver rodando, e espera ele dizer olá. */
  start(): Promise<ReaderHello | null> {
    if (!this.launch) return Promise.resolve(null);
    if (this.child && this.starting) return this.starting;
    if (Date.now() < this.notBefore) return Promise.resolve(null);

    const launch = this.launch;
    this.starting = new Promise((resolve) => {
      let settled = false;
      const settle = (hello: ReaderHello | null): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (!hello) {
          this.notBefore = Date.now() + RETRY_START_MS;
          this.stop();
        }
        resolve(hello);
      };
      const timer = setTimeout(() => {
        this.lastError = 'the reader did not answer when started';
        settle(null);
      }, this.timings.helloMs);

      let child: ChildProcessWithoutNullStreams;
      try {
        child = spawn(launch.command, launch.args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      } catch (error) {
        this.lastError = String(error);
        settle(null);
        return;
      }
      this.child = child;
      child.on('error', (error) => {
        this.lastError = error.message;
        settle(null);
      });
      // Um leitor que morre leva os pipes junto, e uma pergunta que estava a caminho falha.
      // Essa falha é respondida onde a pergunta foi feita. Sem alguém escutando aqui, ela também
      // seria lançada para ninguém, o que derruba o app inteiro.
      const noted = (error: Error): void => {
        this.lastError = error.message;
      };
      child.stdin.on('error', noted);
      child.stdout.on('error', noted);
      child.stderr.on('error', noted);
      child.on('exit', () => {
        if (this.child === child) this.forget();
        settle(null);
      });
      // Nada é feito com o que ele escreve ali, mas um pipe sem leitura o travaria.
      child.stderr.on('data', (chunk: Buffer) => {
        this.lastError = chunk.toString('utf8').slice(0, 500);
      });

      let nonsense = 0;
      createInterface({ input: child.stdout, crlfDelay: Infinity }).on('line', (line) => {
        let message: Record<string, unknown>;
        try {
          if (line.length > MAX_LINE) throw new Error('line too long');
          message = JSON.parse(line) as Record<string, unknown>;
        } catch {
          if (++nonsense >= 3) this.stop();
          return;
        }
        if (message['hello'] === 1) {
          const hello = message as unknown as ReaderHello;
          if (!hello.uia) this.lastError = hello.error ?? 'the reader cannot see other windows here';
          settle(hello.uia ? hello : null);
          return;
        }
        const id = typeof message['id'] === 'number' ? message['id'] : -1;
        const waiting = this.pending.get(id);
        if (waiting) {
          this.pending.delete(id);
          waiting(message);
        }
      });
    });
    return this.starting;
  }

  /** Manda um comando e espera a resposta. Um leitor que demora demais é parado. */
  private async ask<T>(command: Record<string, unknown>, timeoutMs: number): Promise<T | ErrorReply> {
    const hello = await this.start();
    const child = this.child;
    if (!hello || !child) return { ok: false, error: 'unavailable', detail: this.lastError };

    const id = ++this.sequence;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        this.lastError = 'the reader took too long';
        this.stop();
        resolve({ ok: false, error: 'timeout' });
      }, timeoutMs);
      this.pending.set(id, (reply) => {
        clearTimeout(timer);
        resolve(reply as T);
      });
      child.stdin.write(`${JSON.stringify({ id, ...command })}\n`, (error) => {
        if (!error) return;
        clearTimeout(timer);
        this.pending.delete(id);
        resolve({ ok: false, error: 'unavailable', detail: error.message });
      });
    });
  }

  /**
   * Pede à janela sob o mouse que deixe o seu conteúdo pronto para ser lido.
   * Apps de chat feitos sobre um navegador só fazem isso quando alguém pede, e
   * leva um momento, por isso isto é chamado enquanto a pessoa mira. `skipPids`
   * são as janelas do próprio app, que nessa hora cobrem a tela, e o leitor
   * olha através delas.
   */
  async wake(skipPids: number[] = []): Promise<void> {
    if (this.waking) return;
    this.waking = true;
    try {
      await this.ask({ cmd: 'wake', at: 'cursor', skipPids }, this.timings.wakeMs);
    } finally {
      this.waking = false;
    }
  }

  /** O que está sob o mouse agora mesmo. */
  read(skipPids: number[]): Promise<Reading> {
    return this.ask<Reading>({ cmd: 'read', at: 'cursor', skipPids, ...READ_DEFAULTS }, this.timings.readMs);
  }

  private forget(): void {
    this.child = null;
    this.starting = null;
    for (const waiting of this.pending.values()) waiting({ ok: false, error: 'unavailable' });
    this.pending.clear();
  }

  stop(): void {
    const child = this.child;
    this.forget();
    child?.stdin.end();
    child?.kill();
  }
}
