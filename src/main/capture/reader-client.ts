import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { READ_DEFAULTS } from '@shared/capture/protocol';
import type { ErrorReply, ReaderHello, Reading } from '@shared/capture/protocol';

/**
 * Talks to the screen reader: a small separate program that looks at what is
 * under the mouse in another window. It only exists for Windows. When it is
 * missing, blocked or slow, every method here still answers, so a capture
 * always finishes (with the print, and without the text).
 */

/** How long each step may take before the reader is given up on. */
export interface ReaderTimings {
  helloMs: number;
  wakeMs: number;
  readMs: number;
}

/**
 * The first start after the computer is turned on can take seconds (the system checks a program
 * it has not seen yet). A read may use the whole of `READ_DEFAULTS.budgetMs` and still needs
 * time to report back.
 */
const TIMINGS: ReaderTimings = { helloMs: 8000, wakeMs: 3000, readMs: READ_DEFAULTS.budgetMs + 2500 };
/** A reader that did not start is not tried again for this long, so a blocked one does not slow every capture. */
const RETRY_START_MS = 30_000;
/** A reader that sends nonsense is not trusted with more. */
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
  /** When a failed start may be tried again. */
  private notBefore = 0;

  private readonly timings: ReaderTimings;

  /** `launch` is the program to run, or `null` where there is none. */
  constructor(
    private readonly launch: ReaderLaunch | null,
    timings: Partial<ReaderTimings> = {},
  ) {
    this.timings = { ...TIMINGS, ...timings };
  }

  /** True when there is a reader to try. It may still turn out to be blocked. */
  get installed(): boolean {
    return this.launch !== null;
  }

  /** Why the last attempt failed, for the diagnostics. */
  get problem(): string {
    return this.lastError;
  }

  /** Starts the reader if it is not running, and waits for it to say hello. */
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
      // A reader that dies takes its pipes with it, and a question that was on its way fails.
      // That failure is answered where the question was asked. Without someone listening here,
      // it would also be thrown at nobody, which stops the whole app.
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
      // Nothing is done with what it writes there, but an unread pipe would stall it.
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

  /** Sends one command and waits for its answer. A reader that takes too long is stopped. */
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
   * Asks the window under the mouse to get its contents ready to be read.
   * Chat apps built on a browser only do that when asked, and it takes a
   * moment, so this is called while the person aims. `skipPids` are the
   * app's own windows, which by then cover the screen and are looked through.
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

  /** What is under the mouse right now. */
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
