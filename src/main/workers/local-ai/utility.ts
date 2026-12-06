import { join } from 'node:path';
import { utilityProcess } from 'electron';
import { engineEnv } from '../../adapters/ai/copilot';
import type { WorkerHandle } from './client';
import { halfTheCores } from './llama';

/**
 * Inicia o processo da IA local como um processo à parte do Electron (utility
 * process): o jeito de o Electron rodar código Node fora da janela. Ele aparece
 * pelo nome no Gerenciador de Tarefas, e não precisa de nenhuma opção especial
 * no app.
 */

/** A entrada do processo, gerada ao lado da do próprio app (electron.vite.config.ts). */
export function localAiWorkerPath(): string {
  return join(import.meta.dirname, 'local-ai-worker.js');
}

export function forkLocalAi(options: { threads?: number; onOutput?: (text: string) => void } = {}): WorkerHandle {
  const child = utilityProcess.fork(localAiWorkerPath(), [`--threads=${options.threads ?? halfTheCores()}`], {
    serviceName: 'mharness IA local',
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
