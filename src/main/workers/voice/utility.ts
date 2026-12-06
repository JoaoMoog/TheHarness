import { join } from 'node:path';
import { utilityProcess } from 'electron';
import { engineEnv } from '../../adapters/ai/copilot';
import type { WorkerHandle } from '../worker-client';

/**
 * Inicia o processo da voz como um processo à parte do Electron (utility
 * process), o jeito de o Electron rodar código Node fora da janela. Ele aparece
 * pelo nome no Gerenciador de Tarefas.
 */

/** A entrada do processo, gerada ao lado da do próprio app (electron.vite.config.ts). */
export function voiceWorkerPath(): string {
  return join(import.meta.dirname, 'voice-worker.js');
}

export interface ForkVoiceOptions {
  /** O arquivo nativo do motor (addon.ts). */
  addon: string;
  /** Em teste: um motor de mentira que responde este texto. */
  fakeText?: string;
  onOutput?: (text: string) => void;
}

export function forkVoice(options: ForkVoiceOptions): WorkerHandle {
  const args = [`--addon=${options.addon}`, ...(options.fakeText !== undefined ? [`--fake-text=${options.fakeText}`] : [])];
  const child = utilityProcess.fork(voiceWorkerPath(), args, {
    serviceName: 'mharness voz',
    stdio: 'pipe',
    // O mesmo ambiente limpo do motor do Copilot: sem tokens, nada que mude o jeito como ele inicia.
    env: engineEnv(process.env),
  });
  // Nada é feito com o que ele escreve, mas um pipe sem leitura o travaria.
  const heard = (chunk: Buffer): void => options.onOutput?.(chunk.toString('utf8').slice(0, 2000));
  child.stdout?.on('data', heard);
  child.stderr?.on('data', heard);

  // Uma mensagem mandada antes de o processo estar de pé se perderia.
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
