import { join } from 'node:path';
import { utilityProcess } from 'electron';
import { engineEnv } from '../connect/copilot';
import type { WorkerHandle } from './client';
import { halfTheCores } from './llama';

/**
 * Starts the local AI's process as an Electron utility process: the way
 * Electron runs Node code apart from the window. It shows up by name in the
 * Task Manager, and needs no special switch on the app.
 */

/** The process's entry, built next to the app's own (electron.vite.config.ts). */
export function localAiWorkerPath(): string {
  return join(import.meta.dirname, 'local-ai-worker.js');
}

export function forkLocalAi(options: { threads?: number; onOutput?: (text: string) => void } = {}): WorkerHandle {
  const child = utilityProcess.fork(localAiWorkerPath(), [`--threads=${options.threads ?? halfTheCores()}`], {
    serviceName: 'Harness IA local',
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
