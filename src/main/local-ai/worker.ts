import { constants, setPriority } from 'node:os';
import { WorkError, halfTheCores, openLlama } from './llama';
import type { Envelope, LocalAiProblem, Reply } from './protocol';

/**
 * The local AI's own process: an Electron utility process the app starts when
 * there is work, and stops when it is done or when the person comes back.
 *
 * It runs at the lowest priority and with half the cores, so whatever the
 * person is doing always comes first. It answers one request at a time, in
 * the order they came.
 */

try {
  // "Idle" on Windows, nice 19 elsewhere: only the processor time nobody else wants.
  setPriority(0, constants.priority.PRIORITY_LOW);
} catch {
  // Not allowed here: it still runs, just as a normal program.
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
