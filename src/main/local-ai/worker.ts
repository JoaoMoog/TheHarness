import { constants, setPriority } from 'node:os';
import { WorkError, halfTheCores, openLlama } from './llama';
import type { Envelope, LocalAiProblem, Reply } from './protocol';

/**
 * O processo à parte da IA local: um utility process do Electron que o app
 * inicia quando há trabalho, e para quando o trabalho acaba ou quando a pessoa
 * volta.
 *
 * Ele roda na prioridade mais baixa e com metade dos núcleos, para que o que a
 * pessoa estiver fazendo venha sempre primeiro. Responde um pedido por vez, na
 * ordem em que chegaram.
 */

try {
  // "Idle" no Windows, nice 19 nos outros: só o tempo de processador que ninguém mais quer.
  setPriority(0, constants.priority.PRIORITY_LOW);
} catch {
  // Não é permitido aqui: ele roda mesmo assim, como um programa normal.
}

const threads = Number(process.argv.find((arg) => arg.startsWith('--threads='))?.slice('--threads='.length)) || halfTheCores();
const work = openLlama({ threads });
const port = process.parentPort;

let line: Promise<void> = Promise.resolve();

port.on('message', (event) => {
  const request = event.data as Envelope;
  line = line.then(() => answer(request));
});

async function answer(request: Envelope): Promise<void> {
  let reply: Reply;
  try {
    reply = { id: request.id, ok: true, result: await run(request) };
  } catch (error) {
    const problem: LocalAiProblem = error instanceof WorkError ? error.problem : 'crashed';
    reply = { id: request.id, ok: false, problem, detail: String((error as Error)?.message ?? error).slice(0, 500) };
  }
  port.postMessage(reply);
}

async function run(request: Envelope): Promise<unknown> {
  switch (request.kind) {
    case 'hello':
      return work.hello();
    case 'load':
      return work.load(request.purpose, request.modelPath, request.contextSize);
    case 'unload':
      await work.unload(request.purpose);
      return null;
    case 'embed':
      return { vectors: await work.embed(request.texts) };
    case 'ask':
      return work.ask(request);
  }
}
