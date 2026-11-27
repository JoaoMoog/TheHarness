import { join } from 'node:path';
import { utilityProcess } from 'electron';
import { engineEnv } from '../connect/copilot';
import type { WorkerHandle } from '../worker-client';

/**
 * Starts the voice's process as an Electron utility process, the way
 * Electron runs Node code apart from the window. It shows up by name in the
 * Task Manager.
 */

/** The process's entry, built next to the app's own (electron.vite.config.ts). */
export function voiceWorkerPath(): string {
  return join(import.meta.dirname, 'voice-worker.js');
}

export interface ForkVoiceOptions {
  /** The engine's native file (addon.ts). */
  addon: string;
  /** Under test: a stand-in engine that answers this text. */
  fakeText?: string;
  onOutput?: (text: string) => void;
}

export function forkVoice(options: ForkVoiceOptions): WorkerHandle {
  const args = [`--addon=${options.addon}`, ...(options.fakeText !== undefined ? [`--fake-text=${options.fakeText}`] : [])];
  const child = utilityProcess.fork(voiceWorkerPath(), args, {
    serviceName: 'Harness voz',
    stdio: 'pipe',
    // The same clean environment as the Copilot engine: no tokens, nothing that changes how it starts.
    env: engineEnv(process.env),
  });
  // Nothing is done with what it writes, but an unread pipe would stall it.
  const heard = (chunk: Buffer): void => options.onOutput?.(chunk.toString('utf8').slice(0, 2000));
  child.stdout?.on('data', heard);
  child.stderr?.on('data', heard);

  // A message sent before the process is up would be lost.
  const up = new Promise<void>((resolve) => child.once('spawn', () => resolve()));
  return {
    post: (message) => {
      void up.then(() => child.postMessage(message));
    },
    onMessage: (listener) => {
      child.on('message', listener);
    },
    onExit: (listener) => {
      child.on('exit', listener);
    },
    kill: () => {
      child.kill();
    },
  };
}
