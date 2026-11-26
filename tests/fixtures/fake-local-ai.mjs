// A stand-in for the local AI's process (src/main/local-ai/worker.ts), for the
// client's tests: started with child_process.fork, it speaks the same protocol
// over the IPC channel. What it does depends on what it is asked:
//   - FAKE_LOCAL_AI_SILENT=1: never answers hello;
//   - a model path with "broken" in it: answers "bad-file";
//   - the prompt "slow": never answers;
//   - the prompt "crash": stops at once;
//   - two questions at the same time: answers the second with "overlap";
//   - a question about two notes (the gardener's): "same", counting how many were asked.

let busy = 0;
let pairsAsked = 0;

const reply = (message) => process.send?.(message);

process.on('message', (request) => {
  const { id, kind } = request;
  if (kind === 'hello') {
    if (process.env.FAKE_LOCAL_AI_SILENT === '1') return;
    reply({ id, ok: true, result: { engine: 'fake', threads: 1, loadedFrom: [], pid: process.pid } });
    return;
  }
  if (kind === 'load') {
    if (request.modelPath.includes('broken')) {
      reply({ id, ok: false, problem: 'bad-file', detail: 'not a model' });
      return;
    }
    reply({ id, ok: true, result: { purpose: request.purpose, seconds: 0, contextSize: request.contextSize } });
    return;
  }
  if (kind === 'unload') {
    reply({ id, ok: true, result: null });
    return;
  }
  if (kind === 'embed') {
    reply({ id, ok: true, result: { vectors: request.texts.map((text) => [text.length, 1]) } });
    return;
  }
  if (kind === 'ask') {
    if (request.prompt === 'slow') return;
    if (request.prompt === 'crash') process.exit(3);
    busy += 1;
    const overlap = busy > 1;
    setTimeout(() => {
      busy -= 1;
      if (overlap) reply({ id, ok: false, problem: 'crashed', detail: 'overlap' });
      else if (request.prompt.includes('<nota id="A">')) {
        pairsAsked += 1;
        reply({ id, ok: true, result: { answer: { relation: 'same', why: `Pergunta ${pairsAsked}.`, text: '' }, tokens: 1, seconds: 0 } });
      } else reply({ id, ok: true, result: { answer: { echo: request.prompt }, tokens: 1, seconds: 0 } });
    }, 40);
  }
});
