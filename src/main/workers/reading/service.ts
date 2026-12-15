import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { utilityProcess } from 'electron';
import { engineEnv } from '../../adapters/ai/copilot';
import { WorkerClient } from '../worker-client';
import type { WorkerHandle } from '../worker-client';
import type { ReadingProblem, ReadingRequest, SaidReply } from './protocol';

/**
 * A voz que lê em voz alta neste computador: uma voz neural (Piper, a "faber", em
 * português do Brasil) que roda neste computador, pelo sherpa-onnx, num
 * processo à parte. Ela fica de pé enquanto há o que ler, uma frase atrás da
 * outra, e sai um pouco depois, levando a memória junto.
 *
 * Sem os arquivos dela (no desenvolvimento, antes de `node scripts/voz-leitura.mjs`),
 * a tela usa as vozes do Windows, como antes.
 */

/** Onde estão o motor e a voz. Com o app instalado, em resources\leitura; no desenvolvimento, no pacote e em resources/leitura. */
export interface ReadingFiles {
  addon: string;
  voice: string;
}

export function readingFiles(where: { packaged: boolean; resourcesPath: string; appPath: string }): ReadingFiles | null {
  const files = where.packaged
    ? { addon: join(where.resourcesPath, 'leitura', 'sherpa-onnx.node'), voice: join(where.resourcesPath, 'leitura', 'voz') }
    : { addon: devAddon(), voice: process.env['HARNESS_LEITURA_VOZ'] ?? join(where.appPath, 'resources', 'leitura', 'voz') };
  if (process.env['HARNESS_FAKE_LEITURA'] === '1') return files;
  return files.addon && existsSync(files.addon) && existsSync(join(files.voice, 'pt_BR-faber-medium.onnx')) ? files : null;
}

/** O arquivo nativo do pacote para este computador (sherpa-onnx-win-x64, sherpa-onnx-linux-x64…). */
function devAddon(): string {
  const platform = process.platform === 'win32' ? 'win' : process.platform;
  try {
    const root = dirname(createRequire(import.meta.url).resolve(`sherpa-onnx-${platform}-${process.arch}/package.json`));
    return join(root, 'sherpa-onnx.node');
  } catch {
    return '';
  }
}

export class ReadingError extends Error {
  constructor(
    readonly problem: ReadingProblem,
    readonly detail = '',
  ) {
    super(detail ? `${problem}: ${detail}` : problem);
    this.name = 'ReadingError';
  }
}

function forkReading(files: ReadingFiles): WorkerHandle {
  const args = [`--addon=${files.addon}`, `--voice=${files.voice}`, ...(process.env['HARNESS_FAKE_LEITURA'] === '1' ? ['--fake'] : [])];
  const child = utilityProcess.fork(join(import.meta.dirname, 'reading-worker.js'), args, {
    serviceName: 'Maestro leitura',
    stdio: 'pipe',
    env: engineEnv(process.env),
  });
  // Nada é feito com o que ele escreve, mas um pipe sem leitura o travaria.
  child.stdout?.on('data', () => undefined);
  child.stderr?.on('data', () => undefined);
  const up = new Promise<void>((resolve) => child.once('spawn', () => resolve()));
  return {
    post: (message) => void up.then(() => child.postMessage(message)),
    onMessage: (listener) => void child.on('message', listener),
    onExit: (listener) => void child.on('exit', listener),
    kill: () => void child.kill(),
  };
}

/** Dois minutos sem nada para ler, e o processo vai embora. */
const IDLE_MS = 2 * 60_000;
/** Uma pergunta curta leva menos de um segundo; a primeira carrega a voz. */
const SAY_MS = 30_000;

export interface ReadingService {
  available(): boolean;
  /** O som de um texto, ou null quando a voz neural não está aqui ou falhou (a tela usa a do Windows). */
  say(text: string): Promise<{ samples: Float32Array; sampleRate: number } | null>;
  stop(): void;
}

export function createReadingService(files: ReadingFiles | null): ReadingService {
  if (!files) return { available: () => false, say: async () => null, stop: () => undefined };
  const client = new WorkerClient<ReadingRequest, ReadingProblem>({
    fork: () => forkReading(files),
    hello: { kind: 'hello' },
    timeoutOf: (request) => (request.kind === 'hello' ? 60_000 : SAY_MS),
    problems: { stopped: 'stopped', crashed: 'crashed', timeout: 'timeout' },
    error: (problem, detail) => new ReadingError(problem, detail),
    name: "the reading voice's process",
  });
  let idle: ReturnType<typeof setTimeout> | undefined;
  let broken = false;
  return {
    available: () => !broken,
    async say(text) {
      const clean = text.replace(/\s+/g, ' ').trim().slice(0, 1000);
      if (!clean || broken) return null;
      clearTimeout(idle);
      try {
        const said = (await client.request({ kind: 'say', text: clean, speed: 1 })) as SaidReply;
        return { samples: said.samples, sampleRate: said.sampleRate };
      } catch (error) {
        // O motor ou a voz não abrem neste computador: daqui em diante, a voz do Windows.
        if (error instanceof ReadingError && (error.problem === 'missing-runtime' || error.problem === 'bad-voice')) broken = true;
        console.error('reading failed', error);
        return null;
      } finally {
        idle = setTimeout(() => client.stop(), IDLE_MS);
        idle.unref?.();
      }
    },
    stop: () => {
      clearTimeout(idle);
      client.stop();
    },
  };
}
